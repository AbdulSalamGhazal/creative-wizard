import {
  Banknote,
  Coins,
  MousePointerClick,
  Percent,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { MetricCard, type BreakdownBar } from "@/components/overview/metric-card";
import { seriesColor } from "@/lib/palette";
import { int, pct, roas, usd } from "@/lib/format";
import type { CampaignAnalytics } from "@/db/queries/campaign";
import type { ExplainKey, ExplainStep } from "@/lib/explain/catalog";

/**
 * One series of the cards' breakdown bars. On an AD SET's page it is a
 * creative (`CampaignCreativeRow` fits as is); on a CAMPAIGN's page it is an
 * ad set, handed in under the same keys (`creativeId` = the series id, `name`
 * = its label) so the two pages draw the same cards (2026-11).
 */
export interface KpiBreakdownRow {
  creativeId: string;
  name: string;
  spend: number;
  conversions: number;
  conversionValue: number;
  roas: number | null;
  cpa: number | null;
  ctr: number | null;
  cvr: number | null;
}
type CampaignCreativeRow = KpiBreakdownRow;

/**
 * The campaign's headline KPIs, each broken down by creative — same card shape
 * as the dashboard (a big figure + per-dimension bars), but the dimension is
 * the creative rather than the platform. Volume metrics (spend / conversions /
 * revenue) fill by share of the campaign total; rate metrics (ROAS / CPA / CTR
 * / CvR) fill relative to the strongest creative. Top 8 creatives per card.
 */

const TOP_N = 8;

export function CampaignCreativeKpis({
  analytics,
  creatives,
  explain,
}: {
  analytics: CampaignAnalytics;
  creatives: CampaignCreativeRow[];
  /** Explanation mode: the entry the four RATE tiles open (a campaign's page). */
  explain?: ExplainKey;
}) {
  const t = analytics.totals;
  const d = analytics.deltas;

  // Color by rank in the (spend-sorted) creative list — same mapping the chart
  // uses — so a creative is the same color everywhere and no two collide.
  const colorOf = new Map(creatives.map((c, i) => [c.creativeId, seriesColor(i)]));

  const shareBars = (
    pick: (c: CampaignCreativeRow) => number,
    fmt: (n: number) => string,
    total: number,
  ): BreakdownBar[] =>
    [...creatives]
      .sort((a, b) => pick(b) - pick(a))
      .filter((c) => pick(c) > 0)
      .slice(0, TOP_N)
      .map((c) => ({
        key: c.creativeId,
        label: c.name,
        color: colorOf.get(c.creativeId) ?? "var(--ink-3)",
        fraction: total > 0 ? pick(c) / total : 0,
        display: fmt(pick(c)),
      }));

  const rateBars = (
    pick: (c: CampaignCreativeRow) => number | null,
    fmt: (n: number) => string,
  ): BreakdownBar[] => {
    const vals = creatives
      .map((c) => ({ c, v: pick(c) }))
      .filter((x): x is { c: CampaignCreativeRow; v: number } => x.v !== null);
    const max = Math.max(...vals.map((x) => x.v), 0);
    return vals
      .sort((a, b) => b.v - a.v)
      .slice(0, TOP_N)
      .map(({ c, v }) => ({
        key: c.creativeId,
        label: c.name,
        color: colorOf.get(c.creativeId) ?? "var(--ink-3)",
        fraction: max > 0 ? v / max : 0,
        display: fmt(v),
      }));
  };

  const totalRevenue = creatives.reduce((s, c) => s + c.conversionValue, 0);
  // Empty window (no records) → suppress the delta chips so an empty range
  // doesn't read as an alarming drop next to the "—" values.
  const empty = t.spend == null;
  const door = (steps?: ExplainStep[]) => (explain ? { k: explain, steps } : undefined);

  return (
    // Seven tiles, no hole: four over three on a desktop, and two across (the
    // last one full width) below it.
    <div className="grid grid-cols-2 gap-3 @3xl/main:grid-cols-12 @3xl/main:[&>*]:col-span-3 @3xl/main:[&>*:nth-child(n+5)]:col-span-4 [&>*:last-child]:col-span-2">
      <MetricCard
        label="Spend"
        value={usd(t.spend)}
        icon={Wallet}
        delta={d?.spend}
        empty={empty}
        bars={shareBars((c) => c.spend, (n) => usd(n), t.spend ?? 0)}
      />
      <MetricCard
        label="Conversions"
        value={int(t.conversions)}
        icon={ShoppingCart}
        delta={d?.conversions}
        empty={empty}
        bars={shareBars((c) => c.conversions, (n) => int(n), t.conversions ?? 0)}
      />
      <MetricCard
        label="Revenue"
        value={usd(t.conversionValue)}
        icon={Banknote}
        delta={d?.conversionValue}
        empty={empty}
        bars={shareBars((c) => c.conversionValue, (n) => usd(n), totalRevenue)}
      />
      <MetricCard
        label="ROAS"
        value={roas(t.roas)}
        icon={TrendingUp}
        delta={d?.roas}
        empty={empty}
        bars={rateBars((c) => c.roas, (n) => roas(n))}
        explain={door([
          { label: "Revenue the platform reports, all ad sets", value: usd(t.conversionValue) },
          { label: "Spend, all ad sets", value: usd(t.spend) },
        ])}
      />
      <MetricCard
        label="CPA"
        value={usd(t.cpa)}
        icon={Coins}
        delta={d?.cpa}
        empty={empty}
        deltaInverted
        bars={rateBars((c) => c.cpa, (n) => usd(n))}
        explain={door([
          { label: "Spend, all ad sets", value: usd(t.spend) },
          { label: "Conversions, all ad sets", value: int(t.conversions) },
        ])}
      />
      <MetricCard
        label="CTR"
        value={pct(t.ctr)}
        icon={MousePointerClick}
        delta={d?.ctr}
        empty={empty}
        bars={rateBars((c) => c.ctr, (n) => pct(n))}
        explain={door()}
      />
      <MetricCard
        label="CvR"
        value={pct(t.cvr)}
        icon={Percent}
        delta={d?.cvr}
        empty={empty}
        bars={rateBars((c) => c.cvr, (n) => pct(n))}
        explain={door()}
      />
    </div>
  );
}
