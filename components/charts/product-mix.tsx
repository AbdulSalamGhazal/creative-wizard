"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { useMemo } from "react";
import { productColors } from "@/lib/palette";
import { usd, usdCompact, pct1 } from "@/lib/format";
import { ChartTooltip } from "@/components/charts/chart-tooltip";
import type { ProductMixRow } from "@/db/queries/performance";
import { EmptyState } from "@/components/ui/empty-state";

interface Props {
  rows: ProductMixRow[];
}

export function ProductMixDonut({ rows }: Props) {
  const { data, total } = useMemo(() => {
    const filtered = rows.filter((r) => r.spend > 0);
    const sum = filtered.reduce((s, r) => s + r.spend, 0);
    const colors = productColors(filtered.map((r) => r.productName));
    return {
      data: filtered.map((r, i) => ({
        ...r,
        share: sum > 0 ? r.spend / sum : 0,
        color: colors[i]!,
      })),
      total: sum,
    };
  }, [rows]);

  if (data.length === 0) {
    return (
      <EmptyState
        className="h-full min-h-[200px] flex flex-col items-center justify-center py-0"
        title="No spend in the selected window."
        kind="filtered"
        buttons={false}
      />
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 h-full">
      {/* Donut grows to fill the card height; legend below keeps full width */}
      <div className="@container relative flex-1 min-h-[180px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart accessibilityLayer>
            <Pie
              data={data}
              dataKey="spend"
              nameKey="productName"
              innerRadius="66%"
              outerRadius="92%"
              paddingAngle={2}
              cornerRadius={6}
              stroke="var(--surface)"
              strokeWidth={2}
              isAnimationActive
              animationDuration={800}
            >
              {data.map((d) => (
                <Cell key={d.productId} fill={d.color} />
              ))}
            </Pie>
            <Tooltip content={<DonutTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <div className="text-xs text-ink-2">
            Total spend
          </div>
          <div className="font-display text-xl @[17rem]:text-2xl tabular-nums text-ink mt-1">
            {usdCompact(total)}
          </div>
        </div>
      </div>
      {/* Legend below */}
      <ul className="w-full grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs max-h-28 overflow-y-auto">
        {data.map((d) => (
          <li key={d.productId} className="flex items-center gap-2 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ background: d.color }}
            />
            <span className="text-ink-2 flex-1 truncate" title={d.productName}>
              {d.productName}
            </span>
            <span className="text-ink tabular-nums shrink-0">
              {pct1(d.share)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface TooltipPayloadEntry {
  payload: {
    productName: string;
    spend: number;
    share: number;
    color: string;
  };
}

function DonutTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0]?.payload;
  if (!entry) return null;
  return (
    <ChartTooltip>
      <div className="flex items-center gap-2 mb-1">
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{ background: entry.color }}
        />
        <span className="text-ink">{entry.productName}</span>
      </div>
      <div className="flex items-baseline gap-3 min-w-[140px]">
        <span className="text-ink-3">Spend</span>
        <span className="ml-auto text-ink tabular-nums">{usd(entry.spend)}</span>
      </div>
      <div className="flex items-baseline gap-3">
        <span className="text-ink-3">Share</span>
        <span className="ml-auto text-ink tabular-nums">
          {pct1(entry.share)}
        </span>
      </div>
    </ChartTooltip>
  );
}
