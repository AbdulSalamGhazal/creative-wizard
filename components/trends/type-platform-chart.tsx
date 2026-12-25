"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ALL_PLATFORMS, PLATFORM_LABEL, TYPE_COLOR, TYPE_LABEL, TYPE_ORDER } from "@/lib/palette";
import { int, intCompact, pct, roas, usd, usdCompact } from "@/lib/format";
import { MetricPicker } from "@/components/charts/metric-picker";
import type { TypeRollupRow } from "@/db/queries/trends";
import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { EmptyState } from "@/components/ui/empty-state";
import { panelClass } from "@/components/ui/panel";

type Metric = "spend" | "impressions" | "roas" | "ctr" | "cvr" | "cpc" | "cpa";
type CreativeType = TypeRollupRow["type"];
const TYPES: CreativeType[] = TYPE_ORDER;


const METRICS: Record<
  Metric,
  { label: string; cell: (v: number | null) => string; axis: (v: number) => string }
> = {
  spend: { label: "Spend", cell: usd, axis: (v) => usdCompact(v) },
  impressions: { label: "Impressions", cell: int, axis: (v) => intCompact(v) },
  roas: {
    label: "ROAS",
    cell: (v) => roas(v),
    axis: (v) => roas(v),
  },
  ctr: { label: "CTR", cell: pct, axis: (v) => pct(v) },
  cvr: { label: "CvR", cell: pct, axis: (v) => pct(v) },
  cpc: { label: "CPC", cell: usd, axis: (v) => usdCompact(v) },
  cpa: { label: "CPA", cell: usd, axis: (v) => usdCompact(v) },
};
const METRIC_ORDER: Metric[] = ["spend", "impressions", "roas", "ctr", "cvr", "cpc", "cpa"];

type ChartRow = { platform: string } & Partial<Record<CreativeType, number | null>>;

/**
 * Performance by platform (x-axis), with one bar per creative type. The metric
 * switcher re-bases the bars. Platform is the parent grouping, type the child.
 */
export function TypePlatformChart({ rows }: { rows: TypeRollupRow[] }) {
  const [metric, setMetric] = useState<Metric>("spend");

  const data = useMemo<ChartRow[]>(() => {
    const byPlatform = new Map<string, ChartRow>();
    for (const r of rows) {
      const p = r.platform ?? "all";
      const entry = byPlatform.get(p) ?? { platform: p };
      entry[r.type] = r[metric];
      byPlatform.set(p, entry);
    }
    // Stable platform order.
    return ALL_PLATFORMS.filter((p) => byPlatform.has(p)).map(
      (p) => byPlatform.get(p)!,
    );
  }, [rows, metric]);

  if (data.length === 0) {
    return (
      <EmptyState
        className="h-72 flex flex-col items-center justify-center py-0"
        title="No performance in this window."
        kind="filtered"
        buttons={false}
      />
    );
  }

  const m = METRICS[metric];

  return (
    <div className={panelClass()}>
      <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
        <div className="flex items-center gap-3">
          {TYPES.map((t) => (
            <span key={t} className="inline-flex items-center gap-1.5 text-[11px] text-ink-2">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: TYPE_COLOR[t] }} />
              {TYPE_LABEL[t]}
            </span>
          ))}
        </div>
        <MetricPicker
          options={METRIC_ORDER.map((key) => ({ value: key, label: METRICS[key].label }))}
          value={metric}
          onChange={setMetric}
        />
      </div>

      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart accessibilityLayer data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
            <XAxis
              dataKey="platform"
              tickFormatter={(p: string) =>
                PLATFORM_LABEL[p as keyof typeof PLATFORM_LABEL] ?? p
              }
              tick={{ fill: "var(--ink-2)", fontSize: 11 }}
              axisLine={false} tickLine={false}
              tickMargin={8}
            />
            <YAxis
              tickFormatter={(v: number) => m.axis(v)}
              tick={{ fill: "var(--ink-3)", fontSize: 11 }}
              axisLine={false} tickLine={false}
              width={56}
            />
            <Tooltip
              cursor={{ fill: "var(--surface-2)", opacity: 0.4 }}
              content={<TypeTooltip metric={metric} />}
            />
            {TYPES.map((t) => (
              <Bar
                key={t}
                dataKey={t}
                name={TYPE_LABEL[t]}
                fill={TYPE_COLOR[t]}
                radius={[6, 6, 0, 0]}
                maxBarSize={46}
                isAnimationActive
                animationDuration={650}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

interface TipEntry {
  dataKey: CreativeType;
  value: number | null;
  payload: ChartRow;
}

function TypeTooltip({
  active,
  payload,
  metric,
}: {
  active?: boolean;
  payload?: TipEntry[];
  metric: Metric;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const platform = payload[0]?.payload.platform ?? "";
  const m = METRICS[metric];
  return (
    <ChartTooltip>
      <div className="text-ink font-medium mb-1.5">
        {PLATFORM_LABEL[platform as keyof typeof PLATFORM_LABEL] ?? platform}
      </div>
      <div className="space-y-1">
        {TYPES.map((t) => {
          const entry = payload.find((p) => p.dataKey === t);
          return (
            <div key={t} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-ink-2">
                <span className="w-2 h-2 rounded-sm" style={{ background: TYPE_COLOR[t] }} />
                {TYPE_LABEL[t]}
              </span>
              <span className="text-ink tabular-nums">
                {m.cell(entry?.value ?? null)}
              </span>
            </div>
          );
        })}
      </div>
    </ChartTooltip>
  );
}
