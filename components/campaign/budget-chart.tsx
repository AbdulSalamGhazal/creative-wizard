"use client";

import { useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartHeader, ChartShell, ExpandButton, plotClass } from "@/components/charts/chart-shell";
import { CHART_CURSOR, CHART_STROKE, ChartTooltip } from "@/components/charts/chart-tooltip";
import { SeriesLegend } from "@/components/charts/series-legend";
import { monthDay, usd, usdCompact } from "@/lib/format";
import type { BudgetDay } from "@/lib/campaign-budget-model";

/**
 * A DAILY campaign's budget against what it spent (2026-12): the spend as
 * bars, the budget as a step line — a change shows as a step on the day it
 * was recorded, and the line is absent before the first recording.
 */
const SERIES = [
  { key: "spend", label: "Spend", color: "var(--brand)" },
  { key: "budget", label: "Budget", color: "var(--ink-2)" },
] as const;

export function BudgetChart({ days }: { days: readonly BudgetDay[] }) {
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set(SERIES.map((s) => s.key)));
  const toggle = (key: string) =>
    setShown((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const data = days.map((d) => ({ date: d.date, spend: d.spend, budget: d.budget }));
  const withBudget = days.filter((d) => d.budget !== null);
  const spent = withBudget.reduce((s, d) => s + d.spend, 0);
  const budgeted = withBudget.reduce((s, d) => s + (d.budget ?? 0), 0);
  const summary =
    days.length > 0
      ? `Daily spend against the daily budget, ${days[0]!.date} to ${days[days.length - 1]!.date}: ${usd(spent)} spent of ${usd(budgeted)} budgeted on the days with a budget.`
      : "No days in range.";

  return (
    <ChartShell
      ariaLabel="Budget and spend"
      summary={summary}
      legend={
        <SeriesLegend items={SERIES} shown={shown} onToggle={toggle} />
      }
    >
      {({ inFull, toggleExpand }) => (
        <>
          <ChartHeader
            title="Budget and spend"
            controls={<ExpandButton inFull={inFull} onClick={toggleExpand} />}
          />
          <div className={plotClass(inFull, "md")}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                accessibilityLayer
                data={data}
                margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
              >
                <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d: string) => monthDay(d)}
                  tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                  axisLine={false} tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tickFormatter={(v: number) => usdCompact(v)}
                  tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                  axisLine={false} tickLine={false}
                  width={52}
                />
                <Tooltip
                  cursor={CHART_CURSOR}
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const row = payload[0]?.payload as { spend: number; budget: number | null };
                    return (
                      <ChartTooltip>
                        <div className="text-ink font-medium mb-1">{monthDay(String(label))}</div>
                        <div className="flex justify-between gap-4">
                          <span className="text-ink-2">Spend</span>
                          <span className="tabular-nums text-ink">{usd(row.spend)}</span>
                        </div>
                        <div className="flex justify-between gap-4">
                          <span className="text-ink-2">Budget</span>
                          <span className="tabular-nums text-ink">{usd(row.budget)}</span>
                        </div>
                      </ChartTooltip>
                    );
                  }}
                />
                <Bar
                  hide={!shown.has("spend")}
                  dataKey="spend" fill="var(--brand)" fillOpacity={0.7} radius={[6, 6, 0, 0]} />
                <Line
                  hide={!shown.has("budget")}
                  type="stepAfter"
                  dataKey="budget"
                  stroke="var(--ink-2)"
                  strokeWidth={CHART_STROKE.secondary}
                  dot={withBudget.length <= 2 ? { r: 3, fill: "var(--ink-2)", strokeWidth: 0 } : false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </ChartShell>
  );
}
