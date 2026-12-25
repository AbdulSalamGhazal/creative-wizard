"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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
        <DiffRow label="Plan curve">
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

/** The saves the page itself shows; the drawer has them all. */
const CARD_ROWS = 5;

/** "Oct 20, 2026, 2:32 PM" — lib/format's absolute date + time. */
const when = (iso: string): string => dateTimeLabel(iso);

/**
 * The Plan page's revisions: its last saves in a card, each opening the drawer
 * on itself. Every plan write since the feature shipped
 * leaves a snapshot; this lists them newest-first, shows the selected one
 * read-only, and diffs it against the plan as it stands now. Restoring is
 * gated by `budget.manage` — everyone else can still read the history.
 */
export function BudgetPlanRevisions({
  month,
  revisions,
  first,
  current,
  canManage,
  brand,
}: {
  month: string;
  revisions: PlanRevisionSummary[];
  /** The month's first plan — marked, and listed even when the list is capped. */
  first: PlanRevisionSummary | null;
  current: CurrentPlan;
  canManage: boolean;
  /** The brand the page rendered under — a restore is pinned to it. */
  brand: string;
}) {
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  // SNAPSHOTS LOAD WHEN PICKED (D14, 2026-10): the page lists summaries only;
  // the picked revision's snapshot is fetched once and kept for this visit.
  const [snapshots, setSnapshots] = useState<Record<string, BudgetPlanSnapshot>>({});
  const [loadFailedId, setLoadFailedId] = useState<string | null>(null);

  const listed = first && !revisions.some((r) => r.id === first.id) ? [...revisions, first] : revisions;
  const selected = listed.find((r) => r.id === selectedId) ?? null;
  const snapshot = selectedId ? (snapshots[selectedId] ?? null) : null;
  const diff = useMemo(
    () => (snapshot ? diffPlans(snapshot, current) : null),
    [snapshot, current],
  );

  const loadSnapshot = useCallback(async (id: string) => {
    setLoadFailedId(null);
    const res = await safeAction(() => loadPlanRevision({ revisionId: id }));
    if (!res.ok || !("snapshot" in res)) {
      setLoadFailedId(id);
      // A stale tab is told to reload; anything else is said inline below.
      if ("stale" in res && res.stale) toastActionFailure(res, "Couldn't load that revision");
      return;
    }
    setSnapshots((m) => ({ ...m, [id]: res.snapshot }));
  }, []);

  const pick = (r: PlanRevisionSummary) => {
    const next = r.id === selectedId ? null : r.id;
    setSelectedId(next);
    if (next && r.readable && !snapshots[next]) void loadSnapshot(next);
  };

  const restore = async () => {
    if (!selected) return;
    setIsPending(true);
    try {
      const res = await safeAction(() => restorePlanRevision({ revisionId: selected.id, brand }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't restore that revision");
        return;
      }
      // The action revalidated: the restored plan arrived in its response.
      toast.success(`Restored the plan saved ${when(selected.createdAt)}`);
      setOpen(false);
      setSelectedId(null);
    } finally {
      setIsPending(false);
    }
  };

  const openAt = (r: PlanRevisionSummary | null) => {
    setSelectedId(r?.id ?? null);
    if (r?.readable && !snapshots[r.id]) void loadSnapshot(r.id);
    setOpen(true);
  };
  // Nothing saved and nothing planned: the page's own empty state says it all.
  const hasPlan =
    current.allocations.length > 0 || current.reserveSpendUsd > 0 || current.plannedRevenueSar !== null;
  if (listed.length === 0 && !hasPlan) return null;

  return (
    <Sheet open={open} onOpenChange={(o) => !isPending && setOpen(o)}>
      <section className={cn(panelClass({ padding: "none" }), "p-2")} aria-labelledby="plan-revisions">
        <header className="flex flex-wrap items-center gap-2 px-3 pb-2 pt-3">
          <h2 id="plan-revisions" className={CARD_TITLE}>
            Revisions
          </h2>
          {listed.length > 0 && (
            <span className="text-xs tabular-nums text-ink-2">{int(listed.length)}</span>
          )}
          {listed.length > CARD_ROWS && (
            <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => openAt(null)}>
              See all
            </Button>
          )}
        </header>
        {listed.length === 0 && (
          <p className="px-3 pb-3 text-[13px] text-ink-2">
            No revisions yet. Every save, copy and restore records one, so you can compare and roll
            back later.
          </p>
        )}
        <ul>
          {listed.slice(0, CARD_ROWS).map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => openAt(r)}
                className="flex w-full flex-wrap items-center gap-x-4 gap-y-0.5 rounded-md px-3 py-2.5 text-left text-sm transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <span className="inline-flex items-center gap-2 tabular-nums text-ink sm:w-48">
                  {when(r.createdAt)}
                </span>
                <span className="text-[13px] text-ink-2 sm:w-36 sm:truncate" dir="auto">
                  {r.savedBy}
                </span>
                <span className="order-last w-full min-w-0 text-[13px] text-ink-2 sm:order-none sm:w-auto sm:flex-1 sm:truncate" dir="auto">
                  {r.note}
                </span>
                {r.id === first?.id && <Chip>First plan</Chip>}
                <span className="ml-auto font-semibold tabular-nums text-ink">{usd(r.plannedTotal)}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-module-ink" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </section>
      <SheetContent className="w-[min(34rem,100vw)] overflow-y-auto sm:max-w-none">
        <SheetHeader>
          <SheetTitle>Plan revisions</SheetTitle>
          <SheetDescription>
            Every saved version of {monthLabel(month)}&rsquo;s plan, newest first.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-4 px-4 pb-6">
          <ul className="space-y-1.5">
            {listed.map((r) => {
              const active = r.id === selectedId;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => pick(r)}
                    aria-expanded={active}
                    className={cn(
                      "w-full rounded-lg border px-3 py-2 text-left transition-colors",
                      active
                        ? "border-module/60 bg-module-soft"
                        : "border-line bg-surface hover:bg-surface-2",
                    )}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="inline-flex items-center gap-1.5 text-sm text-ink">
                        {when(r.createdAt)}
                        {r.id === first?.id && <Chip>First plan</Chip>}
                      </span>
                      <span className="tabular-nums text-sm text-ink-2">
                        {usd(r.plannedTotal)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-ink-2">
                      <span>
                        {r.savedBy}
                      </span>
                      <span className="tabular-nums">
                        {plural(r.allocationCount, "allocation")}
                      </span>
                    </div>
                    {r.note && <p className="mt-1 text-xs text-ink-2">{r.note}</p>}
                  </button>
                </li>
              );
            })}
          </ul>

          {selected && (
            <div className="space-y-3 rounded-md bg-surface-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-ink">
                  Saved {when(selected.createdAt)}
                </h3>
                {canManage && selected.readable && (
                  <Button type="button" size="xs" onClick={restore} disabled={isPending}>
                    <RotateCcw className="h-3 w-3" />
                    Restore this plan
                  </Button>
                )}
              </div>

              {!selected.readable ? (
                <p className="text-xs text-warn">
                  This revision was stored in a format the app no longer recognises,
                  so it can&rsquo;t be shown or restored.
                </p>
              ) : !snapshot ? (
                loadFailedId === selected.id ? (
                  <p className="text-xs text-ink-2">
                    Couldn&rsquo;t load this revision{" "}
                    <span aria-hidden>·</span>{" "}
                    <button
                      type="button"
                      onClick={() => void loadSnapshot(selected.id)}
                      className="rounded-sm text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                    >
                      Retry
                    </button>
                  </p>
                ) : (
                  // The snapshot's shape while it loads: the allocation table's
                  // header and rows, the summary line, the diff block.
                  <div className="space-y-2" aria-busy="true" aria-label="Loading this revision">
                    <div className="flex justify-between">
                      <Skeleton className="h-3 w-32" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                    {Array.from({ length: Math.max(1, Math.min(selected.allocationCount, 6)) }).map(
                      (_, i) => (
                        <div key={i} className="flex justify-between">
                          <Skeleton className="h-4 w-40" />
                          <Skeleton className="h-4 w-16" />
                        </div>
                      ),
                    )}
                    <Skeleton className="h-3 w-3/4" />
                    <div className="border-t border-line pt-2 space-y-1.5">
                      <Skeleton className="h-3 w-28" />
                      <Skeleton className="h-3 w-full" />
                    </div>
                  </div>
                )
              ) : (
                <>
                  {/* The snapshot, read-only */}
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
                            No allocations in this revision.
                          </td>
                        </tr>
                      )}
                      {snapshot.allocations.map((a) => (
                        <tr key={budgetComboKey(a.platform, a.objective)}>
                          <td className="py-1">
                            <span className="inline-flex items-center gap-1.5">
                              <PlatformLogo platform={a.platform} />
                              <span className="text-ink-2">
                                {PLATFORM_LABEL[a.platform as keyof typeof PLATFORM_LABEL] ??
                                  a.platform}
                              </span>
                              <span className="text-ink-3">·</span>
                              {a.objective}
                            </span>
                          </td>
                          <td className="py-1 text-right tabular-nums">
                            {usd(a.plannedSpend)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-xs text-ink-2">
                    Revenue target{" "}
                    {snapshot.plannedRevenueSar !== null
                      ? sar(snapshot.plannedRevenueSar)
                      : "—"}{" "}
                    · reserve {usd(snapshot.reserveSpendUsd)}
                    {selected.mode === "curve" &&
                      selected.weightOverrides > 0 &&
                      ` · ${plural(selected.weightOverrides, "special day")}`}
                  </p>

                  {/* What restoring would change */}
                  <div className="border-t border-line pt-2">
                    <h4 className="text-label text-ink-2">Vs the current plan</h4>
                    {diff?.identical ? (
                      <p className="mt-1 text-xs text-ink-2">
                        Identical — restoring would change nothing.
                      </p>
                    ) : (
                      diff && (
                        <div className="mt-1">
                          <PlanDiffList
                            diff={diff}
                            before={current}
                            after={snapshot}
                            words={RESTORE_WORDS}
                          />
                        </div>
                      )
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
