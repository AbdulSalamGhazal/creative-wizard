"use client";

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
import { type ReactNode, useMemo, useState } from "react";
import { usd, roas, pct, int, usdCompact, intCompact, monthDay } from "@/lib/format";
import { seriesColor } from "@/lib/palette";
import { useChartFit, ChartFitToggle } from "@/components/charts/chart-fit";
import { SeriesLegend } from "@/components/charts/series-legend";
import {
  ChartHeader,
  ChartShell,
  ExpandButton,
  SmoothToggle, plotClass } from "@/components/charts/chart-shell";
import { smoothColumns } from "@/lib/chart-smooth";
import { COMPARE_METRIC_LABEL } from "@/lib/compare-params";
// Not fillDailyGaps: sides may align by day-INDEX since each one's first data
// day, so `compareChartRows` fills the empty days on either axis itself.
import { addDaysIso, compareChartRows, firstDates } from "@/lib/compare-rows";
import type { CompareMetric, CompareSeriesPoint } from "@/db/queries/performance";
import { CHART_CURSOR, ChartTooltip, CHART_STROKE } from "@/components/charts/chart-tooltip";
import { EmptyState } from "@/components/ui/empty-state";

interface SideOption {
  id: string;
  name: string;
}

interface Props {
  rows: CompareSeriesPoint[];
  /** One entry per side; `id` matches the rows' creativeId angle. */
  creatives: SideOption[];
  metric: CompareMetric;
  /**
   * Day-aligned mode for sides with different time windows: each side is
   * re-anchored to its own first data day ("D1", "D2", …) so a May week can
   * overlay a June week. The tooltip shows each side's real calendar date.
   */
  align?: boolean;
  /** Block header (metric switch / remove) rendered in the chart's top row. */
  header?: ReactNode;
}

// The five compare sides read from the shared, theme-aware series palette
// (lib/palette) — the old literals mixed the --pos green (read as "positive")
// with two near-identical greens. Index-keyed so a side keeps its color.
const COLORS = [0, 1, 2, 3, 4].map(seriesColor);

function fmt(metric: CompareMetric, v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  switch (metric) {
    case "spend":
    case "cpm":
    case "cpc":
    case "cpa":
      return usd(v);
    case "ctr":
    case "cvr":
    case "hookRate":
      return pct(v);
    case "roas":
      return roas(v);
    case "impressions":
    case "clicks":
    case "conversions":
      return int(v);
  }
}

export function CompareChart({
  rows,
  creatives,
  metric,
  align = false,
  header,
}: Props) {
  const [smooth, setSmooth] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());

  // Stable color per side id — so a side keeps its color even when others are
  // hidden, and the legend chip matches its line.
  const colorById = useMemo(
    () =>
      new Map(creatives.map((c, i) => [c.id, COLORS[i % COLORS.length]!])),
    [creatives],
  );

  const shown = useMemo(
    () => new Set(creatives.filter((c) => !hidden.has(c.id)).map((c) => c.id)),
    [creatives, hidden],
  );
  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const shownSides = useMemo(
    () => creatives.filter((c) => shown.has(c.id)),
    [creatives, shown],
  );

  // In aligned mode each side is anchored to ITS OWN first data day; we keep
  // the anchor around so the tooltip can recover real calendar dates.
  const firstDateBySide = useMemo(() => firstDates(rows), [rows]);

  const xKey = align ? "day" : "date";

  const data = useMemo(() => {
    const ids = shownSides.map((c) => c.id);
    const out = compareChartRows(rows, ids, align);
    return smooth ? smoothColumns(out, ids) : out;
  }, [rows, shownSides, align, smooth]);

  const yValues = useMemo(() => {
    const out: number[] = [];
    for (const row of data)
      for (const c of shownSides) {
        const v = row[c.id];
        if (typeof v === "number") out.push(v);
      }
    return out;
  }, [data, shownSides]);
  const fillId = useFillId();
  const fit = useChartFit(yValues);

  return (
    <ChartShell
      ariaLabel={`Compare ${metric} — expanded`} summary={`${metric} per day, one line per compared item`}
      legend={
        creatives.length > 1 ? (
          <SeriesLegend
            items={creatives.map((c) => ({
              key: c.id,
              label: c.name,
              color: colorById.get(c.id) ?? seriesColor(0),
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
            title={COMPARE_METRIC_LABEL[metric]}
            picker={header}
            controls={
              <>
                <SmoothToggle on={smooth} onToggle={() => setSmooth((v) => !v)} />
                <ExpandButton inFull={inFull} onClick={toggleExpand} />
              </>
            }
          />

          {data.length === 0 ? (
            <EmptyState
              className={plotClass(inFull, "lg") + " flex flex-col items-center justify-center py-0"}
              title="No data in this range."
              kind="range"
            />
          ) : (
            <div className={plotClass(inFull, "lg") + " relative"}>
              <ChartFitToggle fit={fit} />
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart accessibilityLayer
                  data={data}
                  margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    stroke="var(--line)"
                    strokeDasharray="3 5"
                    vertical={false}
                  />
                  <XAxis
                    dataKey={xKey}
                    tickFormatter={(d: string | number) =>
                      align ? `D${d}` : monthDay(String(d))
                    }
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    tickMargin={6}
                  />
                  <YAxis
                    tickFormatter={(v: number) =>
                      metric === "spend" ||
                      metric === "cpm" ||
                      metric === "cpc" ||
                      metric === "cpa"
                        ? usdCompact(v)
                        : metric === "ctr" ||
                            metric === "cvr" ||
                            metric === "hookRate"
                          ? pct(v)
                          : intCompact(v)
                    }
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    width={56}
                    domain={fit.clip ? [0, fit.cap] : undefined}
                    allowDataOverflow={fit.clip}
                  />
                  <Tooltip
                    cursor={CHART_CURSOR}
                    content={({ active, payload, label }) => {
                      if (
                        !active ||
                        !payload ||
                        label === undefined ||
                        label === null
                      )
                        return null;
                      return (
                        <ChartTooltip>
                          <div className="text-ink-2 mb-1.5">
                            {align
                              ? `Day ${label}`
                              : monthDay(label as string)}
                          </div>
                          <div className="space-y-1">
                            {payload.map((p) => {
                              const c = creatives.find((c) => c.id === p.dataKey);
                              // Aligned mode: recover this side's real calendar
                              // date for the hovered day index.
                              const anchor = align
                                ? firstDateBySide.get(String(p.dataKey))
                                : undefined;
                              const sideDate = anchor
                                ? monthDay(addDaysIso(anchor, Number(label) - 1))
                                : null;
                              return (
                                <div
                                  key={String(p.dataKey)}
                                  className="flex items-center gap-2 min-w-[200px]"
                                >
                                  <span
                                    className="w-2 h-2 rounded-sm shrink-0"
                                    style={{ background: p.color }}
                                  />
                                  <span className="text-ink-2 truncate max-w-[130px]">
                                    {c?.name ?? p.dataKey}
                                    {sideDate && (
                                      <span className="text-ink-3">
                                        {" "}
                                        · {sideDate}
                                      </span>
                                    )}
                                  </span>
                                  <span className="ml-auto text-ink tabular-nums">
                                    {fmt(metric, p.value as number | null)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </ChartTooltip>
                      );
                    }}
                  />
                  {areaFills(fillId, shownSides.map((c) => colorById.get(c.id) ?? seriesColor(0)))}
                  {shownSides.map((c, i) => (
                    <Area
                      fill={areaFill(fillId, i, shownSides.length)}
                      key={c.id}
                      type="monotone"
                      dataKey={c.id}
                      stroke={colorById.get(c.id) ?? seriesColor(0)}
                      strokeWidth={CHART_STROKE.primary}
                      dot={{
                        r: 2.5,
                        fill: colorById.get(c.id) ?? seriesColor(0),
                        strokeWidth: 0,
                      }}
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

export { COLORS as COMPARE_COLORS };
