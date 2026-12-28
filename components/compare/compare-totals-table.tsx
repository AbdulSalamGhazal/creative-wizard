"use client";

import { useMemo } from "react";
import { ListHeading } from "@/components/creative/list-heading";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { COMPARE_COLORS } from "@/components/charts/compare-chart";
import { int, pct, roas, usd } from "@/lib/format";
import type { Kpis } from "@/db/queries/performance";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { EmptyState } from "@/components/ui/empty-state";
import Link from "@/components/nav/link";
import { Check } from "lucide-react";
import { ExplainSign } from "@/components/explain/explain";
import {
  BETTER_DIRECTION,
  betterSide,
  formatChange,
  isDirected,
  relativeChange,
} from "@/lib/compare-diff";

type MetricKey = Exclude<keyof Kpis, "funnelCpm" | "funnelCtr">;

type ColumnDef = {
  key: MetricKey;
  label: string;
  fmt: (v: number | null) => string;
  /** Stronger ink for the headline metrics. */
  strong?: boolean;
};

/**
 * Every metric the A/B totals table offers. `funnelCpm`/`funnelCtr` are
 * DELIBERATELY absent: they are `cpm`/`ctr` restricted to the platforms that
 * report a funnel, they exist for the dashboard's funnel-rates card alone, and
 * beside their unrestricted twins here they would read as a second, silently
 * different CPM. See `Kpis` for the rule.
 */
const COLUMNS: ColumnDef[] = [
  { key: "spend", label: METRIC_LABEL.spend, fmt: (v) => usd(v), strong: true },
  { key: "impressions", label: METRIC_LABEL.impressions, fmt: (v) => int(v) },
  { key: "clicks", label: METRIC_LABEL.clicks, fmt: (v) => int(v) },
  { key: "conversions", label: METRIC_LABEL.conversions, fmt: (v) => int(v) },
  { key: "conversionValue", label: METRIC_LABEL.revenue, fmt: (v) => usd(v) },
  { key: "landingPageViews", label: METRIC_LABEL.landingPageViews, fmt: (v) => int(v) },
  { key: "ctr", label: METRIC_LABEL.ctr, fmt: (v) => pct(v) },
  { key: "voc", label: METRIC_LABEL.voc, fmt: (v) => pct(v) },
  { key: "cvr", label: METRIC_LABEL.cvr, fmt: (v) => pct(v) },
  { key: "cpm", label: METRIC_LABEL.cpm, fmt: (v) => usd(v) },
  { key: "cpc", label: METRIC_LABEL.cpc, fmt: (v) => usd(v) },
  { key: "cpa", label: METRIC_LABEL.cpa, fmt: (v) => usd(v) },
  { key: "roas", label: METRIC_LABEL.roas, fmt: (v) => roas(v), strong: true },
  { key: "hookRate", label: METRIC_LABEL.hookRate, fmt: (v) => pct(v) },
  { key: "holdRate", label: METRIC_LABEL.holdRate, fmt: (v) => pct(v) },
  // Offered, hidden by default (they're not in DEFAULT_VISIBLE): the funnel
  // steps and two rates `kpis()` carries in the same SELECT.
  { key: "addToCart", label: METRIC_LABEL.addToCart, fmt: (v) => int(v) },
  { key: "addPayment", label: METRIC_LABEL.addPayment, fmt: (v) => int(v) },
  { key: "completeRate", label: "Complete", fmt: (v) => pct(v) },
  { key: "aov", label: "AOV", fmt: (v) => usd(v) },
];

/** The metrics a first visit shows; the rest are one click away. */
const DEFAULT_VISIBLE: MetricKey[] = [
  "spend",
  "impressions",
  "ctr",
  "cvr",
  "cpa",
  "roas",
  "hookRate",
];
/** The same statement in the columns system's own terms: what is HIDDEN. */
const DEFAULT_HIDDEN = COLUMNS.filter(
  (c) => !DEFAULT_VISIBLE.includes(c.key),
).map((c) => c.key as string);

/** One piece of what a side covers: a count, or a NAME that links to its page. */
export interface CompareSelectionPart {
  text: string;
  href?: string;
}

export interface CompareSideTotals {
  label: string;
  /** What the side covers, in order — joined with " · ". */
  selection: CompareSelectionPart[];
  totals: Kpis;
}

/** The selection as one line of text — the CSV cell. */
export const selectionText = (parts: readonly CompareSelectionPart[]): string =>
  parts.map((p) => p.text).join(" · ");

/**
 * The A/B totals table — one row per SIDE, on the shared `DataTable`.
 *
 * NOTHING SORTS HERE, on purpose: the rows are the comparison's two sides in
 * the order the page defines them, and re-ordering them by a metric would
 * break the pairing the colours, the chart and the controls all rely on. So no
 * column is `sortable` and the table takes no `onSort`.
 *
 * The columns control is the shared one (key `compare-totals`, per user per
 * brand). The old per-browser `compare-totals-cols` localStorage key is
 * retired and its values were NOT migrated, as the Library's and Store orders'
 * were not.
 */
/**
 * A row of the table: a side, or (Ads list 14.16) a later side's difference
 * against Side A — "B vs A", the % change in every column.
 */
type TotalsRow = CompareSideTotals & {
  /** Set on a difference row: the side it is measured against (Side A). */
  vs?: CompareSideTotals;
  /** The side's position, for its colour (a difference row: its own side's). */
  index: number;
};

export function CompareTotalsTable({ note, sides }: {
  /** Said beside the title when the sides cover different dates. */
  note?: string; sides: CompareSideTotals[] }) {
  // The sides, then one "B vs A" row per later side — under them, so the
  // pairing the colours and the chart rely on is untouched.
  const rows = useMemo<TotalsRow[]>(() => {
    const own = sides.map((s, index) => ({ ...s, index }));
    const base = sides[0];
    if (!base || sides.length < 2) return own;
    const diffs = sides.slice(1).map((s, i) => ({
      ...s,
      label: `${shortLabel(s.label)} vs ${shortLabel(base.label)}`,
      vs: base,
      index: i + 1,
    }));
    return [...own, ...diffs];
  }, [sides]);
  // The better side per judged metric (rates up, costs down; volumes none).
  const best = useMemo(() => {
    const m = new Map<MetricKey, number | null>();
    for (const c of COLUMNS) {
      if (!isDirected(c.key)) continue;
      m.set(c.key, betterSide(sides.map((s) => s.totals[c.key]), BETTER_DIRECTION[c.key]));
    }
    return m;
  }, [sides]);

  const columns = useMemo<DataColumn<TotalsRow>[]>(
    () => [
      {
        key: "label",
        label: "Side",
        align: "left",
        pinned: true,
        render: (s) => (
          <span className="inline-flex items-center gap-2 whitespace-nowrap font-medium text-ink">
            <span
              className={s.vs ? "h-2 w-2 shrink-0 rounded-sm opacity-40" : "h-2 w-2 shrink-0 rounded-sm"}
              style={{
                background: COMPARE_COLORS[s.index % COMPARE_COLORS.length],
              }}
            />
            <span className={s.vs ? "font-normal text-ink-2" : undefined}>{s.label}</span>
            {s.vs && s.index === 1 && <ExplainSign k="ads.compareChange" />}
          </span>
        ),
        csv: (s) => s.label,
      },
      {
        key: "selection",
        label: "Selection",
        align: "left",
        render: (s) =>
          s.vs ? null : (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-3">
            {s.selection.map((p, i) => (
              <span key={i} className="inline-flex items-center gap-1.5">
                {i > 0 && <span aria-hidden>·</span>}
                {p.href ? (
                  // ONE campaign or ad set: its name, and the way to its page.
                  <Link
                    prefetch="intent"
                    href={p.href}
                    title={p.text}
                    dir="auto"
                    className="block max-w-[16rem] truncate text-ink-2 no-underline transition-colors hover:text-ink"
                  >
                    {p.text}
                  </Link>
                ) : (
                  p.text
                )}
              </span>
            ))}
          </span>
        ),
        csv: (s) => (s.vs ? "" : selectionText(s.selection)),
      },
      ...COLUMNS.map<DataColumn<TotalsRow>>((c) => ({
        key: c.key,
        label: c.label,
        align: "right",
        render: (s) => {
          if (s.vs) {
            const change = relativeChange(s.vs.totals[c.key], s.totals[c.key]);
            return (
              <span className="text-ink-2" title={`${s.label}: ${c.fmt(s.totals[c.key])} vs ${c.fmt(s.vs.totals[c.key])}`}>
                {formatChange(change)}
              </span>
            );
          }
          const isBest = best.get(c.key) === s.index;
          return (
            <span
              className={
                "inline-flex items-center justify-end gap-1 " +
                (isBest ? "font-medium text-ink" : c.strong ? "text-ink" : "text-ink-2")
              }
            >
              {isBest && (
                <Check className="h-3 w-3 shrink-0 text-brand" aria-hidden />
              )}
              {c.fmt(s.totals[c.key])}
              {isBest && <span className="sr-only"> (the better of the sides)</span>}
            </span>
          );
        },
        csv: (s) =>
          // A difference row's cell reads as on screen ("+25.0%"), not a bare
          // fraction under a money header.
          s.vs ? formatChange(relativeChange(s.vs.totals[c.key], s.totals[c.key])) : s.totals[c.key],
      })),
    ],
    [best],
  );

  const columnKeys = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.COMPARE_TOTALS,
    hideable: columnKeys,
    defaults: columnKeys,
    defaultHidden: DEFAULT_HIDDEN,
  });

  return (
    <DataTable
      heading={
        <ListHeading
          title="Totals"
          count={note}
          beside={sides.length > 1 ? <ExplainSign k="ads.compareTick" /> : undefined}
        />
      }
      columns={columns}
      rows={rows}
      rowKey={(s) => s.label}
      {...cols.tableProps}
      minWidthClass="min-w-max"
      csvFileName="compare"
      empty={
        <EmptyState size="sm" title="Pick a side to compare." />
      }
    />
  );
}

/** "Side B" → "B": the difference row says "B vs A". */
function shortLabel(label: string): string {
  return label.replace(/^Side\s+/, "");
}
