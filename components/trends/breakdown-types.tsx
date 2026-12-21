import type { TypeRollupRow } from "@/db/queries/trends";
import { TypePlatformChart } from "@/components/trends/type-platform-chart";
import { TypeRollupTable } from "@/components/trends/type-rollup-table";
import { TYPE_COLOR, TYPE_LABEL, TYPE_ORDER } from "@/lib/palette";
import { pct, roas, usd } from "@/lib/format";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricCard } from "@/components/overview/metric-card";

/**
 * Breakdown → Types (2026-12; the old Types page, unchanged — list 12.18–
 * 12.21): a tile per format, the platform → type chart, and its table.
 */
export function BreakdownTypes({
  byType,
  byTypePlatform,
}: {
  byType: TypeRollupRow[];
  byTypePlatform: TypeRollupRow[];
}) {
  const totalSpend = byType.reduce((s, r) => s + r.spend, 0);
  return (
    <>
      {/* Blended totals per format */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {TYPE_ORDER.map((type) => {
          const r = byType.find((x) => x.type === type);
          const spend = r?.spend ?? 0;
          const share = totalSpend > 0 ? spend / totalSpend : 0;
          return (
            <MetricCard
              key={type}
              label={TYPE_LABEL[type]}
              value={usd(spend)}
              dot={TYPE_COLOR[type]}
              aside={
                <span className="text-[11px] text-ink-3 tabular-nums">
                  {pct(share)} of spend
                </span>
              }
              hideBreakdown
            >
              <div className="mt-2 flex items-center gap-4 text-[11px] text-ink-3">
                <span>
                  ROAS{" "}
                  <span className="text-ink-2 tabular-nums">{roas(r?.roas)}</span>
                </span>
                <span>
                  CTR{" "}
                  <span className="text-ink-2 tabular-nums">{pct(r?.ctr ?? null)}</span>
                </span>
                <span>
                  Creatives{" "}
                  <span className="text-ink-2 tabular-nums">{r?.creatives ?? 0}</span>
                </span>
              </div>
              <div className="mt-2.5 h-1 rounded-full bg-surface-2 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${share * 100}%`, background: TYPE_COLOR[type] }}
                />
              </div>
            </MetricCard>
          );
        })}
      </div>

      {/* Platform → type chart */}
      <TypePlatformChart rows={byTypePlatform} />

      {/* Platform → type table */}
      <div className="space-y-2">
        <h2 className="text-label text-ink-3">Breakdown · platform → type</h2>
        <TypeRollupTable
          rows={byTypePlatform}
          empty={<EmptyState title="No performance in this window." kind="filtered" />}
        />
      </div>
    </>
  );
}
