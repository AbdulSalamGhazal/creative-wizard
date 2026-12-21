"use client";

import { useMemo, useState } from "react";
import Link from "@/components/nav/link";
import { Hash } from "lucide-react";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { DeltaBadge } from "@/components/kpi/delta-badge";
import { int, pct, roas, usd } from "@/lib/format";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { computeDelta, type Delta } from "@/lib/period";
import { cn } from "@/lib/utils";
import type { AngleMetrics, AngleRollupRow } from "@/db/queries/trends";
import { EmptyState } from "@/components/ui/empty-state";
import { Chip } from "@/components/ui/chip";

type Num = number | null;
const DASH = "—";
const fPct = (v: Num) => (v === null ? DASH : pct(v));
const fRatio = (v: Num) => roas(v);
const fInt = (v: Num) => (v === null ? DASH : int(v));

type Key = keyof AngleMetrics;

interface Col {
  key: Key;
  label: string;
  fmt: (v: Num) => string;
  /** Lower is better (ranks ascending; delta colours invert). */
  lower?: boolean;
}

// Every numeric column (Angle is the row label, shown separately).
const COLS: Col[] = [
  { key: "creatives", label: "Creatives", fmt: fInt },
  { key: "spend", label: "Spend", fmt: usd },
  { key: "impressions", label: METRIC_LABEL.impressions, fmt: fInt },
  { key: "clicks", label: "Clicks", fmt: fInt },
  { key: "conversions", label: METRIC_LABEL.conversions, fmt: fInt },
  { key: "revenue", label: METRIC_LABEL.revenue, fmt: usd },
  { key: "ctr", label: "CTR", fmt: fPct },
  { key: "cvr", label: "CvR", fmt: fPct },
  { key: "cpa", label: "CPA", fmt: usd, lower: true },
  { key: "cpm", label: "CPM", fmt: usd, lower: true },
  { key: "cpc", label: "CPC", fmt: usd, lower: true },
  { key: "roas", label: "ROAS", fmt: fRatio },
  { key: "voc", label: "VOC", fmt: fPct },
  { key: "hookRate", label: "Hook", fmt: fPct },
  { key: "holdRate", label: "Hold", fmt: fPct },
  { key: "completeRate", label: "Complete", fmt: fPct },
  { key: "aov", label: "AOV", fmt: usd },
  // Offered, hidden by default (2026-11): the funnel counts, same scan.
  { key: "landingPageViews", label: METRIC_LABEL.landingPageViews, fmt: fInt },
  { key: "addToCart", label: METRIC_LABEL.addToCart, fmt: fInt },
  { key: "addPayment", label: METRIC_LABEL.addPayment, fmt: fInt },
];

const DEFAULT_VISIBLE = new Set<Key>([
  "creatives", "spend", "conversions", "ctr", "cvr", "cpa", "roas", "hookRate",
]);

/** The first-visit state, as the columns system states it: what is HIDDEN. */
const DEFAULT_HIDDEN = COLS.filter((c) => !DEFAULT_VISIBLE.has(c.key)).map((c) => c.key);
const COLUMN_KEYS = COLS.map((c) => c.key as string);

type Mode = "values" | "rank" | "avg" | "prev";

const MODES: { k: Mode; label: string }[] = [
  { k: "values", label: "Values" },
  { k: "rank", label: "Rank" },
  { k: "avg", label: "Vs avg" },
  { k: "prev", label: "Vs prev" },
];

const ABSENT: Delta = { pct: null, mode: "absent" };

/**
 * The angles table, and since 2026-12 also Breakdown's products table
 * (`noun="product"`, its own remembered columns): the same metrics, the same
 * four readings, one row per product — whose link opens the Library on it.
 */
export function AngleRollupTable({
  rows,
  noun = "angle",
  links,
}: {
  rows: AngleRollupRow[];
  noun?: "angle" | "product";
  /** Row label → its Library address (products); angles build their own. */
  links?: Record<string, string>;
}) {
  const isAngle = noun === "angle";
  // Columns are remembered per user per brand now (2026-10) — the per-browser
  // visible-set is gone, and the first-visit tail is `defaultHidden`.
  const cols = useTableColumns({
    tableKey: isAngle ? TABLE_KEYS.TRENDS_ANGLES : TABLE_KEYS.TRENDS_PRODUCTS,
    hideable: COLUMN_KEYS,
    defaults: COLUMN_KEYS,
    defaultHidden: DEFAULT_HIDDEN,
  });
  const [sortKey, setSortKey] = useState<string>("spend");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [mode, setMode] = useState<Mode>("values");

  // Per-column rank maps (good direction) and cross-angle averages.
  const { rankMaps, avgs } = useMemo(() => {
    const rankMaps: Record<string, Map<string, number>> = {};
    const avgs: Record<string, number | null> = {};
    for (const c of COLS) {
      const vals = rows
        .map((r) => ({ angle: r.angle, v: r[c.key] as Num }))
        .filter((x): x is { angle: string; v: number } => x.v !== null);
      const s = [...vals].sort((a, b) => (c.lower ? a.v - b.v : b.v - a.v));
      const m = new Map<string, number>();
      s.forEach((x, i) => m.set(x.angle, i + 1));
      rankMaps[c.key] = m;
      avgs[c.key] = vals.length ? vals.reduce((s, x) => s + x.v, 0) / vals.length : null;
    }
    return { rankMaps, avgs };
  }, [rows]);

  // Every mode keeps the value visible; non-default modes append an indicator.
  const cell = (r: AngleRollupRow, c: Col) => {
    const v = r[c.key] as Num;
    const value = <span className="text-ink">{c.fmt(v)}</span>;
    if (mode === "values") return value;
    if (mode === "rank") {
      const rk = rankMaps[c.key]?.get(r.angle);
      return (
        <>
          {value}
          {rk ? (
            <Chip size="sm" tone={rk <= 3 ? "brand" : "outline"} className="tabular-nums">
              #{rk}
            </Chip>
          ) : null}
        </>
      );
    }
    if (mode === "avg") {
      const avg = avgs[c.key] ?? null;
      const delta: Delta =
        v === null || avg === null || avg === 0 ? ABSENT : { pct: (v - avg) / avg, mode: "pct" };
      return (
        <>
          {value}
          <DeltaBadge delta={delta} inverted={c.lower} />
        </>
      );
    }
    const prevV = r.prev ? ((r.prev[c.key] as Num) ?? null) : null;
    return (
      <>
        {value}
        <DeltaBadge delta={r.prev ? computeDelta(v, prevV) : ABSENT} inverted={c.lower} />
      </>
    );
  };

  const columns = useMemo<DataColumn<AngleRollupRow>[]>(() => {
    const angleCol: DataColumn<AngleRollupRow> = {
      key: "angle",
      label: isAngle ? "Angle" : "Product",
      align: "left",
      sortable: true,
      pinned: true,
      defaultSortDir: "asc",
      sortValue: (r) => r.angle,
      render: (r) => (
        <Link
          prefetch="intent"
          href={links?.[r.angle] ?? `/library?angles=${encodeURIComponent(r.angle)}`}
          className="inline-flex max-w-[11rem] items-center gap-1.5 text-ink transition-colors hover:text-brand sm:max-w-none"
          title={r.angle}
        >
          {isAngle && <Hash className="w-3 h-3 shrink-0 text-ink-3" />}
          {/* An angle is user-created text; the phone cap keeps this pinned
              cell inside the frame, and `truncate` needs it to bite. */}
          <span className="truncate">{r.angle}</span>
        </Link>
      ),
    };
    const metricCols: DataColumn<AngleRollupRow>[] = COLS.map((c) => ({
      key: c.key,
      label: c.label,
      align: "right",
      sortable: true,
      sortValue: (r) => (r[c.key] as Num) ?? null,
      render: (r) => (
        <span className="inline-flex items-center justify-end gap-1.5">{cell(r, c)}</span>
      ),
    }));
    return [angleCol, ...metricCols];
    // cell() closes over mode/rankMaps/avgs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, rankMaps, avgs, isAngle, links]);

  const modeHint =
    mode === "rank" ? `Each cell is the ${noun}'s rank among all ${noun}s for that metric.`
    : mode === "avg" ? `Each cell is the delta vs the average ${noun} this period.`
    : mode === "prev" ? "Each cell is the delta vs the previous period."
    : null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="inline-flex items-center rounded-md border border-line bg-surface-2 p-0.5 text-xs">
          {MODES.map((m) => (
            <button
              key={m.k}
              type="button"
              onClick={() => setMode(m.k)}
              className={cn(
                "px-2.5 py-1 rounded-sm transition-colors",
                mode === m.k ? "bg-surface text-ink shadow-sm" : "text-ink-3 hover:text-ink",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {modeHint && <span className="text-[11px] text-ink-3 hidden md:inline">{modeHint}</span>}
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.angle}
        sort={sortKey}
        dir={dir}
        {...cols.tableProps}
        onSort={(key, d) => {
          setSortKey(key);
          setDir(d);
        }}
        csvFileName={isAngle ? "by-angle" : "by-product"}
        minWidthClass="min-w-[760px]"
        empty={
          <EmptyState
            title={isAngle ? "No creatives carry an angle in this window." : "No product spent in this window."}
            kind="filtered"
          />
        }
      />
    </div>
  );
}
