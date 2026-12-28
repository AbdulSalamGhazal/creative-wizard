"use client";

import {
  Area,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { VideoFunnel } from "@/db/queries/trends";
import { CHART_CURSOR, ChartTooltip, CHART_STROKE } from "@/components/charts/chart-tooltip";
import { ChartHeader, ChartShell, ExpandButton } from "@/components/charts/chart-shell";
import { ExplainSign } from "@/components/explain/explain";
// EXEMPT from fillDailyGaps: the x-axis here is funnel STAGE (2s → 100%), not
// time — there are no calendar days to fill.

const STAGES = ["2s", "25%", "50%", "75%", "100%"] as const;

/**
 * One video's viewer curve (17.7, 2026-12 — it lived on the Video page, which
 * went): the share of 2-second viewers still watching at each quarter, in the
 * dates shown. One curve, measured from the 2-second view — the page's
 * portfolio/top-8 switch and its "% of impressions" mode were removed with it.
 */
export function CreativeVideoCurve({ funnel }: { funnel: VideoFunnel }) {
  const b = funnel.v2s || 1;
  const vals = [100, (funnel.v25 / b) * 100, (funnel.v50 / b) * 100, (funnel.v75 / b) * 100, (funnel.v100 / b) * 100];
  const data = STAGES.map((stage, i) => ({ stage, retained: vals[i] }));

  return (
    <ChartShell
      ariaLabel="Viewer curve — expanded"
      summary="Viewer curve: share of 2-second viewers still watching at 25%, 50%, 75% and 100% of the video"
    >
      {({ inFull, toggleExpand }) => (
        <>
          <ChartHeader
            title="Viewer curve"
            picker={<ExplainSign k="ads.viewerCurve" />}
            controls={<ExpandButton inFull={inFull} onClick={toggleExpand} />}
          />
          <div className={inFull ? "flex-1 min-h-0" : "h-56 @3xl/main:h-[16.5rem]"}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart accessibilityLayer data={data} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                <XAxis dataKey="stage" tick={{ fill: "var(--ink-3)", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tickFormatter={(v) => `${v}%`}
                  domain={[0, 100]}
                  tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                  axisLine={false} tickLine={false}
                  width={40}
                />
                <Tooltip
                  cursor={CHART_CURSOR}
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const v = payload[0]!.value as number;
                    return (
                      <ChartTooltip>
                        <div className="text-ink font-medium mb-1">{label}</div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-ink-2">Still watching</span>
                          <span className="tabular-nums text-ink">{v.toFixed(0)}%</span>
                        </div>
                      </ChartTooltip>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="retained"
                  stroke="var(--brand)"
                  fill="var(--brand)"
                  fillOpacity={0.14}
                  strokeWidth={CHART_STROKE.primary}
                  dot={{ r: 3, fill: "var(--brand)" }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </ChartShell>
  );
}
