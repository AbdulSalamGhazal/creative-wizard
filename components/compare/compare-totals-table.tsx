"use client";

import { useMemo } from "react";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { COMPARE_COLORS } from "@/components/charts/compare-chart";
import { int, pct, roas, usd } from "@/lib/format";
import type { Kpis } from "@/db/queries/performance";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { EmptyState } from "@/components/ui/empty-state";
import Link from "@/components/nav/link";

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
export function CompareTotalsTable({ sides }: { sides: CompareSideTotals[] }) {
  const columns = useMemo<DataColumn<CompareSideTotals>[]>(
    () => [
      {
        key: "label",
        label: "Side",
        align: "left",
        pinned: true,
        render: (s) => (
          <span className="inline-flex items-center gap-2 whitespace-nowrap font-medium text-ink">
            <span
              className="h-2 w-2 shrink-0 rounded-sm"
              style={{
                background:
                  COMPARE_COLORS[sides.indexOf(s) % COMPARE_COLORS.length],
              }}
            />
            {s.label}
          </span>
        ),
        csv: (s) => s.label,
      },
      {
        key: "selection",
        label: "Selection",
        align: "left",
        render: (s) => (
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
        csv: (s) => selectionText(s.selection),
      },
      ...COLUMNS.map<DataColumn<CompareSideTotals>>((c) => ({
        key: c.key,
        label: c.label,
        align: "right",
        render: (s) => (
          <span className={c.strong ? "text-ink" : "text-ink-2"}>
            {c.fmt(s.totals[c.key])}
          </span>
        ),
        csv: (s) => s.totals[c.key],
      })),
    ],
    [sides],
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
      columns={columns}
      rows={sides}
      rowKey={(s) => s.label}
      {...cols.tableProps}
      minWidthClass="min-w-max"
      empty={
        <EmptyState size="sm" title="Pick a side to compare." />
      }
    />
  );
}
