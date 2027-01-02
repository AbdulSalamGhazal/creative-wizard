"use client";

import { useMemo, useState } from "react";
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TooltipProps } from "recharts";
import { areaFill, areaFills, useFillId } from "@/components/charts/area-fill";
import { ChartHeader, ChartShell, ExpandButton, plotClass } from "@/components/charts/chart-shell";
import { CHART_CURSOR, CHART_STROKE, ChartTooltip } from "@/components/charts/chart-tooltip";
import { SeriesLegend } from "@/components/charts/series-legend";
import { SeriesSwatch } from "@/components/platform/platform-logo";
import { EmptyState } from "@/components/ui/empty-state";

/**
 * A report's chart: the house chart shell, legend and tooltip around series
 * that each say how they are drawn — a filled line, a bare line, bars (side
 * by side or stacked), a dashed or dotted reference. It is given values and
 * draws them; it works nothing out.
 */

export interface ReportChartSeries {
  key: string;
  label: string;
  color: string;
  draw: "area" | "line" | "bar";
  /** Read against the right-hand axis. */
  right?: boolean;
  /** Bars that sit on top of each other. */
  stacked?: boolean;
  /** A reference, not the number itself: the comparison period (dash), the plan (dot). */
  stroke?: "dash" | "dot";
  /** The comparison period's bars. */
  faded?: boolean;
}

export interface ReportChartPoint {
  key: string;
  /** Under the axis. */
  label: string;
  /** In the tooltip: the day, or the week's or month's dates. */
  title: string;
  values: Record<string, number | null>;
}

interface Axis {
  format: (v: number) => string;
  axisFormat: (v: number) => string;
}

const DASH = { dash: "6 4", dot: "2 4" } as const;

export function ReportChart({
  title,
  summary,
  series,
  points,
  left,
  right,
  emptyText,
}: {
  title: string;
  summary: string;
  series: readonly ReportChartSeries[];
  points: readonly ReportChartPoint[];
  left: Axis;
  right?: Axis;
  emptyText: string;
}) {
  const fillId = useFillId();
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const shown = useMemo(() => new Set(series.filter((s) => !hidden.has(s.key)).map((s) => s.key)), [series, hidden]);
  const visible = series.filter((s) => shown.has(s.key));
  const hasData = points.some((p) => series.some((s) => p.values[s.key] != null));
  const hasBars = visible.some((s) => s.draw === "bar");
  const areas = visible.filter((s) => s.draw === "area");
  const axisOf = (s: ReportChartSeries) => (s.right && right ? "right" : "left");
  const value = (s: ReportChartSeries) => (d: ReportChartPoint) => d.values[s.key] ?? null;

  return (
    <ChartShell
      ariaLabel={title}
      summary={summary}
      legend={
        series.length > 1 && hasData ? (
          <SeriesLegend
            // A faded series keeps its fade in the legend, or two chips of one colour name two periods.
            items={series.map((s) => (s.faded ? { ...s, color: `color-mix(in oklab, ${s.color} 32%, transparent)` } : s))}
            shown={shown}
            onToggle={(key) =>
              setHidden((prev) => {
                const next = new Set(prev);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
              })
            }
            onShowAll={() => setHidden(new Set())}
          />
        ) : undefined
      }
    >
      {({ inFull, toggleExpand }) => (
        <div className={inFull ? "flex h-full flex-col" : undefined}>
          <ChartHeader title={title} controls={<ExpandButton inFull={inFull} onClick={toggleExpand} />} />
          <div className={plotClass(inFull, "md")}>
            {!hasData ? (
              <EmptyState className="flex h-full flex-col items-center justify-center" title={emptyText} />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  accessibilityLayer
                  data={points as ReportChartPoint[]}
                  margin={{ top: 8, right: right ? 0 : 12, left: 0, bottom: 0 }}
                  barCategoryGap="22%"
                  barGap={2}
                >
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                  <XAxis
                    dataKey="label"
                    // Bars need a band each; lines alone run edge to edge.
                    scale={hasBars ? "band" : "auto"}
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={6}
                    interval="preserveStartEnd"
                    minTickGap={16}
                  />
                  <YAxis
                    yAxisId="left"
                    tickFormatter={left.axisFormat}
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                    domain={[0, "auto"]}
                  />
                  {right && (
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tickFormatter={right.axisFormat}
                      tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={44}
                      domain={[0, "auto"]}
                    />
                  )}
                  <Tooltip
                    cursor={hasBars ? { fill: "var(--surface-2)" } : CHART_CURSOR}
                    content={(p: TooltipProps<number, string>) => {
                      if (!p.active || !p.payload?.length) return null;
                      const point = p.payload[0]!.payload as ReportChartPoint;
                      return (
                        <ChartTooltip>
                          <div className="mb-1 font-medium tabular-nums text-ink">{point.title}</div>
                          {visible.map((s) => {
                            const v = point.values[s.key] ?? null;
                            return (
                              <div key={s.key} className="flex items-center gap-2">
                                <SeriesSwatch seriesKey={s.key} label={s.label} color={s.color} />
                                <span className="text-ink-2">{s.label}</span>
                                <span className="ml-auto tabular-nums text-ink">
                                  {v === null ? "—" : s.right && right ? right.format(v) : left.format(v)}
                                </span>
                              </div>
                            );
                          })}
                        </ChartTooltip>
                      );
                    }}
                  />
                  {areaFills(
                    fillId,
                    areas.map((s) => s.color),
                  )}
                  {/* Bars first, so a line is never drawn behind them. */}
                  {visible
                    .filter((s) => s.draw === "bar")
                    .map((s) => (
                      <Bar
                        key={s.key}
                        yAxisId={axisOf(s)}
                        dataKey={value(s)}
                        name={s.label}
                        fill={s.color}
                        fillOpacity={s.faded ? 0.32 : 1}
                        stackId={s.stacked ? "stack" : undefined}
                        radius={s.stacked ? 0 : [2, 2, 0, 0]}
                        maxBarSize={36}
                        isAnimationActive={false}
                      />
                    ))}
                  {areas.map((s, i) => (
                    <Area
                      key={s.key}
                      yAxisId={axisOf(s)}
                      type="monotone"
                      dataKey={value(s)}
                      name={s.label}
                      stroke={s.color}
                      strokeWidth={CHART_STROKE.primary}
                      fill={areaFill(fillId, i)}
                      connectNulls={false}
                      dot={points.length > 20 ? false : { r: 3, fill: s.color, stroke: "var(--surface)", strokeWidth: 1.5 }}
                      isAnimationActive={false}
                    />
                  ))}
                  {visible
                    .filter((s) => s.draw === "line")
                    .map((s) => (
                      <Line
                        key={s.key}
                        yAxisId={axisOf(s)}
                        type="monotone"
                        dataKey={value(s)}
                        name={s.label}
                        stroke={s.color}
                        strokeWidth={s.stroke ? CHART_STROKE.secondary : CHART_STROKE.primary}
                        strokeDasharray={s.stroke ? DASH[s.stroke] : undefined}
                        connectNulls={false}
                        dot={
                          s.stroke || points.length > 20
                            ? false
                            : { r: 3, fill: s.color, stroke: "var(--surface)", strokeWidth: 1.5 }
                        }
                        isAnimationActive={false}
                      />
                    ))}
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      )}
    </ChartShell>
  );
}
