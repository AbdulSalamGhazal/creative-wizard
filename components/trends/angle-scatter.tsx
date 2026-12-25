"use client";

import { useMemo, useState } from "react";
import { useRouter } from "@/lib/brand-nav";
import {
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { int, pct, roas, usd, usdCompact } from "@/lib/format";
import { MetricPicker } from "@/components/charts/metric-picker";
import type { AngleRollupRow } from "@/db/queries/trends";
import { CHART_CURSOR, ChartTooltip } from "@/components/charts/chart-tooltip";
import { useNavTransition } from "@/lib/nav-progress";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import { panelClass } from "@/components/ui/panel";

type YMetric = "cpa" | "roas" | "cvr";
const Y: Record<YMetric, { label: string; fmt: (v: number | null) => string; tick: (v: number) => string }> = {
  cpa: { label: "CPA", fmt: (v) => (v === null ? "—" : usd(v)), tick: (v) => usdCompact(v) },
  roas: { label: "ROAS", fmt: (v) => roas(v), tick: (v) => roas(v) },
  cvr: { label: "CvR", fmt: pct, tick: (v) => pct(v) },
};

/**
 * Each dot is an angle: X = spend, Y = the chosen efficiency metric, bubble =
 * number of creatives carrying the angle. Spot the efficient angles vs the
 * big-spend-but-mediocre ones at a glance. Click a dot to open the Library
 * filtered to that angle. Breakdown's Products view (2026-12) draws the same
 * chart with a dot per product: `noun="product"` and `links` (row label →
 * its Library address).
 */
export function AngleScatter({
  rows,
  noun = "angle",
  links,
}: {
  rows: AngleRollupRow[];
  noun?: "angle" | "product";
  links?: Record<string, string>;
}) {
  const hrefFor = (label: string) =>
    links?.[label] ?? `/library?angles=${encodeURIComponent(label)}`;
  const router = useRouter();
  // A point opens the Library/creative — through the nav transition so the
  // progress bar shows (W3-6).
  const [, startNav] = useNavTransition();
  const [metric, setMetric] = useState<YMetric>("roas");
  const y = Y[metric];

  const data = useMemo(
    () =>
      rows
        .filter((r) => r[metric] !== null && r.spend > 0)
        .map((r) => ({
          x: r.spend,
          y: r[metric] as number,
          z: Math.max(r.creatives, 1),
          angle: r.angle,
          creatives: r.creatives,
          cpa: r.cpa,
          roas: r.roas,
        })),
    [rows, metric],
  );

  return (
    <div className={cn(panelClass(), "flex flex-col")}>
      <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
        <div>
          <h3 className="text-base font-bold tracking-tight text-ink">Spend vs {y.label}</h3>
          <p className="mt-0.5 text-xs text-ink-2">
            Each dot is {noun === "angle" ? "an angle" : "a product"} · bubble = creatives · click to open the Library
          </p>
        </div>
        <MetricPicker
          ariaLabel="Y metric"
          options={(Object.keys(Y) as YMetric[]).map((k) => ({ value: k, label: Y[k].label }))}
          value={metric}
          onChange={setMetric}
        />
      </div>

      {data.length === 0 ? (
        <EmptyState
          className="h-72 flex flex-col items-center justify-center py-0"
          title="No angles to plot in this window."
          kind="filtered"
          buttons={false}
        />
      ) : (
        // Fills the card, which is as tall as the ranked list beside it.
        <div className="relative min-h-72 flex-1">
          <div className="absolute inset-0">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart accessibilityLayer margin={{ top: 12, right: 16, left: 4, bottom: 8 }}>
              <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" />
              <XAxis
                type="number"
                dataKey="x"
                name="Spend"
                tickFormatter={(v) => usdCompact(v)}
                tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                axisLine={false} tickLine={false}
              />
              <YAxis
                type="number"
                dataKey="y"
                name={y.label}
                tickFormatter={y.tick}
                tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                axisLine={false} tickLine={false}
                width={56}
              />
              <ZAxis type="number" dataKey="z" range={[50, 460]} />
              {metric === "roas" && (
                <ReferenceLine
                  y={1}
                  stroke="var(--ink-3)"
                  strokeDasharray="4 4"
                  label={{ value: "break-even", fill: "var(--ink-3)", fontSize: 10, position: "insideTopRight" }}
                />
              )}
              <Tooltip
                cursor={CHART_CURSOR}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const p = payload[0]?.payload as {
                    angle: string; x: number; creatives: number; cpa: number | null; roas: number | null;
                  };
                  return (
                    <ChartTooltip className="max-w-xs">
                      <div className="text-ink font-medium mb-1 truncate">{noun === "angle" ? "#" : ""}{p.angle}</div>
                      <Row label="Spend" value={usd(p.x)} />
                      <Row label="Creatives" value={int(p.creatives)} />
                      <Row label="CPA" value={p.cpa === null ? "—" : usd(p.cpa)} />
                      <Row label="ROAS" value={roas(p.roas)} />
                      <div className="mt-1 text-[10px] text-ink-2">Click to open Library</div>
                    </ChartTooltip>
                  );
                }}
              />
              <Scatter
                data={data}
                fill="var(--brand)"
                fillOpacity={0.65}
                className="cursor-pointer"
                onClick={(d: { angle?: string }) => {
                  if (d?.angle) startNav(() => router.push(hrefFor(d.angle!)));
                }}
              />
            </ScatterChart>
          </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 text-ink-2">
      <span>{label}</span>
      <span className="tabular-nums text-ink">{value}</span>
    </div>
  );
}
