"use client";

import { useMemo, useState } from "react";
import Link from "@/components/nav/link";
import {
  Circle,
  Clock,
  Minus,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ListHeading } from "@/components/creative/list-heading";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { int, pct, ratio, roas, usd } from "@/lib/format";
import {
  FATIGUE_TIER_ORDER,
  FATIGUE_WINDOWS,
  windowState,
  worstDrop,
  type FatigueAssessment,
  type FatigueTier,
  type FatigueWindowKey,
  type FatigueWindowMetrics,
} from "@/lib/launch-fatigue";
import { PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { shallowParams } from "@/lib/shallow-url";
import { EmptyState } from "@/components/ui/empty-state";
import { Chip } from "@/components/ui/chip";
import { panelClass } from "@/components/ui/panel";
import { PriorityStars } from "@/components/creative/priority-stars";
import { StageChips } from "@/components/creative/stage-chips";

export interface LaunchFatigueViewRow {
  creativeId: string;
  /** Each row is one creative on one platform (2026-12, list 13.19a). */
  platform: PlatformKey;
  name: string;
  productName: string;
  type: string;
  launchDate: string;
  derived: boolean;
  daysSinceLaunch: number;
  href: string;
  /** Manual priority (1..3), null = unrated. */
  priority: number | null;
  /** Manual funnel stage(s), in funnel order; empty = unassigned. */
  stages: string[];
  assessment: FatigueAssessment;
  /** Each window's outcome COUNTS — the component sums the query already
   *  returns (offered, hidden by default, 2026-11). */
  outcomes: Record<FatigueWindowKey, { conversions: number; revenue: number }>;
}

const TIER_META: Record<
  FatigueTier,
  { row: string; badge: string; icon: React.ComponentType<{ className?: string }> }
> = {
  fatigued: {
    row: "bg-neg/[0.04]",
    badge: "border-transparent bg-neg/15 text-neg",
    icon: TrendingDown,
  },
  improving: {
    row: "bg-pos/[0.03]",
    badge: "border-transparent bg-pos/15 text-pos",
    icon: TrendingUp,
  },
  holding: {
    row: "",
    badge: "border-line bg-surface-2 text-ink-2",
    icon: Minus,
  },
  new: {
    row: "",
    badge: "border-transparent bg-module-soft-2 text-module-ink",
    icon: Sparkles,
  },
  low: {
    row: "",
    badge: "border-line bg-surface-2 text-ink-3",
    icon: Minus,
  },
};

function tierLabel(tier: FatigueTier, daysSinceLaunch: number): string {
  switch (tier) {
    case "fatigued":
      return "Fatigued";
    case "improving":
      return "Improving";
    case "holding":
      return "Holding";
    case "low":
      return "Low spend";
    case "new":
      return daysSinceLaunch < 8 ? "Too new" : "Launch only";
  }
}

function fmtPct(v: number): string {
  return `${v >= 0 ? "+" : "−"}${Math.round(Math.abs(v) * 100)}%`;
}

/** Total spend across the three windows. */
function totalSpend(a: FatigueAssessment): number {
  return a.w1.spend + a.w2.spend + a.w3.spend;
}

const CAUGHT_BY_TITLE: Record<NonNullable<FatigueAssessment["caughtBy"]>, string> = {
  windows: "ROAS fell 30% or more from the launch week to the latest window.",
  recent: "The last 7 days are 30% or more below its best window.",
  both: "ROAS fell 30% or more from the launch week, and the last 7 days are 30% or more below its best window.",
};

/** A launch's fatigue TREND (Fatigued / Improving / Holding / New / Low) — not
 *  a creative's Status (New / Active / Pause / Terminated), so not that name
 *  either (D28). A fatigued row says which test caught it, on hover. */
export function TrendBadge({
  tier,
  daysSinceLaunch,
  caughtBy,
}: {
  tier: FatigueTier;
  daysSinceLaunch: number;
  caughtBy?: FatigueAssessment["caughtBy"];
}) {
  const meta = TIER_META[tier];
  const Icon = meta.icon;
  return (
    <Chip className={meta.badge} title={caughtBy ? CAUGHT_BY_TITLE[caughtBy] : undefined}>
      <Icon />
      {tierLabel(tier, daysSinceLaunch)}
    </Chip>
  );
}

/**
 * The Fatigue page's client half (2026-12): the summary and the list share
 * ONE verdict filter — clicking a count shows only those rows (list 13.11),
 * clicking it again shows all. The filter is a shallow `?verdict=` write: the
 * rows are all on the page already, so it costs no render.
 */
export function FatigueView({
  rows,
  initialVerdict,
  summary,
  toolbar,
}: {
  rows: LaunchFatigueViewRow[];
  initialVerdict: FatigueTier | null;
  summary: Omit<Parameters<typeof LaunchFatigueSummary>[0], "verdict" | "onVerdict">;
  /** The list's own switch, at the end of its title row. */
  toolbar?: React.ReactNode;
}) {
  const [verdict, setVerdict] = useState<FatigueTier | null>(initialVerdict);
  const pick = (t: FatigueTier) => {
    const next = verdict === t ? null : t;
    setVerdict(next);
    shallowParams((p) => {
      if (next) p.set("verdict", next);
      else p.delete("verdict");
    }, "replace");
  };
  const shown = verdict ? rows.filter((r) => r.assessment.tier === verdict) : rows;
  return (
    <>
      {rows.length > 0 && <LaunchFatigueSummary {...summary} verdict={verdict} onVerdict={pick} />}
      <LaunchFatigueTable
        rows={shown}
        heading={
          <ListHeading
            title="Launches"
            count={
              // The header states the whole; a verdict says how much is left.
              shown.length === rows.length
                ? undefined
                : `${int(shown.length)} of ${int(rows.length)}`
            }
          >
            {toolbar}
          </ListHeading>
        }
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Summary                                                             */
/* ------------------------------------------------------------------ */

/** Portfolio summary across every launch in view: the blended ROAS decay curve,
 *  the net fatigue, and a verdict tally. */
export function LaunchFatigueSummary({
  count,
  totalSpend: spend,
  estimatedCount,
  counts,
  w1,
  w2,
  w3,
  drop,
  verdict,
  onVerdict,
}: {
  count: number;
  totalSpend: number;
  estimatedCount: number;
  counts: Record<FatigueTier, number>;
  w1: FatigueWindowMetrics;
  w2: FatigueWindowMetrics;
  w3: FatigueWindowMetrics;
  drop: number | null;
  /** The verdict the list is filtered to, if any. */
  verdict: FatigueTier | null;
  onVerdict: (t: FatigueTier) => void;
}) {
  const chipOrder: FatigueTier[] = [
    "fatigued",
    "holding",
    "improving",
    "new",
    "low",
  ];
  const metricsByKey: Record<FatigueWindowKey, FatigueWindowMetrics> = {
    w1,
    w2,
    w3,
  };
  const bars = FATIGUE_WINDOWS.map((w) => {
    const metrics = metricsByKey[w.key];
    return {
      label: w.short,
      metrics,
      // The launch week is the anchor, so it has no delta of its own.
      delta: w.key === "w1" ? null : deltaVs(metrics.roas, w1.roas),
    };
  });
  const maxRoas = Math.max(0, ...bars.map((b) => b.metrics.roas ?? 0));

  return (
    <div className={`${panelClass({ padding: "none" })} overflow-hidden`}>
      <div className="grid grid-cols-1 @4xl/main:grid-cols-[minmax(0,0.95fr)_minmax(0,1.5fr)_minmax(0,0.75fr)] divide-y divide-line @4xl/main:divide-x @4xl/main:divide-y-0">
        {/* Portfolio headline + verdict tally */}
        <div className="p-5 flex flex-col gap-4">
          <div>
            <div className="text-[13px] font-semibold text-ink-2">
              Launches in view
            </div>
            <div className="font-display text-3xl text-ink leading-none mt-1.5">
              {count}
            </div>
            <div className="text-xs text-ink-2 mt-1.5">
              {usd(spend)} total spend
            </div>
            {estimatedCount > 0 && (
              <div
                className="text-xs text-warn mt-1 inline-flex items-center gap-1"
                title="These creatives have no manual launch date, so their launch is estimated from the first day they spent."
              >
                <Clock className="w-3 h-3" />
                {estimatedCount} of {count} launch date
                {count === 1 ? "" : "s"} estimated
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 mt-auto">
            {chipOrder
              .filter((t) => counts[t] > 0)
              .map((t) => {
                const Icon = TIER_META[t].icon;
                const on = verdict === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onVerdict(t)}
                    aria-pressed={on}
                    title={on ? "Show every verdict" : `Show only ${tierLabel(t, 99).toLowerCase()}`}
                    className={cn(
                      "inline-flex h-6 items-center gap-1.5 px-2 rounded-full border border-transparent text-xs font-semibold transition-opacity",
                      TIER_META[t].badge,
                      on && "ring-1 ring-current",
                      verdict !== null && !on && "opacity-50 hover:opacity-100",
                    )}
                  >
                    <Icon className="w-3 h-3" />
                    {tierLabel(t, 99)}
                    <span className="font-semibold tabular-nums">{counts[t]}</span>
                  </button>
                );
              })}
          </div>
        </div>

        {/* Blended ROAS decay — the centerpiece, as a mini bar chart */}
        <div className="p-5">
          <div className="text-[13px] font-semibold text-ink-2">
            Blended ROAS by window
          </div>
          <div className="mt-4 flex items-end gap-5">
            {bars.map((b) => (
              <DecayBar
                key={b.label}
                label={b.label}
                metrics={b.metrics}
                delta={b.delta}
                maxRoas={maxRoas}
              />
            ))}
          </div>
        </div>

        {/* Net fatigue */}
        <div className="p-5 flex flex-col justify-center">
          <div className="text-[13px] font-semibold text-ink-2">
            Net fatigue
          </div>
          {drop === null ? (
            <div className="font-display text-3xl text-ink-3 leading-none mt-2">—</div>
          ) : (
            <div
              className={cn(
                "font-display text-4xl leading-none mt-2 tabular-nums",
                drop > 0.001 ? "text-neg" : drop < -0.001 ? "text-pos" : "text-ink",
              )}
            >
              {fmtPct(-drop)}
            </div>
          )}
          <div className="text-xs text-ink-2 mt-2 leading-snug">
            launch week → latest window, weighted across all spend
          </div>
        </div>
      </div>
    </div>
  );
}

function deltaVs(roas: number | null, baseRoas: number | null): number | null {
  return baseRoas !== null && baseRoas > 0 && roas !== null
    ? (roas - baseRoas) / baseRoas
    : null;
}

/** One bar in the blended-ROAS decay chart. Height ∝ ROAS; the delta vs the
 *  launch week is colored by direction. */
function DecayBar({
  label,
  metrics,
  delta,
  maxRoas,
}: {
  label: string;
  metrics: FatigueWindowMetrics;
  delta: number | null;
  maxRoas: number;
}) {
  const hasData = metrics.roas !== null;
  const heightPct =
    hasData && maxRoas > 0
      ? Math.max(8, Math.round((metrics.roas! / maxRoas) * 100))
      : 0;
  const tone =
    delta === null
      ? "bg-ink-2/40"
      : delta < -0.001
        ? "bg-neg/70"
        : delta > 0.001
          ? "bg-pos/70"
          : "bg-ink-2/40";
  return (
    <div className="flex-1 min-w-0 flex flex-col items-center gap-1.5">
      <div className="text-sm tabular-nums text-ink font-medium leading-none">
        {hasData ? (
          <>
            {ratio(metrics.roas)}
            <span className="text-ink-3">×</span>
          </>
        ) : (
          <span className="text-ink-3">—</span>
        )}
      </div>
      <div className="w-full h-12 flex items-end justify-center">
        <div
          className={cn("w-8 rounded-t-sm transition-all", tone)}
          style={{ height: `${heightPct}%` }}
        />
      </div>
      <div className="text-xs text-ink-2 text-center leading-tight">
        {label}
      </div>
      {delta !== null && (
        <div
          className={cn(
            "text-[11px] tabular-nums leading-none",
            delta < -0.001 ? "text-neg" : delta > 0.001 ? "text-pos" : "text-ink-3",
          )}
        >
          {fmtPct(delta)}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Table — on the shared DataTable primitive (2026-10)                  */
/* ------------------------------------------------------------------ */

export type SortKey =
  | "status"
  | "creative"
  | "platform"
  | "launched"
  | "spend"
  | FatigueWindowKey
  /** The last 7 days against the best window (2026-12, list 13.6). */
  | "recent"
  /** Per-window spend: `w1Spend` … — the opt-in columns. */
  | `${FatigueWindowKey}Spend`
  | "fatigue"
  // ── Offered, hidden by default (2026-11): the row already carries them ──
  | "product"
  | "type"
  | "age"
  | "priority"
  | "stages"
  | `${FatigueWindowKey}Conv`
  | `${FatigueWindowKey}Revenue`
  | `${FatigueWindowKey}Roas`
  // Each window's CTR and CPA as their own sortable numbers (2026-12, 13.7 —
  // the window cell prints them under its ROAS).
  | `${FatigueWindowKey}Ctr`
  | `${FatigueWindowKey}Cpa`;
type Dir = "asc" | "desc";

/**
 * Columns whose first click sorts ASCENDING (the rest sort descending first).
 * Carried over verbatim — it is now each column's `defaultSortDir`, which is
 * how DataTable asks the same question.
 */
export const ASC_FIRST = new Set<SortKey>([
  "status",
  "creative",
  "platform",
  // Worst against its best first, and the cheapest CPA first (2026-12).
  "recent",
  ...FATIGUE_WINDOWS.map((w) => `${w.key}Cpa` as SortKey),
  "launched",
  "product",
  "type",
  "stages",
]);

/** The one place that decides a column's first-click direction. */
export const firstDir = (key: SortKey): Dir => (ASC_FIRST.has(key) ? "asc" : "desc");

/**
 * The column set. The WINDOW columns derive from `FATIGUE_WINDOWS` — never
 * hand-listed, so adding a fourth window is a one-line change in
 * `lib/launch-fatigue.ts`.
 */
const COLUMN_KEYS: SortKey[] = [
  "platform",
  "status",
  "launched",
  "spend",
  ...FATIGUE_WINDOWS.map((w) => w.key as SortKey),
  "recent",
  "fatigue",
  ...FATIGUE_WINDOWS.map((w) => spendKey(w.key)),
  "product",
  "type",
  "age",
  "priority",
  "stages",
  ...FATIGUE_WINDOWS.flatMap((w) => [
    `${w.key}Conv` as SortKey,
    `${w.key}Revenue` as SortKey,
    `${w.key}Roas` as SortKey,
    `${w.key}Ctr` as SortKey,
    `${w.key}Cpa` as SortKey,
  ]),
];

/**
 * Per-window SPEND, offered and hidden by default (2026-10): the assessment
 * already carries each window's spend — the total Spend column is its sum —
 * and "the ROAS halved" reads differently when the second window carried $200
 * than when it carried $12,000. Derived from `FATIGUE_WINDOWS` like every
 * other window column, so a fourth window brings its own.
 */
function spendKey(key: FatigueWindowKey): SortKey {
  return `${key}Spend` as SortKey;
}
const SPEND_KEYS: SortKey[] = FATIGUE_WINDOWS.map((w) => spendKey(w.key));

/**
 * Everything a first visit hides: the per-window spend (2026-10) and the
 * 2026-11 additions — product and type as their own sortable columns (the
 * Creative cell already prints them as a subtitle), the age in days, and each
 * window's conversions / revenue / ROAS as plain sortable numbers.
 */
const DEFAULT_HIDDEN: SortKey[] = [
  ...SPEND_KEYS,
  "product",
  "type",
  "age",
  "priority",
  "stages",
  ...FATIGUE_WINDOWS.flatMap((w) => [
    `${w.key}Conv` as SortKey,
    `${w.key}Revenue` as SortKey,
    `${w.key}Roas` as SortKey,
    `${w.key}Ctr` as SortKey,
    `${w.key}Cpa` as SortKey,
  ]),
];

export function LaunchFatigueTable({
  rows,
  heading,
}: {
  rows: LaunchFatigueViewRow[];
  /** The title row inside the table's card. */
  heading?: React.ReactNode;
}) {
  const [sortKey, setSortKey] = useState<SortKey>("status");
  const [dir, setDir] = useState<Dir>("asc");

  /**
   * THE WRAPPER OWNS THE SORT, like the Library and the campaign-records
   * table. `compareRows` is a ROW comparator — status is a composite (tier,
   * then biggest drop, then newest launch) that no single `sortValue` scalar
   * can express — so no column carries one and DataTable never re-sorts
   * locally; it renders the rows already in order and drives the header
   * clicks. That keeps this migration behaviour-identical, nulls and all
   * (a window with no ROAS still sorts as 0, exactly as before).
   */
  const sorted = useMemo(() => {
    const arr = [...rows];
    arr.sort((a, b) => {
      const c = compareRows(a, b, sortKey);
      return dir === "asc" ? c : -c;
    });
    return arr;
  }, [rows, sortKey, dir]);

  const columns = useMemo<DataColumn<LaunchFatigueViewRow>[]>(() => {
    const windowCols: DataColumn<LaunchFatigueViewRow>[] = FATIGUE_WINDOWS.map((w) => ({
      key: w.key,
      label: w.label,
      align: "right" as const,
      sortable: true,
      defaultSortDir: firstDir(w.key as SortKey),
      render: (r) => (
        <WindowCell
          label={w.label}
          metrics={r.assessment[w.key]}
          state={windowState(r.daysSinceLaunch, w.startDay, w.endDay)}
          daysSinceLaunch={r.daysSinceLaunch}
          w1Roas={w.key === "w1" ? null : r.assessment.w1.roas}
        />
      ),
      csvColumns: [{ label: `${w.label} ROAS`, value: (r) => r.assessment[w.key].roas }],
    }));

    const spendCols: DataColumn<LaunchFatigueViewRow>[] = FATIGUE_WINDOWS.map((w) => ({
      key: spendKey(w.key),
      label: `${w.short} spend`,
      align: "right" as const,
      sortable: true,
      defaultSortDir: "desc" as const,
      render: (r) => <span className="text-ink-2">{usd(r.assessment[w.key].spend)}</span>,
      csv: (r) => r.assessment[w.key].spend,
    }));

    const outcomeCols: DataColumn<LaunchFatigueViewRow>[] = FATIGUE_WINDOWS.flatMap((w) => [
      {
        key: `${w.key}Conv`,
        label: `${w.short} conv.`,
        align: "right" as const,
        sortable: true,
        defaultSortDir: "desc" as const,
        render: (r: LaunchFatigueViewRow) => (
          <span className="text-ink-2">{int(r.outcomes[w.key].conversions)}</span>
        ),
        csv: (r: LaunchFatigueViewRow) => r.outcomes[w.key].conversions,
      },
      {
        key: `${w.key}Revenue`,
        label: `${w.short} revenue`,
        align: "right" as const,
        sortable: true,
        defaultSortDir: "desc" as const,
        render: (r: LaunchFatigueViewRow) => (
          <span className="text-ink-2">{usd(r.outcomes[w.key].revenue)}</span>
        ),
        csv: (r: LaunchFatigueViewRow) => r.outcomes[w.key].revenue,
      },
      {
        key: `${w.key}Roas`,
        label: `${w.short} ROAS`,
        align: "right" as const,
        sortable: true,
        defaultSortDir: "desc" as const,
        render: (r: LaunchFatigueViewRow) => (
          <span className="text-ink-2">{roas(r.assessment[w.key].roas)}</span>
        ),
        csv: (r: LaunchFatigueViewRow) => r.assessment[w.key].roas,
      },
      {
        key: `${w.key}Ctr`,
        label: `${w.short} CTR`,
        align: "right" as const,
        sortable: true,
        defaultSortDir: "desc" as const,
        render: (r: LaunchFatigueViewRow) => (
          <span className="text-ink-2">{pct(r.assessment[w.key].ctr)}</span>
        ),
        csv: (r: LaunchFatigueViewRow) => r.assessment[w.key].ctr,
      },
      {
        key: `${w.key}Cpa`,
        label: `${w.short} CPA`,
        align: "right" as const,
        sortable: true,
        defaultSortDir: firstDir(`${w.key}Cpa` as SortKey),
        render: (r: LaunchFatigueViewRow) => (
          <span className="text-ink-2">{usd(r.assessment[w.key].cpa)}</span>
        ),
        csv: (r: LaunchFatigueViewRow) => r.assessment[w.key].cpa,
      },
    ]);

    return [
      {
        // The identity column, and therefore the PINNED one: this table is
        // wide (three windows plus fatigue), and scrolling right without the
        // creative's name in view makes every other cell unreadable. Pinning
        // moves it first — DataTable always renders the pinned column there.
        key: "creative",
        label: "Creative",
        align: "left",
        sortable: true,
        pinned: true,
        defaultSortDir: firstDir("creative"),
        render: (r) => (
          // Responsive cap: the column is PINNED, and a sticky cell wider than
          // the visible frame stops pinning — on a phone the name would scroll
          // off the left edge. Desktop is unchanged.
          <div className="max-w-[12rem] sm:max-w-[20rem]">
            <Link
              prefetch="intent"
              href={r.href}
              title={r.name}
              className="block truncate font-medium text-ink transition-colors hover:text-brand"
            >
              {r.name}
            </Link>
            <div className="truncate text-[11px] text-ink-3">
              {r.productName} · {r.type}
            </div>
          </div>
        ),
        csv: (r) => r.name,
      },
      {
        // Which platform this row judges (list 13.19a) — a creative on three
        // platforms is three rows, each with its own verdict.
        key: "platform",
        label: "Platform",
        align: "left",
        sortable: true,
        defaultSortDir: firstDir("platform"),
        render: (r) => (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-ink-2">
            <PlatformLogo platform={r.platform} />
            {PLATFORM_LABEL[r.platform]}
          </span>
        ),
        csv: (r) => PLATFORM_LABEL[r.platform],
      },
      {
        // The KEY stays "status": it is stored in remembered column prefs
        // (trends-launches), and renaming it would orphan them. The LABEL is
        // "Trend" (D28) — "Status" is the creative's New/Active/Pause/
        // Terminated, a different thing on the next page over.
        key: "status",
        label: "Trend",
        align: "left",
        sortable: true,
        defaultSortDir: firstDir("status"),
        render: (r) => (
          <TrendBadge
            tier={r.assessment.tier}
            daysSinceLaunch={r.daysSinceLaunch}
            caughtBy={r.assessment.caughtBy}
          />
        ),
        csv: (r) => r.assessment.tier,
      },
      {
        key: "launched",
        label: "Launched",
        align: "left",
        sortable: true,
        defaultSortDir: firstDir("launched"),
        render: (r) => (
          <>
            <div className="flex items-center gap-1.5">
              <span
                className="tabular-nums text-ink-2"
                title={r.derived ? undefined : "Manual launch date set on the creative."}
              >
                {r.derived ? "≈ " : ""}
                {r.launchDate}
              </span>
              {r.derived && (
                <Chip
                  size="sm"
                  tone="warn"
                  title="Estimated from the first day with spend on this platform — no launch date is typed on the creative, or this platform started later."
                >
                  est.
                </Chip>
              )}
            </div>
            <div className="text-[11px] text-ink-3">{r.daysSinceLaunch}d ago</div>
          </>
        ),
        csv: (r) => r.launchDate,
      },
      {
        key: "spend",
        label: "Spend",
        align: "right",
        sortable: true,
        defaultSortDir: firstDir("spend"),
        render: (r) => <span className="text-ink-2">{usd(totalSpend(r.assessment))}</span>,
        csv: (r) => totalSpend(r.assessment),
      },
      ...windowCols,
      {
        // The last 7 days with data on the row's platform, against its best
        // window (2026-12, list 13.6): an old winner that dies after day 90
        // shows here.
        key: "recent",
        label: "Last 7 days",
        align: "right",
        sortable: true,
        defaultSortDir: firstDir("recent"),
        render: (r) => <RecentCell a={r.assessment} />,
        csv: (r) => r.assessment.recent.roas,
      },
      {
        key: "fatigue",
        label: "Fatigue",
        align: "right",
        sortable: true,
        defaultSortDir: firstDir("fatigue"),
        render: (r) => {
          const drop = r.assessment.drop;
          if (drop === null) {
            return (
              <span className="text-ink-3" title="Not enough history yet to measure decay.">
                —
              </span>
            );
          }
          return (
            <span
              className={cn(
                "font-medium",
                drop > 0.001 ? "text-neg" : drop < -0.001 ? "text-pos" : "text-ink-2",
              )}
            >
              {fmtPct(-drop)}
            </span>
          );
        },
        csv: (r) => r.assessment.drop,
      },
      ...spendCols,
      {
        key: "product",
        label: "Product",
        align: "left",
        sortable: true,
        defaultSortDir: firstDir("product"),
        render: (r) => <span className="whitespace-nowrap text-ink-2">{r.productName}</span>,
        csv: (r) => r.productName,
      },
      {
        key: "type",
        label: "Type",
        align: "left",
        sortable: true,
        defaultSortDir: firstDir("type"),
        render: (r) => <span className="capitalize text-ink-2">{r.type}</span>,
        csv: (r) => r.type,
      },
      {
        key: "age",
        label: "Days since launch",
        align: "right",
        sortable: true,
        defaultSortDir: firstDir("age"),
        render: (r) => <span className="text-ink-2">{int(r.daysSinceLaunch)}</span>,
        csv: (r) => r.daysSinceLaunch,
      },
      {
        key: "priority",
        label: "Priority",
        align: "left",
        sortable: true,
        defaultSortDir: firstDir("priority"),
        render: (r) => <PriorityStars value={r.priority} />,
        csv: (r) => r.priority,
      },
      {
        key: "stages",
        label: "Stage",
        align: "left",
        sortable: true,
        defaultSortDir: firstDir("stages"),
        render: (r) => <StageChips stages={r.stages} />,
        csv: (r) => r.stages.join(", "),
      },
      ...outcomeCols,
    ];
  }, []);

  // The columns control, free from the primitive (phase 2): the layout already
  // serves this user's preference, so there is no page change to make.
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.TRENDS_LAUNCHES,
    hideable: COLUMN_KEYS,
    defaults: COLUMN_KEYS,
    defaultHidden: DEFAULT_HIDDEN,
  });

  return (
    <div className="space-y-2">
      <DataTable
        heading={heading}
        columns={columns}
        rows={sorted}
        rowKey={(r) => `${r.creativeId}|${r.platform}`}
        sort={sortKey}
        dir={dir}
        onSort={(key, d) => {
          setSortKey(key as SortKey);
          setDir(d);
        }}
        {...cols.tableProps}
        rowClassName={(r) =>
          cn(TIER_META[r.assessment.tier].row, r.assessment.tier === "low" && "opacity-60")
        }
        minWidthClass="min-w-max"
        csvFileName="launch-fatigue"
        empty={
          <EmptyState size="lg" title="No launched creatives match these filters." kind="filtered" />
        }
      />

      <FatigueLegend />
    </div>
  );
}

/**
 * A window cell's CONTENT. Distinguishes "window hasn't started yet" from "ran
 * but spent nothing here" from "window still in progress" — see point 2. The
 * `<td>` is DataTable's now; the three states and their wording are unchanged.
 */
export function WindowCell({
  label,
  metrics,
  state,
  daysSinceLaunch,
  w1Roas,
}: {
  label: string;
  metrics: FatigueWindowMetrics;
  state: "not_started" | "in_progress" | "complete";
  daysSinceLaunch: number;
  w1Roas: number | null;
}) {
  if (state === "not_started") {
    return (
      <span
        className="text-ink-3/40"
        title={`${label} haven’t elapsed yet — launched ${daysSinceLaunch}d ago.`}
      >
        –
      </span>
    );
  }

  if (metrics.roas === null) {
    // The window has begun (in progress or complete) but there was no spend.
    const title =
      state === "in_progress"
        ? `${label}: no spend yet — window still in progress.`
        : `${label}: no spend — paused or off during this window.`;
    return (
      <span title={title}>
        <Circle className="inline h-3 w-3 text-ink-3/70" aria-hidden />
      </span>
    );
  }

  const delta = deltaVs(metrics.roas, w1Roas);
  return (
    <span className="inline-flex flex-col items-end">
    <span className="inline-flex items-center justify-end gap-1 text-ink">
      {state === "in_progress" && (
        <span
          title={`${label} still in progress — ROAS so far, through day ${daysSinceLaunch + 1}.`}
          className="inline-flex"
        >
          <Clock className="h-3 w-3 text-ink-3/70" aria-hidden />
        </span>
      )}
      <span>
        {roas(metrics.roas)}
        {delta !== null && (
          <span
            className={cn(
              "ml-1 text-[11px]",
              delta < -0.001 ? "text-neg" : delta > 0.001 ? "text-pos" : "text-ink-3",
            )}
          >
            {fmtPct(delta)}
          </span>
        )}
      </span>
    </span>
    {/* CTR and CPA of the same window (list 13.7) — small, under the ROAS. */}
    <span className="text-[11px] text-ink-3 whitespace-nowrap">
      CTR {pct(metrics.ctr)} · CPA {usd(metrics.cpa)}
    </span>
    </span>
  );
}

/** The last 7 days' ROAS, and how far it sits from the best window. */
export function RecentCell({ a }: { a: FatigueAssessment }) {
  if (!a.recent.hasData) {
    return (
      <span title="No spend in the last 7 days with data on this platform.">
        <Circle className="inline h-3 w-3 text-ink-3/70" aria-hidden />
      </span>
    );
  }
  const vsBest = a.recentDrop === null ? null : -a.recentDrop;
  return (
    <span className="inline-flex flex-col items-end">
      <span className="text-ink">
        {roas(a.recent.roas)}
        {vsBest !== null && (
          <span
            className={cn(
              "ml-1 text-[11px]",
              vsBest < -0.001 ? "text-neg" : vsBest > 0.001 ? "text-pos" : "text-ink-3",
            )}
            title={`Against its best window, ${roas(a.bestRoas)}.`}
          >
            {fmtPct(vsBest)}
          </span>
        )}
      </span>
      <span className="text-[11px] text-ink-3 whitespace-nowrap">{usd(a.recent.spend)} spent</span>
    </span>
  );
}

export function FatigueLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-xs text-ink-2">
      <span className="inline-flex items-center gap-1.5">
        <span className="text-ink-3/40">–</span> window not started
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Circle className="w-3 h-3 text-ink-3/70" /> no spend in window
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Clock className="w-3 h-3 text-ink-3/70" /> window in progress (partial ROAS)
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Chip size="sm" tone="warn">
          est.
        </Chip>
        launch estimated from first spend day
      </span>
    </div>
  );
}

/**
 * EXPORTED for the unit test, which pins the order this table has always had —
 * the migration to `DataTable` must not change a single row's position.
 *
 * Comparator for the table. `status` reproduces the default tiered order
 *  (worst-first, biggest drop first, then newest launch). */
export function compareRows(
  a: LaunchFatigueViewRow,
  b: LaunchFatigueViewRow,
  key: SortKey,
): number {
  const aa = a.assessment;
  const bb = b.assessment;
  switch (key) {
    case "creative":
      return a.name.localeCompare(b.name) || a.platform.localeCompare(b.platform);
    case "platform":
      return (
        PLATFORM_LABEL[a.platform].localeCompare(PLATFORM_LABEL[b.platform]) ||
        a.name.localeCompare(b.name)
      );
    case "recent":
      // Worst against its best first: the biggest recent drop sorts lowest.
      return (bb.recentDrop ?? -Infinity) - (aa.recentDrop ?? -Infinity);
    case "launched":
      return a.launchDate.localeCompare(b.launchDate);
    case "spend":
      return totalSpend(aa) - totalSpend(bb);
    case "w1":
    case "w2":
    case "w3":
      return (aa[key].roas ?? 0) - (bb[key].roas ?? 0);
    case "w1Spend":
    case "w2Spend":
    case "w3Spend": {
      const w = key.slice(0, 2) as FatigueWindowKey;
      return aa[w].spend - bb[w].spend;
    }
    case "fatigue":
      return (aa.drop ?? 0) - (bb.drop ?? 0);
    case "product":
      return a.productName.localeCompare(b.productName) || a.name.localeCompare(b.name);
    case "type":
      return a.type.localeCompare(b.type) || a.name.localeCompare(b.name);
    case "age":
      return a.daysSinceLaunch - b.daysSinceLaunch;
    case "priority":
      // This table's rule: a missing value sorts as 0 (like a window with no
      // ROAS), so unrated sits with the lowest.
      return (a.priority ?? 0) - (b.priority ?? 0);
    case "stages":
      return a.stages.join(", ").localeCompare(b.stages.join(", "));
    case "w1Conv":
    case "w2Conv":
    case "w3Conv": {
      const w = key.slice(0, 2) as FatigueWindowKey;
      return a.outcomes[w].conversions - b.outcomes[w].conversions;
    }
    case "w1Revenue":
    case "w2Revenue":
    case "w3Revenue": {
      const w = key.slice(0, 2) as FatigueWindowKey;
      return a.outcomes[w].revenue - b.outcomes[w].revenue;
    }
    case "w1Ctr":
    case "w2Ctr":
    case "w3Ctr": {
      const w = key.slice(0, 2) as FatigueWindowKey;
      return (aa[w].ctr ?? 0) - (bb[w].ctr ?? 0);
    }
    case "w1Cpa":
    case "w2Cpa":
    case "w3Cpa": {
      // No CPA (nothing converted) sorts as the most expensive.
      const w = key.slice(0, 2) as FatigueWindowKey;
      return (aa[w].cpa ?? Infinity) - (bb[w].cpa ?? Infinity);
    }
    case "w1Roas":
    case "w2Roas":
    case "w3Roas": {
      // As the window columns do: no ROAS sorts as 0.
      const w = key.slice(0, 2) as FatigueWindowKey;
      return (aa[w].roas ?? 0) - (bb[w].roas ?? 0);
    }
    case "status": {
      const r = FATIGUE_TIER_ORDER[aa.tier] - FATIGUE_TIER_ORDER[bb.tier];
      if (r !== 0) return r;
      // Within a tier: biggest drop first — the worse of the two tests (list
      // 13.12) — nulls last, then newest launch.
      const av = worstDrop(aa) ?? -Infinity;
      const bv = worstDrop(bb) ?? -Infinity;
      if (av !== bv) return bv - av;
      return b.launchDate.localeCompare(a.launchDate);
    }
  }
}
