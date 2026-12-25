"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/lib/brand-nav";
import { toast } from "sonner";
import {
  applyToLive,
  bootstrapVersion,
  clearTrial,
  createVersion,
  deleteVersion,
  makeLive as makeLiveAction,
  openVersion,
  pollVersions,
  saveTrial,
  saveVersion,
  type CreateVersionResult,
  type LiveResult,
} from "@/app/actions/price-structure";
import type { TrialRow, VersionRow, VersionSummary } from "@/db/queries/price-structure";
import type { CreateVersionInput } from "@/validators/price-structure";
import { safeAction } from "@/lib/action-failure";
import { CommentAnchor } from "@/components/comments/comment-anchor-context";
import { toastActionFailure } from "@/lib/action-toast";
import { useNavTransition } from "@/lib/nav-progress";
import { actionSettled } from "@/lib/router-queue";
import { shallowParams } from "@/lib/shallow-url";
import type { ExtraDay } from "@/price-structure/engine/plan";
import type { VersionData } from "@/price-structure/engine/types";
import type { PriceStructureAccess } from "@/lib/price-structure-access";
import { LIVE_MOVED_MESSAGE, NOW_LIVE_MESSAGE, VERSION_GONE_MESSAGE } from "@/price-structure/messages";
import { changedPaths, deepEqual, keepMine, mergeOnConflict, rebaseTrial, type VersionDoc } from "./merge";

/**
 * The open setup and everything that keeps it right.
 *
 * Lives in the module's layout, so the state outlives a page switch: the open
 * setup, the edits not yet saved, the autosave timer. The URL's `?v=` says
 * which setup THIS browser tab shows; a bare URL opens the one the user opened
 * last, then the live one — and a brand with none gets an empty live "Main".
 *
 * Two kinds of setup (2026-12-25):
 *  · a SCENARIO autosaves: every edit lands in state at once and is saved
 *    500 ms after the last keystroke with the revision it was based on. A
 *    refused save is merged three-way by section (`merge.ts`); an edit someone
 *    else also made asks which one to keep (`clash`).
 *  · the LIVE setup never changes by typing. Edits become a private TRIAL,
 *    kept on the server for this member alone, until they apply it, save it
 *    as a scenario or undo it. When the live setup moves underneath, the
 *    trial's own edits are carried onto it.
 * Other tabs and people are caught up with by a poll every 10 s while the tab
 * is visible, and on focus.
 */
export type SaveState = "saved" | "dirty" | "saving" | "retrying" | "failed";

export const AUTOSAVE_MS = 500;
export const POLL_MS = 10_000;
const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 10_000];
const MAX_MERGES = 3;

interface Trial {
  /** The live document the trial's edits are measured from. */
  base: VersionData;
  data: VersionData;
}
type Trials = Readonly<Record<string, Trial>>;

/** Two people changed the same part of a scenario: which one stays is asked, never guessed. */
export interface Clash {
  server: VersionRow;
  /** What the scenario becomes with this person's edits kept. */
  mine: VersionDoc;
  paths: string[];
}

interface Ctx {
  /** What this member may change (the server decides; this hides or disables controls). */
  access: PriceStructureAccess;
  /** Budget's planned extra costs, SAR per day: a plan's dates decide which count. */
  extras: readonly ExtraDay[];
  /** Every setup of the brand as stored, most recently opened first. */
  versions: VersionRow[];
  /** The setup on screen, this member's trial included. */
  open: VersionRow | null;
  /** The same setup as stored: what a trial is compared with. */
  stored: VersionRow | null;
  live: VersionRow | null;
  /** The setup on screen carries changes only this member sees. */
  isTrial: boolean;
  saveState: SaveState;
  clash: Clash | null;
  resolveClash: (keep: "mine" | "theirs") => void;
  /** Edit the setup on screen. `path` names the section(s) the edit touches (merge.ts). */
  updateData: (path: string | string[], fn: (data: VersionData) => VersionData) => void;
  /** Rename the open setup / change its note, and save now. */
  rename: (patch: Pick<VersionRow, "name" | "notes">) => Promise<void>;
  /** Open another setup in THIS tab. */
  switchTo: (id: string) => void;
  /** A new scenario. A failure comes back for the window to show inline. */
  create: (input: CreateVersionInput) => Promise<CreateVersionResult>;
  remove: (id: string) => Promise<boolean>;
  /** Put the trial live. The answer is the reason it couldn't, or null. */
  applyTrial: () => Promise<string | null>;
  /** Drop the trial: back to the setup as stored. */
  undoTrial: () => Promise<void>;
  /** A trial left on a setup that is a scenario now: save it there. */
  keepTrial: () => Promise<void>;
  /** Keep the trial as a new scenario and open it; the setup goes back to how it is stored. */
  saveTrialAs: (input: { name: string; notes: string }) => Promise<CreateVersionResult>;
  /** Make a scenario the live setup. The answer is the reason it couldn't, or null. */
  makeLive: (id: string) => Promise<string | null>;
  /** Save whatever is pending now and wait for it. */
  flush: () => Promise<void>;
  /** Try the last failed save again. */
  retry: () => void;
}

const VersionContext = createContext<Ctx | null>(null);

export function useVersion(): Ctx {
  const ctx = useContext(VersionContext);
  if (!ctx) throw new Error("useVersion outside <VersionProvider>");
  return ctx;
}

/** The setup on screen, for pages (null while bootstrapping). */
export function useOpenVersion(): VersionRow | null {
  return useVersion().open;
}

const byOpened = (a: VersionSummary, b: VersionSummary) =>
  b.openedAt.localeCompare(a.openedAt) || b.createdAt.localeCompare(a.createdAt);

const docOf = (r: VersionRow): VersionDoc => ({ name: r.name, notes: r.notes, data: r.data });

const without = (trials: Trials, id: string): Trials => {
  const next = { ...trials };
  delete next[id];
  return next;
};

/**
 * Trials against the setups as they are now: one whose setup moved is carried
 * onto it, one that no longer differs (or whose setup is gone) is dropped.
 */
function settleTrials(trials: Trials, rows: readonly VersionRow[]): { trials: Trials; moved: string[] } {
  const out: Record<string, Trial> = {};
  const moved: string[] = [];
  for (const [id, t] of Object.entries(trials)) {
    const row = rows.find((r) => r.id === id);
    if (!row) continue;
    const same = deepEqual(t.base, row.data);
    const data = same ? t.data : rebaseTrial(t.base, t.data, row.data);
    if (!same) moved.push(id);
    if (changedPaths(row.data, data).length > 0) out[id] = { base: row.data, data };
  }
  return { trials: out, moved };
}

export function VersionProvider({
  initialRows,
  initialTrials,
  lastOpenedId,
  access,
  extras,
  children,
}: {
  initialRows: VersionRow[];
  initialTrials: TrialRow[];
  lastOpenedId: string | null;
  access: PriceStructureAccess;
  extras: readonly ExtraDay[];
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requested = searchParams.get("v");
  const [, startNav] = useNavTransition();

  // State the machinery below reads between renders is written ref-first.
  const [rows, setRows] = useState<VersionRow[]>(() => [...initialRows].sort(byOpened));
  const rowsRef = useRef(rows);
  const commitRows = useCallback((next: VersionRow[]) => {
    rowsRef.current = next;
    setRows(next);
  }, []);
  const [trials, setTrials] = useState<Trials>(
    () => settleTrials(Object.fromEntries(initialTrials.map((t) => [t.versionId, { base: t.base, data: t.data }])), initialRows).trials,
  );
  const trialsRef = useRef(trials);
  const commitTrials = useCallback((next: Trials) => {
    trialsRef.current = next;
    setTrials(next);
  }, []);

  const [openId, setOpenId] = useState<string | null>(null);
  const openIdRef = useRef<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [clash, setClash] = useState<Clash | null>(null);
  const clashRef = useRef<Clash | null>(null);
  const commitClash = useCallback((next: Clash | null) => {
    clashRef.current = next;
    setClash(next);
  }, []);

  // ── Autosave machinery (refs: none of it should re-render the page) ──────
  /** The last copy the server acknowledged for the open setup. */
  const baseRef = useRef<(VersionDoc & { id: string; revision: number }) | null>(null);
  const pendingRef = useRef<Set<string>>(new Set());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const attemptRef = useRef(0);
  const mergesRef = useRef(0);
  const bootstrappingRef = useRef(false);
  const lastTouchedRef = useRef<string | null>(null);
  /** The setup whose going was already told, so the address bar catching up says nothing twice. */
  const goneRef = useRef<string | null>(null);
  // The trials' own queue: setups whose trial must be written (or dropped).
  const trialDirtyRef = useRef<Set<string>>(new Set());
  const trialTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trialFlightRef = useRef<Promise<void> | null>(null);
  const trialAttemptRef = useRef(0);

  const busy = () =>
    inFlightRef.current !== null ||
    pendingRef.current.size > 0 ||
    trialFlightRef.current !== null ||
    trialDirtyRef.current.size > 0;

  const patchRow = useCallback(
    (id: string, fn: (r: VersionRow) => VersionRow) => commitRows(rowsRef.current.map((r) => (r.id === id ? fn(r) : r))),
    [commitRows],
  );

  const rebase = useCallback((row: VersionRow) => {
    if (openIdRef.current === row.id) baseRef.current = { id: row.id, revision: row.revision, ...docOf(row) };
  }, []);

  const setOpen = useCallback(
    (id: string) => {
      const row = rowsRef.current.find((r) => r.id === id);
      if (!row) return;
      openIdRef.current = id;
      setOpenId(id);
      rebase(row);
      pendingRef.current = new Set();
      attemptRef.current = 0;
      mergesRef.current = 0;
      commitClash(null);
      setSaveState("saved");
      const url = new URL(window.location.href);
      if (url.searchParams.get("v") !== id) shallowParams((p) => p.set("v", id), "replace");
      if (lastTouchedRef.current !== id) {
        lastTouchedRef.current = id;
        // Best-effort, like a preference write: the page is open either way.
        void safeAction(() => openVersion({ id }));
      }
    },
    [rebase, commitClash],
  );

  const fallbackId = useCallback((): string | null => {
    const list = rowsRef.current;
    if (lastOpenedId && list.some((r) => r.id === lastOpenedId)) return lastOpenedId;
    return (list.find((r) => r.liveSince) ?? list[0])?.id ?? null;
  }, [lastOpenedId]);

  /** One setup came back from the server as stored; only one is live at a time. */
  const adopt = useCallback(
    (v: VersionRow) => {
      const rest = rowsRef.current
        .filter((r) => r.id !== v.id)
        .map((r) => (v.liveSince && r.liveSince ? { ...r, liveSince: null } : r));
      commitRows([v, ...rest].sort(byOpened));
      rebase(v);
    },
    [commitRows, rebase],
  );

  const bootstrap = useCallback(async () => {
    if (bootstrappingRef.current) return;
    bootstrappingRef.current = true;
    const res = await safeAction(() => bootstrapVersion());
    bootstrappingRef.current = false;
    if (!res.ok) {
      toastActionFailure(res, "Couldn't open Pricing");
      return;
    }
    adopt(res.version);
    if (!rowsRef.current.some((r) => r.id === openIdRef.current)) setOpen(res.version.id);
  }, [adopt, setOpen]);

  const openFallback = useCallback(() => {
    const next = fallbackId();
    if (next) setOpen(next);
    else void bootstrap();
  }, [fallbackId, setOpen, bootstrap]);

  // ── Which setup this tab shows ───────────────────────────────────────────
  useEffect(() => {
    const current = openIdRef.current;
    const exists = (id: string | null) => id !== null && rows.some((r) => r.id === id);
    if (requested && exists(requested)) {
      if (current !== requested) setOpen(requested);
      return;
    }
    if (exists(current)) {
      // A link that dropped `?v=` (or named a setup that is gone) keeps the
      // one this tab already has open; only the address bar is corrected.
      if (requested && requested !== current && requested !== goneRef.current) toast.message(VERSION_GONE_MESSAGE);
      shallowParams((p) => p.set("v", current!), "replace");
      return;
    }
    if (requested && requested !== goneRef.current) toast.message(VERSION_GONE_MESSAGE);
    openFallback();
  }, [requested, rows, setOpen, openFallback]);

  // A brand always has a live setup: one whose setups all predate it gets it now.
  useEffect(() => {
    if (rowsRef.current.length > 0 && !rowsRef.current.some((r) => r.liveSince)) void bootstrap();
  }, [bootstrap]);

  // ── A trial's saving ─────────────────────────────────────────────────────
  const runTrialSave = useCallback((): Promise<void> => {
    if (trialFlightRef.current) return trialFlightRef.current;
    if (trialDirtyRef.current.size === 0) return Promise.resolve();
    const job = (async () => {
      setSaveState("saving");
      for (;;) {
        const id = [...trialDirtyRef.current][0];
        if (id === undefined) break;
        trialDirtyRef.current.delete(id);
        const t = trialsRef.current[id];
        const res = await safeAction(() =>
          t ? saveTrial({ versionId: id, base: t.base, data: t.data }) : clearTrial({ id }),
        );
        if (res.ok) continue;
        // The setup is gone: so is its trial.
        if (!rowsRef.current.some((r) => r.id === id)) continue;
        trialDirtyRef.current.add(id);
        if ("stale" in res && res.stale) toastActionFailure(res, "Couldn't save");
        const attempt = trialAttemptRef.current;
        trialFlightRef.current = null;
        if (attempt < RETRY_MS.length) {
          trialAttemptRef.current = attempt + 1;
          setSaveState("retrying");
          trialTimerRef.current = setTimeout(() => void runTrialSave(), RETRY_MS[attempt]);
        } else {
          setSaveState("failed");
          toast.error(res.error || "Couldn't save");
        }
        return;
      }
      trialFlightRef.current = null;
      trialAttemptRef.current = 0;
      setSaveState("saved");
    })();
    trialFlightRef.current = job;
    return job;
  }, []);

  const queueTrial = useCallback(
    (id: string, delay = AUTOSAVE_MS) => {
      trialDirtyRef.current.add(id);
      setSaveState("dirty");
      if (trialTimerRef.current) clearTimeout(trialTimerRef.current);
      trialTimerRef.current = setTimeout(() => void runTrialSave(), delay);
    },
    [runTrialSave],
  );

  /** The setups moved: carry every trial onto them. */
  const settle = useCallback(() => {
    const { trials: next, moved } = settleTrials(trialsRef.current, rowsRef.current);
    commitTrials(next);
    for (const id of moved) queueTrial(id);
    if (openIdRef.current && moved.includes(openIdRef.current)) {
      toast.message(next[openIdRef.current] ? "The live setup changed. Your own changes stay on top of it." : "The live setup changed. It now matches your trial.");
    }
  }, [commitTrials, queueTrial]);

  /** Stop the queue for one trial and wait out a write already on its way. */
  const holdTrial = useCallback(async (id: string) => {
    if (trialTimerRef.current) clearTimeout(trialTimerRef.current);
    trialDirtyRef.current.delete(id);
    if (trialFlightRef.current) await trialFlightRef.current;
    trialDirtyRef.current.delete(id);
    if (trialDirtyRef.current.size > 0) void runTrialSave();
  }, [runTrialSave]);

  // ── A scenario's saving ──────────────────────────────────────────────────
  const runSave = useCallback((): Promise<void> => {
    if (inFlightRef.current) return inFlightRef.current;
    if (clashRef.current) return Promise.resolve();
    const id = openIdRef.current;
    const base = baseRef.current;
    const row = id ? rowsRef.current.find((r) => r.id === id) : undefined;
    if (!id || !base || base.id !== id || !row) return Promise.resolve();
    const paths = [...pendingRef.current];
    if (paths.length === 0) return Promise.resolve();
    pendingRef.current = new Set();
    setSaveState("saving");
    const snapshot = row;
    const job = (async () => {
      const res = await safeAction(() =>
        saveVersion({ id, revision: base.revision, name: snapshot.name, notes: snapshot.notes, data: snapshot.data }),
      );
      inFlightRef.current = null;
      if (openIdRef.current !== id) return; // switched away meanwhile; the next open re-bases
      if (res.ok) {
        baseRef.current = { id, revision: res.revision, ...docOf(snapshot) };
        patchRow(id, (r) => ({ ...r, revision: res.revision, updatedAt: res.updatedAt, updatedByName: res.updatedByName }));
        attemptRef.current = 0;
        mergesRef.current = 0;
        if (pendingRef.current.size > 0) void runSave();
        else setSaveState("saved");
        return;
      }
      const localNow = rowsRef.current.find((r) => r.id === id) ?? snapshot;
      if ("nowLive" in res && res.nowLive) {
        // Made live while this tab was editing it: the edits become a trial.
        const server = res.nowLive;
        const data = rebaseTrial(base.data, localNow.data, server.data);
        pendingRef.current = new Set();
        adopt(server);
        if (changedPaths(server.data, data).length > 0) {
          commitTrials({ ...trialsRef.current, [id]: { base: server.data, data } });
          queueTrial(id, 0);
        } else setSaveState("saved");
        toast.message(NOW_LIVE_MESSAGE);
        return;
      }
      if ("conflict" in res && res.conflict) {
        const server = res.conflict;
        const allPaths = [...new Set([...paths, ...pendingRef.current])];
        const out = mergeOnConflict(base, docOf(localNow), docOf(server), allPaths);
        pendingRef.current = new Set(allPaths);
        if (out.kind === "reapplied" && mergesRef.current < MAX_MERGES) {
          mergesRef.current += 1;
          baseRef.current = { id, revision: server.revision, ...docOf(server) };
          patchRow(id, () => ({ ...server, ...out.doc }));
          void runSave();
        } else {
          mergesRef.current = 0;
          setSaveState("dirty");
          commitClash({ server, mine: keepMine(docOf(localNow), docOf(server), allPaths), paths: allPaths });
        }
        return;
      }
      if ("gone" in res && res.gone) {
        pendingRef.current = new Set();
        setSaveState("saved");
        commitRows(rowsRef.current.filter((r) => r.id !== id));
        goneRef.current = id;
        toast.message(VERSION_GONE_MESSAGE);
        openFallback();
        return;
      }
      // The call failed (network, deploy skew) or the server refused: keep the
      // edits pending and try again with a growing pause, up to a point.
      pendingRef.current = new Set([...paths, ...pendingRef.current]);
      if ("stale" in res && res.stale) toastActionFailure(res, "Couldn't save");
      const attempt = attemptRef.current;
      if (attempt < RETRY_MS.length) {
        attemptRef.current = attempt + 1;
        setSaveState("retrying");
        timerRef.current = setTimeout(() => void runSave(), RETRY_MS[attempt]);
      } else {
        setSaveState("failed");
        toast.error(res.error || "Couldn't save");
      }
    })();
    inFlightRef.current = job;
    return job;
  }, [patchRow, adopt, commitTrials, queueTrial, commitClash, commitRows, openFallback]);

  const resolveClash = useCallback(
    (keep: "mine" | "theirs") => {
      const c = clashRef.current;
      if (!c) return;
      commitClash(null);
      baseRef.current = { id: c.server.id, revision: c.server.revision, ...docOf(c.server) };
      if (keep === "theirs") {
        pendingRef.current = new Set();
        patchRow(c.server.id, () => c.server);
        setSaveState("saved");
        return;
      }
      pendingRef.current = new Set(c.paths);
      patchRow(c.server.id, () => ({ ...c.server, ...c.mine }));
      void runSave();
    },
    [commitClash, patchRow, runSave],
  );

  const scheduleSave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void runSave(), AUTOSAVE_MS);
  }, [runSave]);

  const flush = useCallback(async () => {
    for (const ref of [timerRef, trialTimerRef]) {
      if (ref.current) clearTimeout(ref.current);
      ref.current = null;
    }
    await Promise.all([runSave(), runTrialSave()]);
    if (inFlightRef.current) await inFlightRef.current;
  }, [runSave, runTrialSave]);

  const retry = useCallback(() => {
    attemptRef.current = 0;
    trialAttemptRef.current = 0;
    void flush();
  }, [flush]);

  const updateData = useCallback(
    (path: string | string[], fn: (data: VersionData) => VersionData) => {
      const id = openIdRef.current;
      const row = rowsRef.current.find((r) => r.id === id);
      if (!id || !row || !access.edit) return;
      const trial = trialsRef.current[id];
      if (row.liveSince || trial) {
        const data = fn((trial ?? row).data);
        // Typed back to what it was: there is nothing left to try.
        const same = changedPaths(row.data, data).length === 0;
        commitTrials(same ? without(trialsRef.current, id) : { ...trialsRef.current, [id]: { base: row.data, data } });
        queueTrial(id);
        return;
      }
      for (const p of typeof path === "string" ? [path] : path) pendingRef.current.add(p);
      patchRow(id, (r) => ({ ...r, data: fn(r.data) }));
      setSaveState("dirty");
      scheduleSave();
    },
    [scheduleSave, access.edit, commitTrials, queueTrial, patchRow],
  );

  const rename = useCallback(
    async (patch: Pick<VersionRow, "name" | "notes">) => {
      const id = openIdRef.current;
      if (!id) return;
      pendingRef.current.add("name");
      pendingRef.current.add("notes");
      patchRow(id, (r) => ({ ...r, ...patch }));
      await flush();
    },
    [patchRow, flush],
  );

  // Leaving with unsaved edits: the browser's own "are you sure" is the only
  // thing that can stop a tab close mid-debounce.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (busy()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // ── Catching up with other tabs and people ───────────────────────────────
  useEffect(() => {
    let stopped = false;
    const poll = async () => {
      if (stopped || document.hidden || busy()) return;
      const known = rowsRef.current.map((r) => ({ id: r.id, revision: r.revision }));
      const res = await safeAction(() => pollVersions({ known }));
      if (stopped || !res.ok) return; // a missed poll is nothing to report
      if (busy()) return; // edits landed meanwhile
      const changed = new Map(res.changed.map((c) => [c.id, c]));
      const deleted = new Set(res.deleted);
      const summaries = new Map(res.summaries.map((s) => [s.id, s]));
      const current = openIdRef.current;
      const next = rowsRef.current
        .filter((r) => !deleted.has(r.id))
        .map((r) => {
          const s = summaries.get(r.id);
          return changed.get(r.id) ?? (s ? { ...r, openedAt: s.openedAt, liveSince: s.liveSince } : r);
        });
      for (const c of res.changed) if (!rowsRef.current.some((r) => r.id === c.id)) next.push(c);
      commitRows(next.sort(byOpened));
      for (const c of res.changed) rebase(c);
      if (res.changed.length > 0 || deleted.size > 0) settle();
      if (current && deleted.has(current)) {
        goneRef.current = current;
        toast.message(VERSION_GONE_MESSAGE);
        openFallback();
      }
    };
    const onFocus = () => {
      if (!document.hidden) void poll();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const interval = setInterval(() => void poll(), POLL_MS);
    return () => {
      stopped = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      clearInterval(interval);
    };
  }, [commitRows, rebase, settle, openFallback]);

  // ── Setups ───────────────────────────────────────────────────────────────
  const switchTo = useCallback(
    (id: string) => {
      void (async () => {
        await flush();
        await actionSettled();
        startNav(() => router.push(`${pathname}?v=${id}`));
      })();
    },
    [flush, pathname, router, startNav],
  );

  const create = useCallback(
    async (input: CreateVersionInput) => {
      await flush();
      const res = await safeAction(() => createVersion(input));
      if (res.ok) adopt(res.version);
      return res;
    },
    [adopt, flush],
  );

  const remove = useCallback(
    async (id: string) => {
      const res = await safeAction(() => deleteVersion({ id }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't delete the scenario");
        return false;
      }
      commitRows(rowsRef.current.filter((r) => r.id !== id));
      commitTrials(without(trialsRef.current, id));
      if (openIdRef.current === id) {
        goneRef.current = id;
        pendingRef.current = new Set();
        openFallback();
        // A real navigation too: the tab's title is the server's to rename.
        await actionSettled();
        startNav(() => router.replace(`${pathname}?v=${openIdRef.current}`));
      }
      return true;
    },
    [commitRows, commitTrials, openFallback, pathname, router, startNav],
  );

  /** What a refused "Apply" / "Make live" brought back: the setups as they are. */
  const catchUp = useCallback(
    (res: Extract<LiveResult, { ok: false }>): string => {
      if (!res.moved) return res.error;
      commitRows([...res.moved].sort(byOpened));
      for (const r of res.moved) rebase(r);
      settle();
      if (!res.moved.some((r) => r.id === openIdRef.current)) openFallback();
      return res.error || LIVE_MOVED_MESSAGE;
    },
    [commitRows, rebase, settle, openFallback],
  );

  const applyTrial = useCallback(async () => {
    const id = openIdRef.current;
    const row = rowsRef.current.find((r) => r.id === id);
    const trial = id ? trialsRef.current[id] : undefined;
    if (!id || !row || !trial) return null;
    await holdTrial(id);
    const res = await safeAction(() => applyToLive({ id, revision: row.revision, data: trial.data }));
    if (!res.ok) {
      queueTrial(id);
      return "moved" in res ? catchUp(res) : res.error;
    }
    commitTrials(without(trialsRef.current, id));
    adopt(res.version);
    setSaveState("saved");
    return null;
  }, [holdTrial, queueTrial, catchUp, commitTrials, adopt]);

  const undoTrial = useCallback(async () => {
    const id = openIdRef.current;
    if (!id || !trialsRef.current[id]) return;
    commitTrials(without(trialsRef.current, id));
    queueTrial(id, 0);
  }, [commitTrials, queueTrial]);

  const keepTrial = useCallback(async () => {
    const id = openIdRef.current;
    const row = rowsRef.current.find((r) => r.id === id);
    const trial = id ? trialsRef.current[id] : undefined;
    if (!id || !row || !trial || row.liveSince) return;
    commitTrials(without(trialsRef.current, id));
    for (const p of changedPaths(row.data, trial.data)) pendingRef.current.add(p);
    patchRow(id, (r) => ({ ...r, data: trial.data }));
    trialDirtyRef.current.add(id);
    await flush();
  }, [commitTrials, patchRow, flush]);

  const saveTrialAs = useCallback(
    async (input: { name: string; notes: string }) => {
      const id = openIdRef.current;
      const trial = id ? trialsRef.current[id] : undefined;
      if (!id || !trial) return { ok: false as const, error: "There are no changes to save." };
      const res = await create({ ...input, from: { kind: "document", data: trial.data } });
      if (!res.ok) return res;
      // It lives on as the scenario; the live setup is back as it was.
      commitTrials(without(trialsRef.current, id));
      queueTrial(id, 0);
      switchTo(res.version.id);
      return res;
    },
    [create, commitTrials, queueTrial, switchTo],
  );

  const makeLive = useCallback(
    async (id: string) => {
      await flush();
      const row = rowsRef.current.find((r) => r.id === id);
      const now = rowsRef.current.find((r) => r.liveSince);
      if (!row) return VERSION_GONE_MESSAGE;
      const res = await safeAction(() =>
        makeLiveAction({ id, revision: row.revision, replaces: now ? { id: now.id, revision: now.revision } : null }),
      );
      if (!res.ok) return "moved" in res ? catchUp(res) : res.error;
      adopt(res.version);
      return null;
    },
    [flush, catchUp, adopt],
  );

  const stored = useMemo(() => rows.find((r) => r.id === openId) ?? null, [rows, openId]);
  const trial = openId ? trials[openId] : undefined;
  const open = useMemo(() => (stored && trial ? { ...stored, data: trial.data } : stored), [stored, trial]);
  const live = useMemo(() => rows.find((r) => r.liveSince) ?? null, [rows]);
  const isTrial = trial !== undefined;

  const value = useMemo<Ctx>(
    () => ({
      access, extras, versions: rows, open, stored, live, isTrial, saveState, clash, resolveClash, updateData, rename, switchTo,
      create, remove, applyTrial, undoTrial, keepTrial, saveTrialAs, makeLive, flush, retry,
    }),
    [
      access, extras, rows, open, stored, live, isTrial, saveState, clash, resolveClash, updateData, rename, switchTo,
      create, remove, applyTrial, undoTrial, keepTrial, saveTrialAs, makeLive, flush, retry,
    ],
  );

  return (
    <VersionContext.Provider value={value}>
      {/* The open setup is what the rail's Comments and Activity are about
          (2026-11-07) — on every page of the module, re-registered as `?v=`
          switches. */}
      {open && <CommentAnchor type="ps_version" id={open.id} />}
      {children}
    </VersionContext.Provider>
  );
}
