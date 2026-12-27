"use client";

import { PlatformName } from "@/components/platform/platform-logo";
import { SeriesSwatch } from "@/components/platform/platform-logo";
import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Area,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { areaFill, areaFills, useFillId } from "@/components/charts/area-fill";
import { MetricPicker } from "@/components/charts/metric-picker";
import { SeriesLegend } from "@/components/charts/series-legend";
import { ChartHeader, ChartShell, ExpandButton, SmoothToggle, GroupToggle, plotClass } from "@/components/charts/chart-shell";
import { smoothColumns } from "@/lib/chart-smooth";
import { fillDailyGaps, fillGroupSeries } from "@/lib/time-series";
import { int, intCompact, monthDay, roas, usd, usdCompact } from "@/lib/format";
import { useChartFit, ChartFitToggle } from "@/components/charts/chart-fit";
import type { MetricOverTimeRow } from "@/db/queries/performance";
import { CHART_CURSOR, ChartTooltip, CHART_STROKE } from "@/components/charts/chart-tooltip";
import { EmptyState } from "@/components/ui/empty-state";
import { useChartView } from "@/components/charts/use-chart-view";
import { DASHBOARD_CHART_PREFIX, type DashboardMetricKey } from "@/lib/dashboard-metric";

export interface OverTimeKey {
  key: string;
  label: string;
  color: string;
}

interface Props {
  rows: MetricOverTimeRow[];
  keys: OverTimeKey[];
  dimension: "platform" | "campaign";
  /** Shown next to "by campaign" (e.g. the pinned platform's name). */
  dimensionPlatform?: string;
  /** What the pinned-platform breakout is by: "campaign" or "ad set". */
  breakoutNoun?: string;
  /**
   * Grouped-total edge bounds (account data horizon + filter-set first-ever,
   * clamped to the window): the "All" line's leading/trailing pause zeros.
   * Per-dimension lines get their own edge fill upstream (platform dimension);
   * these apply only to the grouped line.
   */
  fillFrom?: string;
  fillTo?: string;
}

type MetricKey = DashboardMetricKey;

interface MetricDef {
  value: MetricKey;
  label: string;
  additive: boolean;
  pick: (r: MetricOverTimeRow) => number | null;
  /** Denominator for a ratio metric — lets Group recombine it correctly
   *  (sum(value·weight)/sum(weight) = sum(numerator)/sum(denominator)) rather
   *  than averaging ratios. Omitted for additive metrics. */
  weight?: (r: MetricOverTimeRow) => number | null;
  fmt: (v: number | null) => string;
}

const METRICS: MetricDef[] = [
  { value: "spend", label: "Spend", additive: true, pick: (r) => r.spend, fmt: usd },
  { value: "revenue", label: "Revenue", additive: true, pick: (r) => r.conversionValue, fmt: usd },
  { value: "conversions", label: "Conversions", additive: true, pick: (r) => r.conversions, fmt: int },
  { value: "cpa", label: "CPA", additive: false, pick: (r) => r.cpa, weight: (r) => r.conversions, fmt: usd },
  {
    value: "roas",
    label: "ROAS",
    additive: false,
    pick: (r) => r.roas,
    weight: (r) => r.spend,
    fmt: (v) => roas(v),
  },
];
const METRIC_KEYS = METRICS.map((m) => m.value);

/** Combine many rows into one value: sum additive metrics; recombine a ratio
 *  from its weighted components so the grouped figure stays correct. */
function aggregate(def: MetricDef, rs: MetricOverTimeRow[]): number | null {
  if (def.additive) {
    let sum = 0;
    let any = false;
    for (const r of rs) {
      const v = def.pick(r);
      if (typeof v === "number") {
        sum += v;
        any = true;
      }
    }
    return any ? sum : null;
  }
  let num = 0;
  let den = 0;
  for (const r of rs) {
    const v = def.pick(r);
    const w = def.weight ? def.weight(r) : null;
    if (typeof v === "number" && typeof w === "number") {
      num += v * w;
      den += w;
    }
  }
  return den > 0 ? num / den : null;
}

function axisFormat(metric: MetricKey, v: number): string {
  if (metric === "conversions") return intCompact(v);
  if (metric === "roas") return roas(v);
  return usdCompact(v);
}

interface PivotRow {
  date: string;
  [series: string]: number | string | null;
}

/**
 * Daily metric per dimension (platform, or campaign when a single platform is
 * filtered) as separate lines. A dropdown in the header swaps which metric is
 * plotted; the data for every metric is sent up-front so switching is instant.
 */
export function MetricOverTimeChart({
  rows,
  keys,
  dimension,
  dimensionPlatform,
  breakoutNoun = "ad set",
  fillFrom,
  fillTo,
}: Props) {
  // Metric / Smooth / Group survive Back and a shared link (R-102). The
  // metric param is ALSO what the Dashboard's KPI tiles write (R-070): one
  // `?otm=` is the single source of truth; the picker only shows in
  // fullscreen, where the tiles are out of sight.
  const { metric, setMetric, smooth, setSmooth, group, setGroup } = useChartView<MetricKey>(
    DASHBOARD_CHART_PREFIX,
    METRIC_KEYS,
    "spend",
  );
  // Track which series are hidden (toggled off via the legend). A hidden-set
  // (not a shown-set) means series that appear later default to shown.
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const def = METRICS.find((m) => m.value === metric) ?? METRICS[0]!;
  // Recharts resolves a STRING dataKey through lodash get(), which treats "." /
  // "[" / "]" as a nested path — so a campaign name like "2.0 Launch ➤ Broad"
  // would silently plot nothing (looked up as row["2"]["0 Launch ➤ Broad"]).
  // Map every series to a safe synthetic id (s0, s1, …) used for the pivot
  // property AND the <Line dataKey>; the real name lives only in the label.
  const safeKeys = useMemo(
    () => keys.map((k, i) => ({ ...k, id: `s${i}` })),
    [keys],
  );
  const idByKey = useMemo(
    () => new Map(safeKeys.map((k) => [k.key, k.id])),
    [safeKeys],
  );
  const shown = useMemo(
    () => new Set(keys.filter((k) => !hidden.has(k.key)).map((k) => k.key)),
    [keys, hidden],
  );
  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // The lines actually drawn: one combined line when grouped, else the shown
  // series. (When grouped, the legend still picks WHICH series feed the total.)
  const lineSpecs = useMemo<Array<{ id: string; key: string; color: string; label: string }>>(() => {
    if (group) {
      return [
        {
          id: "all",
          key: "all",
          color: "var(--brand)",
          label: dimension === "campaign" ? `All ${breakoutNoun}s` : "All platforms",
        },
      ];
    }
    return safeKeys
      .filter((k) => !hidden.has(k.key))
      .map((k) => ({ id: k.id, key: k.key, color: k.color, label: k.label }));
  }, [group, dimension, breakoutNoun, safeKeys, hidden]);

  const seriesById = useMemo(
    () => new Map(lineSpecs.map((l) => [l.id, { key: l.key, label: l.label }])),
    [lineSpecs],
  );

  const data = useMemo<PivotRow[]>(() => {
    if (rows.length === 0) return [];
    if (group) {
      // One rotation-safe line over the union of the shown series' days,
      // trailing to the account data horizon (a paused account dips to 0) and
      // leading from the filter set's first-ever day. See fillGroupSeries.
      const shownRows = rows.filter((r) => shown.has(r.key));
      return fillGroupSeries(
        shownRows as unknown as Array<Record<string, unknown>>,
        {
          dateKey: "date",
          aggregate: (pts) =>
            aggregate(def, pts as unknown as MetricOverTimeRow[]),
          additive: def.additive,
          fillFrom,
          fillTo,
        },
      ) as PivotRow[];
    }
    // Ungrouped: one column per series. The per-series rows already carry their
    // own interior (+ platform-dimension edge) fill from the query; pivot them
    // straight. fillDailyGaps here only completes dates absent from EVERY series
    // (an account-wide pause) — those stay null so the lines break.
    const byDate = new Map<string, PivotRow>();
    for (const r of rows) {
      let e = byDate.get(r.date);
      if (!e) {
        e = { date: r.date };
        for (const k of safeKeys) e[k.id] = null;
        byDate.set(r.date, e);
      }
      const id = idByKey.get(r.key);
      if (id) e[id] = def.pick(r);
    }
    const sorted = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    return fillDailyGaps(sorted as Array<Record<string, unknown>>, {
      dateKey: "date",
      additiveKeys: [],
      ratioKeys: safeKeys.map((k) => k.id),
    }) as PivotRow[];
  }, [rows, group, shown, safeKeys, idByKey, def, fillFrom, fillTo]);

  const display = useMemo(
    () => (smooth ? smoothColumns(data, lineSpecs.map((l) => l.id)) : data),
    [smooth, data, lineSpecs],
  );

  // Robust Y-axis: cap a lone anomaly spike so the rest stays readable. Only
  // the drawn lines count, so hiding a spike rescales to fill the space.
  const yValues = useMemo(() => {
    const out: number[] = [];
    for (const row of display)
      for (const l of lineSpecs) {
        const v = row[l.id];
        if (typeof v === "number") out.push(v);
      }
    return out;
  }, [display, lineSpecs]);
  const fillId = useFillId();
  const fit = useChartFit(yValues);

  return (
    <ChartShell
      ariaLabel="Metric over time — expanded" summary={`${METRICS.find((m) => m.value === metric)?.label ?? metric} per day`}
      legend={
        keys.length > 0 ? (
          <SeriesLegend
            items={keys.map((k) => ({ key: k.key, label: k.label, color: k.color }))}
            shown={shown}
            onToggle={toggle}
            onShowAll={() => setHidden(new Set())}
          />
        ) : undefined
      }
    >
      {({ inFull, toggleExpand }) => (
        <div className={inFull ? "flex flex-col h-full" : undefined}>
          <ChartHeader
            title={`${def.label} over time`}
            picker={
              inFull ? (
                <MetricPicker
                  options={METRICS.map((m) => ({ value: m.value, label: m.label }))}
                  value={metric}
                  onChange={setMetric}
                />
              ) : undefined
            }
            controls={
              <>
                {dimension === "campaign" && (
                  <span className="text-xs text-ink-2">
                    by {breakoutNoun}
                    {dimensionPlatform && (
                      <>
                        {" · "}
                        <PlatformName platform={dimensionPlatform} />
                      </>
                    )}
                  </span>
                )}
                <GroupToggle on={group} onToggle={() => setGroup(!group)} />
                <SmoothToggle on={smooth} onToggle={() => setSmooth(!smooth)} />
                <ExpandButton inFull={inFull} onClick={toggleExpand} />
              </>
            }
          />

          {display.length === 0 ? (
            <EmptyState
              className={plotClass(inFull, "lg") + " flex flex-col items-center justify-center py-0"}
              title="No data in this range."
              kind="filtered"
              buttons={false}
            />
          ) : (
            <div className={plotClass(inFull, "lg") + " relative"}>
              <ChartFitToggle fit={fit} />
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart accessibilityLayer data={display} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d: string) => monthDay(d)}
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    tickMargin={6}
                  />
                  <YAxis
                    tickFormatter={(v: number) => axisFormat(metric, v)}
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    width={56}
                    domain={fit.clip ? [0, fit.cap] : undefined}
                    allowDataOverflow={fit.clip}
                  />
                  <Tooltip
                    cursor={CHART_CURSOR}
                    content={
                      <CustomTooltip
                        fmt={def.fmt}
                        showTotal={!group && def.additive && lineSpecs.length > 1}
                        seriesById={seriesById}
                      />
                    }
                  />
                  {areaFills(fillId, lineSpecs.map((l) => l.color))}
                  {lineSpecs.map((l, i) => (
                    <Area
                      fill={areaFill(fillId, i)}
                      key={l.id}
                      type="monotone"
                      dataKey={l.id}
                      stroke={l.color}
                      strokeWidth={group ? CHART_STROKE.emphasis : CHART_STROKE.primary}
                      dot={false}
                      activeDot={{ r: 4 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ))}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </ChartShell>
  );
}

interface TooltipPayloadEntry {
  dataKey: string;
  value: number | null;
  color: string;
}

function CustomTooltip({
  active,
  payload,
  label,
  fmt,
  showTotal,
  seriesById,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  fmt: (v: number | null) => string;
  showTotal: boolean;
  seriesById: Map<string, { key: string; label: string }>;
}) {
  if (!active || !payload || payload.length === 0 || !label) return null;
  const total = payload.reduce((sum, p) => sum + (p.value ?? 0), 0);
  return (
    <ChartTooltip>
      <div className="text-ink-2 mb-1.5">{monthDay(label)}</div>
      <div className="space-y-1">
        {payload.map((p) => (
          <div key={p.dataKey} className="flex items-center gap-2 min-w-[170px]">
            <SeriesSwatch
              seriesKey={seriesById.get(p.dataKey)?.key ?? p.dataKey}
              label={seriesById.get(p.dataKey)?.label ?? p.dataKey}
              color={p.color}
            />
            <span className="text-ink-2 truncate max-w-[110px]">
              {seriesById.get(p.dataKey)?.label ?? p.dataKey}
            </span>
            <span className="ml-auto text-ink tabular-nums">{fmt(p.value)}</span>
          </div>
        ))}
        {showTotal && (
          <div className="flex items-center gap-2 pt-1 mt-1 border-t border-line">
            <span className="text-ink-3">Total</span>
            <span className="ml-auto text-ink tabular-nums font-semibold">{fmt(total)}</span>
          </div>
        )}
      </div>
    </ChartTooltip>
  );
}
