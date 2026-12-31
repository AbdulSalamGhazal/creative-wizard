"use client";

import { SeriesSwatch } from "@/components/platform/platform-logo";
import { useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TooltipProps } from "recharts";
import { areaFill, areaFills, useFillId } from "@/components/charts/area-fill";
import { ChartHeader, ChartShell, ExpandButton, plotClass } from "@/components/charts/chart-shell";
import { CHART_CURSOR, CHART_STROKE, ChartTooltip } from "@/components/charts/chart-tooltip";
import { SeriesLegend } from "@/components/charts/series-legend";
import { EmptyState } from "@/components/ui/empty-state";

export interface TrendSeries {
  key: string;
  label: string;
  color: string;
  /** Read against the right-hand axis (a second unit beside the first). */
  right?: boolean;
}

/** A second axis for series marked `right`, in its own unit. */
export interface TrendRightAxis {
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
}

export interface TrendPoint {
  key: string;
  label: string;
  /** NULL breaks the line: nothing to read there, never a zero. */
  values: Record<string, number | null>;
  /** The counts behind a point, for the tooltip — "49 of 78". */
  notes?: Record<string, string>;
}

/**
 * The Attribution page's one line chart, and Home's: a few named series over the chosen
 * day / week / month buckets. Points carry dots because a line of three weeks
 * is mostly its points; `flagged` buckets are drawn in the warn tone.
 */
export function TrendLines({
  title,
  summary,
  series,
  points,
  format,
  axisFormat = format,
  flagged,
  emptyText,
  rightAxis,
}: {
  title: string;
  summary: string;
  series: readonly TrendSeries[];
  points: readonly TrendPoint[];
  format: (v: number) => string;
  /** The axis' own, shorter wording of a value. */
  axisFormat?: (v: number) => string;
  /** Bucket keys to mark (the flagged weeks). */
  flagged?: ReadonlySet<string>;
  /** Shown when no bucket has a value. */
  emptyText: string;
  rightAxis?: TrendRightAxis;
}) {
  const fillId = useFillId();
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const shown = useMemo(
    () => new Set(series.filter((s) => !hidden.has(s.key)).map((s) => s.key)),
    [series, hidden],
  );
  const visible = series.filter((s) => shown.has(s.key));
  const hasData = points.some((p) => series.some((s) => p.values[s.key] !== null));

  return (
    <ChartShell
      ariaLabel={title}
      summary={summary}
      legend={
        series.length > 1 && hasData ? (
          <SeriesLegend
            items={series}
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
          <ChartHeader
            title={title}
            controls={<ExpandButton inFull={inFull} onClick={toggleExpand} />}
          />
          <div className={plotClass(inFull, "md")}>
            {!hasData ? (
              <EmptyState
                className="flex h-full flex-col items-center justify-center"
                title={emptyText}
              />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  accessibilityLayer
                  data={points as TrendPoint[]}
                  margin={{ top: 8, right: rightAxis ? 0 : 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    tickMargin={6}
                    interval="preserveStartEnd"
                    minTickGap={16}
                  />
                  <YAxis
                    tickFormatter={axisFormat}
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    width={44}
                    domain={[0, "auto"]}
                    yAxisId="left"
                  />
                  {rightAxis && (
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tickFormatter={rightAxis.axisFormat ?? rightAxis.format}
                      tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                      axisLine={false} tickLine={false}
                      width={44}
                      domain={[0, "auto"]}
                    />
                  )}
                  <Tooltip
                    cursor={CHART_CURSOR}
                    content={(p: TooltipProps<number, string>) => {
                      if (!p.active || !p.payload?.length) return null;
                      const point = p.payload[0]!.payload as TrendPoint;
                      return (
                        <ChartTooltip>
                          <div className="mb-1 font-medium text-ink">{point.label}</div>
                          {visible.map((s) => {
                            const v = point.values[s.key] ?? null;
                            return (
                              <div key={s.key} className="flex items-center gap-2">
                                <SeriesSwatch seriesKey={s.key} label={s.label} color={s.color} />
                                <span className="text-ink-2">{s.label}</span>
                                <span className="ml-auto tabular-nums text-ink">
                                  {v === null ? "—" : s.right && rightAxis ? rightAxis.format(v) : format(v)}
                                </span>
                                {point.notes?.[s.key] && (
                                  <span className="tabular-nums text-ink-2">{point.notes[s.key]}</span>
                                )}
                              </div>
                            );
                          })}
                        </ChartTooltip>
                      );
                    }}
                  />
                  {areaFills(fillId, visible.map((s) => s.color))}
                  {visible.map((s, i) => (
                    <Area
                      fill={areaFill(fillId, i)}
                      connectNulls={false}
                      key={s.key}
                      yAxisId={s.right && rightAxis ? "right" : "left"}
                      type="monotone"
                      dataKey={(d: TrendPoint) => d.values[s.key] ?? null}
                      name={s.label}
                      stroke={s.color}
                      strokeWidth={CHART_STROKE.primary}
                      isAnimationActive={false}
                      dot={(d: { cx?: number; cy?: number; index?: number }) => {
                        const at = points[d.index ?? -1];
                        if (d.cx === undefined || d.cy === undefined || !at || at.values[s.key] === null)
                          return <g key={`${s.key}-${d.index}`} />;
                        const flag = flagged?.has(at.key) ?? false;
                        // Many days: the line reads alone; a flag always shows.
                        if (!flag && points.length > 20) return <g key={`${s.key}-${d.index}`} />;
                        return (
                          <circle
                            key={`${s.key}-${d.index}`}
                            cx={d.cx}
                            cy={d.cy}
                            r={flag ? 5 : 3}
                            fill={flag ? "var(--warn)" : s.color}
                            stroke="var(--surface)"
                            strokeWidth={1.5}
                          />
                        );
                      }}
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
