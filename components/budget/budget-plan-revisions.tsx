"use client";

import { useCallback, useState, type ReactNode } from "react";
import { Eye, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Callout } from "@/components/ui/callout";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { UserAvatar } from "@/components/user/user-avatar";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { PLATFORM_LABEL } from "@/lib/palette";
import { dateTimeLabel, int, plural, roas, sar, usd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { budgetComboKey, monthLabel } from "@/lib/budget";
import { dayRanges } from "@/lib/budget-plan-csv";
import { loadPlanRevision, restorePlanRevision } from "@/app/actions/budget";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { PlanRevisionSummary } from "@/db/queries/budget";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import type { BudgetPlanSnapshot } from "@/validators/budget";
import { panelClass } from "@/components/ui/panel";
import { CARD_TITLE } from "@/components/budget/budget-shared";

/** The current plan, in the same shape as a snapshot, for diffing. */
export interface CurrentPlan {
  allocations: Array<{ platform: string; objective: string; plannedSpend: number }>;
  plannedRevenueSar: number | null;
  reserveSpendUsd: number;
  dayWeights: Record<number, number>;
  /** Absent → a curve month with no day cells and no stored ROAS. */
  mode?: "curve" | "daily";
  days?: Array<{ day: number; platform: string; objective: string; plannedSpend: number }>;
  targetRoas?: number | null;
  dayRevenue?: readonly number[] | null;
  unplannedDays?: readonly number[];
}

interface AllocDiff {
  key: string;
  platform: string;
  objective: string;
  from: number | null; // the revision
  to: number | null; // the current plan
  kind: "added" | "removed" | "changed";
}

/**
 * What restoring this revision would change, expressed as CURRENT → REVISION:
 * "added" means the current plan has a row the revision doesn't (restoring
 * drops it), "removed" means the revision has one the current plan lost
 * (restoring brings it back). Reading it that way keeps the arrow pointing the
 * direction the button would actually move the plan.
 */
export function diffPlans(revision: BudgetPlanSnapshot, current: CurrentPlan) {
  const rev = new Map(
    revision.allocations.map((a) => [budgetComboKey(a.platform, a.objective), a.plannedSpend]),
  );
  const cur = new Map(
    current.allocations.map((a) => [budgetComboKey(a.platform, a.objective), a.plannedSpend]),
  );
  const rows: AllocDiff[] = [];
  for (const key of new Set([...rev.keys(), ...cur.keys()])) {
    const [platform, objective] = key.split("|") as [string, string];
    const from = rev.get(key) ?? null;
    const to = cur.get(key) ?? null;
    if (from === to) continue;
    rows.push({
      key,
      platform,
      objective,
      from,
      to,
      kind: from === null ? "added" : to === null ? "removed" : "changed",
    });
  }
  rows.sort((a, b) => (a.key < b.key ? -1 : 1));

  // Compare the curves by PLACEMENT, not by how many days are weighted:
  // {15: 2} and {20: 3} are the same count and a completely different month.
  // A stored weight of 1 is the default, so it counts as absent either side.
  const meaningful = (weights: Record<string | number, number>) =>
    Object.entries(weights)
      .filter(([, w]) => w !== 1)
      .map(([day, w]) => `${Number(day)}:${w}`)
      .sort()
      .join(",");
  const revCurve = meaningful(revision.dayWeights);
  const curCurve = meaningful(current.dayWeights);
  const revWeights = Object.values(revision.dayWeights).filter((w) => w !== 1).length;
  const curWeights = Object.values(current.dayWeights).filter((w) => w !== 1).length;

  // A daily month is planned by its DAY CELLS, and carries its target ROAS:
  // the same totals spread differently — or a switch between curve and daily —
  // is a different plan. The diff used to compare only allocations, revenue,
  // reserve and curve weights, so a daily → curve revision read "Identical"
  // while restoring it reshaped the month (W1-13).
  const curMode = current.mode ?? "curve";
  const cells = (days: ReadonlyArray<{ day: number; platform: string; objective: string; plannedSpend: number }>) =>
    days
      .filter((d) => d.plannedSpend !== 0)
      .map((d) => `${d.day}|${budgetComboKey(d.platform, d.objective)}:${d.plannedSpend}`)
      .sort()
      .join(",");
  const modeChanged = revision.mode !== curMode;
  const daysChanged = cells(revision.days) !== cells(current.days ?? []);
  const curRoas = current.targetRoas ?? null;
  const targetRoasChanged = revision.targetRoas !== curRoas;
  const dayRevenueChanged =
    (revision.dayRevenue ?? []).join(",") !== (current.dayRevenue ?? []).join(",");
  const later = (days: readonly number[] | undefined) => dayRanges(days ?? []);
  const revLater = later(revision.unplannedDays);
  const curLater = later(current.unplannedDays);
  return {
    rows,
    revenueChanged: revision.plannedRevenueSar !== current.plannedRevenueSar,
    reserveChanged: revision.reserveSpendUsd !== current.reserveSpendUsd,
    weightsChanged: revCurve !== curCurve,
    revWeights,
    curWeights,
    modeChanged,
    revMode: revision.mode,
    curMode,
    daysChanged,
    revDays: revision.days.length,
    curDays: (current.days ?? []).length,
    targetRoasChanged,
    dayRevenueChanged,
    laterChanged: revLater !== curLater,
    revLater,
    curLater,
    revRoas: revision.targetRoas,
    curRoas,
    identical:
      rows.length === 0 &&
      revision.plannedRevenueSar === current.plannedRevenueSar &&
      revision.reserveSpendUsd === current.reserveSpendUsd &&
      revCurve === curCurve &&
      !modeChanged &&
      !daysChanged &&
      !dayRevenueChanged &&
      revLater === curLater &&
      !targetRoasChanged,
  };
}

export type PlanDiff = ReturnType<typeof diffPlans>;

/**
 * One line per thing that differs between two versions of a month, `before` →
 * `after`. The drawer reads current → revision (what restoring would do); the
 * save warning reads what this page loaded → what the colleague left.
 */
export function PlanDiffList({
  diff,
  before,
  after,
  words,
}: {
  diff: PlanDiff;
  before: Pick<CurrentPlan, "plannedRevenueSar" | "reserveSpendUsd">;
  after: Pick<CurrentPlan, "plannedRevenueSar" | "reserveSpendUsd">;
  words: Record<AllocDiff["kind"], string>;
}) {
  const bothCurve = diff.revMode === "curve" && diff.curMode === "curve";
  const daysMoved = !bothCurve && (diff.modeChanged || diff.daysChanged);
  const target = (v: number | null) => (v === null ? "—" : sar(v));
  return (
    <ul className="space-y-0.5 text-xs">
      {diff.rows.map((d) => (
        <li key={d.key} className="flex items-baseline justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-ink-2">
            <PlatformLogo platform={d.platform} />
            {PLATFORM_LABEL[d.platform as keyof typeof PLATFORM_LABEL] ?? d.platform} · {d.objective}
            {words[d.kind] && <span className="text-xs text-ink-2">{words[d.kind]}</span>}
          </span>
          <DiffValue before={d.to === null ? "—" : usd(d.to)} after={d.from === null ? "—" : usd(d.from)} />
        </li>
      ))}
      {diff.revenueChanged && (
        <DiffRow label="Revenue target">
          <DiffValue before={target(before.plannedRevenueSar)} after={target(after.plannedRevenueSar)} />
        </DiffRow>
      )}
      {diff.reserveChanged && (
        <DiffRow label="Reserve">
          <DiffValue before={usd(before.reserveSpendUsd)} after={usd(after.reserveSpendUsd)} />
        </DiffRow>
      )}
      {bothCurve && diff.targetRoasChanged && (
        <DiffRow label="Target ROAS">
          <DiffValue before={roas(diff.curRoas)} after={roas(diff.revRoas)} />
        </DiffRow>
      )}
      {bothCurve && diff.weightsChanged && (
        <DiffRow label="Spread over the month">
          {diff.curWeights === diff.revWeights ? (
            <span className="whitespace-nowrap">{plural(diff.curWeights, "special day")}, changed</span>
          ) : (
            <DiffValue before={int(diff.curWeights)} after={plural(diff.revWeights, "special day")} />
          )}
        </DiffRow>
      )}
      {daysMoved && (
        <DiffRow label="Money per day">
          <span>changed</span>
        </DiffRow>
      )}
      {diff.laterChanged && (
        <DiffRow label="Days not planned">
          <DiffValue before={diff.curLater || "none"} after={diff.revLater || "none"} />
        </DiffRow>
      )}
      {!daysMoved && diff.dayRevenueChanged && !diff.revenueChanged && (
        <DiffRow label="Revenue target per day">
          <span>changed</span>
        </DiffRow>
      )}
    </ul>
  );
}

function DiffRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="flex items-baseline justify-between gap-2 text-ink-2">
      <span>{label}</span>
      {children}
    </li>
  );
}

function DiffValue({ before, after }: { before: string; after: string }) {
  return (
    <span className="whitespace-nowrap tabular-nums text-ink-2">
      {before} → <span className="text-ink">{after}</span>
    </span>
  );
}

const RESTORE_WORDS = {
  added: "would be dropped",
  removed: "would return",
  changed: "",
} as const;

/** What the page lists (`listPlanRevisionSummaries`' own bound). */
const LISTED_MAX = 50;

/** "Oct 20, 2026, 2:32 PM" — lib/format's absolute date + time. */
const when = (iso: string): string => dateTimeLabel(iso);

/** The month's whole budget in that version: its platforms and its reserve. */
const totalOf = (r: PlanRevisionSummary): number => r.plannedTotal + r.reserveSpendUsd;

/** An edit in progress, listed above the saved versions. */
export interface UnsavedPlan {
  words: string;
  total: number;
  by: { name: string; avatarUrl: string | null } | null;
}

/**
 * History of plan changes (Studio as drawn, 2026-12-27): every saved version
 * of the month, newest first, each with Open — the version in full, and what
 * restoring it would change — and Restore, which asks first and shows the same
 * change. A restore is a full replace through the one plan writer and leaves a
 * version of its own, so it is undone the same way. Restoring is gated by
 * `budget.manage`; everyone else can still read the history.
 */
export function BudgetPlanRevisions({
  month,
  revisions,
  first,
  current,
  canManage,
  brand,
  unsaved = null,
  onRestored,
}: {
  month: string;
  revisions: PlanRevisionSummary[];
  /** The month's first plan — marked, and listed even when the list is capped. */
  first: PlanRevisionSummary | null;
  current: CurrentPlan;
  canManage: boolean;
  /** The brand the page rendered under — a restore is pinned to it. */
  brand: string;
  unsaved?: UnsavedPlan | null;
  /** The page drops its draft: it was typed over the plan just replaced. */
  onRestored?: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [restoreId, setRestoreId] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  // SNAPSHOTS LOAD WHEN PICKED (D14, 2026-10): the page lists summaries only;
  // the picked revision's snapshot is fetched once and kept for this visit.
  const [snapshots, setSnapshots] = useState<Record<string, BudgetPlanSnapshot>>({});
  const [loadFailedId, setLoadFailedId] = useState<string | null>(null);

  const listed = first && !revisions.some((r) => r.id === first.id) ? [...revisions, first] : revisions;
  const opened = listed.find((r) => r.id === openId) ?? null;
  const restoring = listed.find((r) => r.id === restoreId) ?? null;

  const loadSnapshot = useCallback(async (id: string) => {
    setLoadFailedId(null);
    const res = await safeAction(() => loadPlanRevision({ revisionId: id }));
    if (!res.ok || !("snapshot" in res)) {
      setLoadFailedId(id);
      // A stale tab is told to reload; anything else is said inline below.
      if ("stale" in res && res.stale) toastActionFailure(res, "Couldn't load that version");
      return;
    }
    setSnapshots((m) => ({ ...m, [id]: res.snapshot }));
  }, []);
  const ensureLoaded = (r: PlanRevisionSummary) => {
    if (r.readable && !snapshots[r.id]) void loadSnapshot(r.id);
  };

  const askRestore = (r: PlanRevisionSummary) => {
    ensureLoaded(r);
    setRestoreId(r.id);
  };

  const restore = async () => {
    if (!restoring) return;
    setIsPending(true);
    try {
      const res = await safeAction(() => restorePlanRevision({ revisionId: restoring.id, brand }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't restore that version");
        return;
      }
      // The action revalidated: the restored plan arrived in its response.
      toast.success(`Restored the plan saved ${when(restoring.createdAt)}`);
      setRestoreId(null);
      setOpenId(null);
      onRestored?.();
    } finally {
      setIsPending(false);
    }
  };

  const restoreSnapshot = restoring ? (snapshots[restoring.id] ?? null) : null;
  const restoreDiff = restoreSnapshot ? diffPlans(restoreSnapshot, current) : null;

  // Nothing saved and nothing planned: the page's own empty state says it all.
  const hasPlan =
    current.allocations.length > 0 || current.reserveSpendUsd > 0 || current.plannedRevenueSar !== null;
  if (listed.length === 0 && !hasPlan && !unsaved) return null;

  return (
    <section className={cn(panelClass({ padding: "none" }), "p-2")} aria-labelledby="plan-history">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 pb-2 pt-3">
        <h2 id="plan-history" className={CARD_TITLE}>
          History of plan changes
        </h2>
        {listed.length > 0 && (
          <span className="text-[13px] tabular-nums text-ink-2">
            {revisions.length >= LISTED_MAX
              ? `the latest ${LISTED_MAX} versions of this month`
              : `${plural(listed.length, "version")} of this month`}
          </span>
        )}
      </header>
      {listed.length === 0 && !unsaved && (
        <p className="px-3 pb-3 text-[13px] text-ink-2">
          No versions yet. Every save, copy and restore adds one, so you can compare and go back
          later.
        </p>
      )}
      <ul>
        {unsaved && (
          <HistoryRow
            name={unsaved.by?.name ?? null}
            avatarUrl={unsaved.by?.avatarUrl ?? null}
            title={unsaved.words}
            chip={<Chip tone="warn">Not saved</Chip>}
            at="Now"
            total={unsaved.total}
          />
        )}
        {listed.map((r) => (
          <HistoryRow
            key={r.id}
            name={r.savedBy}
            avatarUrl={r.savedByAvatar}
            title={r.note ?? "Plan saved"}
            chip={r.id === first?.id ? <Chip tone="brand">First plan</Chip> : null}
            at={when(r.createdAt)}
            total={r.readable ? totalOf(r) : null}
          >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Open the version saved ${when(r.createdAt)}`}
              onClick={() => {
                ensureLoaded(r);
                setOpenId(r.id);
              }}
            >
              <Eye className="h-3.5 w-3.5" />
              Open
            </Button>
            {canManage && (
              <DisabledReason
                disabled={!r.readable}
                reason="Stored in a format the app no longer reads, so it can't be restored."
              >
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Restore the version saved ${when(r.createdAt)}`}
                  disabled={!r.readable || isPending}
                  onClick={() => askRestore(r)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restore
                </Button>
              </DisabledReason>
            )}
          </HistoryRow>
        ))}
      </ul>
      {listed.length > 0 && (
        <p className="px-3 pb-3 pt-2 text-xs text-ink-2">
          Open shows a version in full and what restoring it would change. A restore becomes a new
          version.
        </p>
      )}

      {/* One version, in full. */}
      <Sheet open={opened !== null} onOpenChange={(o) => !o && !isPending && setOpenId(null)}>
        <SheetContent className="w-[min(34rem,100vw)] overflow-y-auto sm:max-w-none">
          <SheetHeader>
            <SheetTitle>{opened ? (opened.note ?? "Plan saved") : "Plan version"}</SheetTitle>
            <SheetDescription>
              {opened && `${monthLabel(month)} · ${opened.savedBy} · ${when(opened.createdAt)}`}
            </SheetDescription>
          </SheetHeader>
          {opened && (
            <div className="space-y-4 px-4 pb-6">
              {!opened.readable ? (
                <p className="text-xs text-warn">
                  This version was stored in a format the app no longer recognises, so it can&rsquo;t
                  be shown or restored.
                </p>
              ) : (
                <VersionDetail
                  revision={opened}
                  snapshot={snapshots[opened.id] ?? null}
                  failed={loadFailedId === opened.id}
                  onRetry={() => void loadSnapshot(opened.id)}
                  current={current}
                />
              )}
              {canManage && opened.readable && (
                <Button type="button" variant="outline" onClick={() => askRestore(opened)} disabled={isPending}>
                  <RotateCcw className="h-4 w-4" />
                  Restore this version
                </Button>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Asks before replacing, with the change in front of the reader. No
          typing to confirm: the plan it replaces stays in this same list. */}
      <Dialog open={restoring !== null} onOpenChange={(o) => !o && !isPending && setRestoreId(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Restore this version?</DialogTitle>
            <DialogDescription>
              {restoring &&
                `${monthLabel(month)} goes back to the plan ${restoring.savedBy} saved ${when(restoring.createdAt)}. The plan it replaces stays in the history.`}
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-3">
            {restoring && !restoreSnapshot ? (
              loadFailedId === restoring.id ? (
                <LoadFailed onRetry={() => void loadSnapshot(restoring.id)} />
              ) : (
                <VersionSkeleton rows={2} />
              )
            ) : (
              restoreDiff &&
              restoreSnapshot && (
                <section aria-label="What it changes" className="max-h-64 overflow-y-auto rounded-md bg-surface-2 p-3">
                  {restoreDiff.identical ? (
                    <p className="text-xs text-ink-2">This is the current plan. Nothing would change.</p>
                  ) : (
                    <PlanDiffList diff={restoreDiff} before={current} after={restoreSnapshot} words={RESTORE_WORDS} />
                  )}
                </section>
              )
            )}
            {unsaved && <Callout tone="warn">Your unsaved changes will be dropped.</Callout>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setRestoreId(null)} disabled={isPending}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void restore()}
              disabled={isPending || !restoreDiff || restoreDiff.identical}
            >
              <RotateCcw className="h-4 w-4" />
              Restore
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** One version: who, what, when, the month's money, and what can be done with it. */
function HistoryRow({
  name,
  avatarUrl,
  title,
  chip,
  at,
  total,
  children,
}: {
  name: string | null;
  avatarUrl: string | null;
  title: string;
  chip: ReactNode;
  at: string;
  total: number | null;
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md px-3 py-2.5 transition-colors hover:bg-surface-2">
      <UserAvatar name={name} src={avatarUrl} size="lg" />
      <div className="min-w-0 flex-1 basis-48">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-sm font-semibold text-ink" dir="auto">
            {title}
          </span>
          {chip}
        </p>
        <p className="text-xs tabular-nums text-ink-2">
          <bdi>{name ?? "Unknown"}</bdi> · {at}
        </p>
      </div>
      {/* The actions' width is held on every row, so the amounts line up. */}
      <div className="flex w-full items-center justify-between gap-3 sm:w-auto">
        <span className="pl-11 text-sm font-semibold tabular-nums text-ink sm:pl-0">
          {total === null ? "—" : usd(total)}
        </span>
        <span className="flex items-center justify-end gap-1 sm:w-48">{children}</span>
      </div>
    </li>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <p className="text-xs text-ink-2">
      Couldn&rsquo;t load this version <span aria-hidden>·</span>{" "}
      <button
        type="button"
        onClick={onRetry}
        className="rounded-sm text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
      >
        Retry
      </button>
    </p>
  );
}

/** A version's shape while it loads: the allocation rows, then the change block. */
function VersionSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading this version">
      {Array.from({ length: Math.max(1, Math.min(rows, 6)) }).map((_, i) => (
        <div key={i} className="flex justify-between">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
      <Skeleton className="h-3 w-3/4" />
      <Skeleton className="h-3 w-full" />
    </div>
  );
}

/** A version read-only, and what restoring it would change. */
function VersionDetail({
  revision,
  snapshot,
  failed,
  onRetry,
  current,
}: {
  revision: PlanRevisionSummary;
  snapshot: BudgetPlanSnapshot | null;
  failed: boolean;
  onRetry: () => void;
  current: CurrentPlan;
}) {
  if (!snapshot) return failed ? <LoadFailed onRetry={onRetry} /> : <VersionSkeleton rows={revision.allocationCount} />;
  const diff = diffPlans(snapshot, current);
  return (
    <>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-ink-2">
            <th className="py-1 font-normal">Platform · stage</th>
            <th className="py-1 text-right font-normal">Planned (USD)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {snapshot.allocations.length === 0 && (
            <tr>
              <td colSpan={2} className="py-2 text-ink-2">
                No money on any platform in this version.
              </td>
            </tr>
          )}
          {snapshot.allocations.map((a) => (
            <tr key={budgetComboKey(a.platform, a.objective)}>
              <td className="py-1">
                <span className="inline-flex items-center gap-1.5">
                  <PlatformLogo platform={a.platform} />
                  <span className="text-ink-2">
                    {PLATFORM_LABEL[a.platform as keyof typeof PLATFORM_LABEL] ?? a.platform}
                  </span>
                  <span className="text-ink-3">·</span>
                  {a.objective}
                </span>
              </td>
              <td className="py-1 text-right tabular-nums">{usd(a.plannedSpend)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-ink-2">
        Revenue target {snapshot.plannedRevenueSar !== null ? sar(snapshot.plannedRevenueSar) : "—"} ·
        reserve {usd(snapshot.reserveSpendUsd)}
        {revision.mode === "curve" &&
          revision.weightOverrides > 0 &&
          ` · ${plural(revision.weightOverrides, "special day")}`}
      </p>
      <div className="rounded-md bg-surface-2 p-3">
        <h3 className="text-label text-ink-2">What restoring it changes</h3>
        <div className="mt-1">
          {diff.identical ? (
            <p className="text-xs text-ink-2">Nothing: this is the current plan.</p>
          ) : (
            <PlanDiffList diff={diff} before={current} after={snapshot} words={RESTORE_WORDS} />
          )}
        </div>
      </div>
    </>
  );
}
