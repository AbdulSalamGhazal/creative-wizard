"use client";

import { SeriesSwatch } from "@/components/platform/platform-logo";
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
import { useMemo, useState } from "react";
import { ALL_PLATFORMS, PLATFORM_COLOR, PLATFORM_LABEL } from "@/lib/palette";
import { int, intCompact, monthDay, pct, roas, usd, usdCompact } from "@/lib/format";
import { MetricPicker } from "@/components/charts/metric-picker";
import { SeriesLegend } from "@/components/charts/series-legend";
import {
  ChartHeader,
  ChartShell,
  ExpandButton,
  SmoothToggle,
  GroupToggle, plotClass } from "@/components/charts/chart-shell";
import { smoothColumns } from "@/lib/chart-smooth";
import { fillDailyGaps, fillGroupSeries } from "@/lib/time-series";
import { useChartFit, ChartFitToggle } from "@/components/charts/chart-fit";
import type { DailyMetricRow } from "@/db/queries/performance";
import { CHART_CURSOR, ChartTooltip, CHART_STROKE } from "@/components/charts/chart-tooltip";
import { EmptyState } from "@/components/ui/empty-state";

interface Props {
  rows: DailyMetricRow[];
  /** Heading shown inline with the metric pills. */
  title?: string;
  /**
   * Grouped-total edge bounds (account data horizon + creative first-ever,
   * clamped to the window). Draw the "All platforms" line's leading/trailing
   * pause zeros. Per-platform lines get their own edge fill upstream (in the
   * query), so these only apply to the grouped line.
   */
  fillFrom?: string;
  fillTo?: string;
  /** What the page is about, for the empty state ("this landing page"). */
  subject?: string;
  /** Drawn inside a card already (the creative page's Results). */
  bare?: boolean;
}

type MetricKey =
  | "spend"
  | "conversions"
  | "conversionValue"
  | "cpa"
  | "roas"
  | "cpm"
  | "ctr"
  | "voc"
  | "cvr";

interface MetricDef {
  key: MetricKey;
  label: string;
  get: (r: DailyMetricRow) => number | null;
  /** Tooltip / point value formatter. */
  fmt: (v: number | null) => string;
  /** Y-axis tick formatter. */
  axis: (v: number) => string;
  /** Additive metrics sum when grouped; ratio metrics need a `weight`. */
  additive: boolean;
  /** Denominator for a ratio → correct weighted Group recombination. */
  weight?: (r: DailyMetricRow) => number | null;
}

const METRICS: MetricDef[] = [
  { key: "spend", label: "Spend", get: (r) => r.spend, fmt: usd, axis: (v) => usdCompact(v), additive: true },
  { key: "conversions", label: "Conversions", get: (r) => r.conversions, fmt: int, axis: (v) => intCompact(v), additive: true },
  { key: "conversionValue", label: "Revenue", get: (r) => r.conversionValue, fmt: usd, axis: (v) => usdCompact(v), additive: true },
  { key: "cpa", label: "CPA", get: (r) => r.cpa, fmt: usd, axis: (v) => usdCompact(v), additive: false, weight: (r) => r.conversions },
  { key: "roas", label: "ROAS", get: (r) => r.roas, fmt: (v) => roas(v), axis: (v) => roas(v), additive: false, weight: (r) => r.spend },
  { key: "cpm", label: "CPM", get: (r) => r.cpm, fmt: usd, axis: (v) => usdCompact(v), additive: false, weight: (r) => r.impressions },
  { key: "ctr", label: "CTR", get: (r) => r.ctr, fmt: pct, axis: (v) => pct(v), additive: false, weight: (r) => r.impressions },
  { key: "voc", label: "VOC", get: (r) => r.voc, fmt: pct, axis: (v) => pct(v), additive: false, weight: (r) => r.clicks },
  { key: "cvr", label: "CvR", get: (r) => r.cvr, fmt: pct, axis: (v) => pct(v), additive: false, weight: (r) => r.landingPageViews },
];

/** Combine the rows of one date into a single value for the chosen metric. */
function aggregate(def: MetricDef, rs: DailyMetricRow[]): number | null {
  if (def.additive) {
    let sum = 0;
    let any = false;
    for (const r of rs) {
      const v = def.get(r);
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
    const v = def.get(r);
    const w = def.weight ? def.weight(r) : null;
    if (typeof v === "number" && typeof w === "number") {
      num += v * w;
      den += w;
    }
  }
  return den > 0 ? num / den : null;
}

interface PivotRow {
  date: string;
  [series: string]: number | string | null;
}

export function CreativePerfLineChart({
  rows,
  title = "Performance over time",
  fillFrom,
  fillTo,
  subject = "creative",
  bare = false,
}: Props) {
  const [metricKey, setMetricKey] = useState<MetricKey>("spend");
  const [smooth, setSmooth] = useState(false);
  const [group, setGroup] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const metric = METRICS.find((m) => m.key === metricKey) ?? METRICS[0]!;

  const presentPlatforms = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) set.add(r.platform);
    return ALL_PLATFORMS.filter((p) => set.has(p));
  }, [rows]);

  const shown = useMemo(
    () => new Set(presentPlatforms.filter((p) => !hidden.has(p))),
    [presentPlatforms, hidden],
  );
  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // The lines drawn: one combined line when grouped, else the shown platforms.
  const lineSpecs = useMemo<Array<{ id: string; color: string; label: string }>>(() => {
    if (group) {
      return [{ id: "all", color: "var(--brand)", label: "All platforms" }];
    }
    return presentPlatforms
      .filter((p) => !hidden.has(p))
      .map((p) => ({ id: p, color: PLATFORM_COLOR[p], label: PLATFORM_LABEL[p] }));
  }, [group, presentPlatforms, hidden]);

  const labelById = useMemo(
    () => new Map(lineSpecs.map((l) => [l.id, l.label])),
    [lineSpecs],
  );

  const data = useMemo<PivotRow[]>(() => {
    if (rows.length === 0) return [];
    if (group) {
      // One rotation-safe line over the union of the shown platforms' days,
      // trailing to the account data horizon (a paused creative dips to 0) and
      // leading from its first-ever day. See fillGroupSeries.
      const shownRows = rows.filter((r) => shown.has(r.platform));
      const filled = fillGroupSeries(
        shownRows as unknown as Array<Record<string, unknown>>,
        {
          dateKey: "date",
          aggregate: (pts) =>
            aggregate(metric, pts as unknown as DailyMetricRow[]),
          additive: metric.additive,
          fillFrom,
          fillTo,
        },
      ) as PivotRow[];
      return smooth ? smoothColumns(filled, ["all"]) : filled;
    }
    // Ungrouped: one column per platform. The per-platform rows already carry
    // their own interior + edge fill (from the query), so pivot them straight;
    // fillDailyGaps here only completes dates absent from EVERY platform (the
    // creative paused everywhere at once) — those stay null so the lines break.
    const byDate = new Map<string, PivotRow>();
    for (const r of rows) {
      let e = byDate.get(r.date);
      if (!e) {
        e = { date: r.date };
        for (const p of presentPlatforms) e[p] = null;
        byDate.set(r.date, e);
      }
      e[r.platform] = metric.get(r);
    }
    const out = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    const filled = fillDailyGaps(out as Array<Record<string, unknown>>, {
      dateKey: "date",
      additiveKeys: [],
      ratioKeys: [...presentPlatforms],
    }) as PivotRow[];
    return smooth ? smoothColumns(filled, lineSpecs.map((l) => l.id)) : filled;
  }, [rows, metric, group, smooth, shown, presentPlatforms, lineSpecs, fillFrom, fillTo]);

  const yValues = useMemo(() => {
    const out: number[] = [];
    for (const row of data)
      for (const l of lineSpecs) {
        const v = row[l.id];
        if (typeof v === "number") out.push(v);
      }
    return out;
  }, [data, lineSpecs]);
  const fillId = useFillId();
  const fit = useChartFit(yValues);

  return (
    <ChartShell
      bare={bare}
      ariaLabel={`${title} — expanded`} summary={`${title} per day, one line per platform`}
      legend={
        presentPlatforms.length > 1 ? (
          <SeriesLegend
            items={presentPlatforms.map((p) => ({
              key: p,
              label: PLATFORM_LABEL[p],
              color: PLATFORM_COLOR[p],
            }))}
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
            title={title}
            picker={
              <MetricPicker
                options={METRICS.map((m) => ({ value: m.key, label: m.label }))}
                value={metricKey}
                onChange={setMetricKey}
              />
            }
            controls={
              <>
                <GroupToggle on={group} onToggle={() => setGroup((v) => !v)} />
                <SmoothToggle on={smooth} onToggle={() => setSmooth((v) => !v)} />
                <ExpandButton inFull={inFull} onClick={toggleExpand} />
              </>
            }
          />

          {data.length === 0 ? (
            <EmptyState
              className={plotClass(inFull, "lg") + " flex flex-col items-center justify-center py-0"}
              title={`No performance records for this ${subject}.`}
            />
          ) : (
            <div className={plotClass(inFull, "lg") + " relative"}>
              <ChartFitToggle fit={fit} />
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart accessibilityLayer data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d: string) => monthDay(d)}
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    tickMargin={6}
                  />
                  <YAxis
                    tickFormatter={(v: number) => metric.axis(v)}
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    width={56}
                    domain={fit.clip ? [0, fit.cap] : undefined}
                    allowDataOverflow={fit.clip}
                  />
                  <Tooltip
                    cursor={CHART_CURSOR}
                    content={
                      <LineTooltip
                        fmt={metric.fmt}
                        metricLabel={metric.label}
                        labelByKey={labelById}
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

function LineTooltip({
  active,
  payload,
  label,
  fmt,
  metricLabel,
  labelByKey,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  /** The date — recharts passes the X value as `label`. */
  label?: string;
  fmt: (v: number | null) => string;
  metricLabel: string;
  labelByKey: Map<string, string>;
}) {
  if (!active || !payload || payload.length === 0 || !label) return null;
  return (
    <ChartTooltip>
      <div className="text-ink-2 mb-1.5">
        {monthDay(label)} · {metricLabel}
      </div>
      <div className="space-y-1">
        {payload.map((p) => (
          <div key={p.dataKey} className="flex items-center gap-2 min-w-[160px]">
            <SeriesSwatch
              seriesKey={p.dataKey}
              label={labelByKey.get(p.dataKey) ?? p.dataKey}
              color={p.color}
            />
            <span className="text-ink-2">{labelByKey.get(p.dataKey) ?? p.dataKey}</span>
            <span className="ml-auto text-ink tabular-nums">{fmt(p.value)}</span>
          </div>
        ))}
      </div>
    </ChartTooltip>
  );
}
