import type { PortfolioCampaignRow, PortfolioParentRow } from "@/db/queries/portfolio";

/** A CAMPAIGN-level row carries its ad-set count (an ad-set row doesn't). */
export const isParentRow = (r: PortfolioCampaignRow): r is PortfolioParentRow => "adSets" in r;

/**
 * The Campaigns list's footer: weighted totals over the visible rows, by
 * component sums. A pure module (no "use client") so the NULL ≠ 0 rule it
 * mirrors from `lib/metrics.ts` is pinned by a unit test.
 */
export function portfolioTotals(rows: readonly PortfolioCampaignRow[]) {
  const t = rows.reduce(
    (acc, r) => {
      acc.spend += r.spend;
      acc.impressions += r.impressions;
      acc.clicks += r.clicks;
      acc.orders += r.orders;
      acc.revenue += r.revenue;
      if (isParentRow(r)) acc.adSets += r.adSets;
      // NULL ≠ 0: a step only sums over the rows that report it, and VOC's
      // clicks and CvR's orders only over rows that report LP views (the SQL
      // guard's mirror) — a Google row's orders have no LP view under them.
      if (r.lpv !== null) {
        acc.lpvReported = (acc.lpvReported ?? 0) + r.lpv;
        acc.lpvClicks += r.clicks;
        acc.lpvOrders += r.orders;
      }
      if (r.addToCart !== null) acc.addToCart = (acc.addToCart ?? 0) + r.addToCart;
      if (r.addPayment !== null) acc.addPayment = (acc.addPayment ?? 0) + r.addPayment;
      return acc;
    },
    {
      spend: 0,
      impressions: 0,
      clicks: 0,
      orders: 0,
      revenue: 0,
      adSets: 0,
      lpvReported: null as number | null,
      lpvClicks: 0,
      lpvOrders: 0,
      addToCart: null as number | null,
      addPayment: null as number | null,
    },
  );
  return {
    ...t,
    voc: t.lpvReported !== null && t.lpvClicks > 0 ? t.lpvReported / t.lpvClicks : null,
    cpc: t.clicks > 0 ? t.spend / t.clicks : null,
    cpa: t.orders > 0 ? t.spend / t.orders : null,
    roas: t.spend > 0 ? t.revenue / t.spend : null,
    aov: t.orders > 0 ? t.revenue / t.orders : null,
    ctr: t.impressions > 0 ? t.clicks / t.impressions : null,
    cpm: t.impressions > 0 ? (t.spend / t.impressions) * 1000 : null,
    cvr: t.lpvReported !== null && t.lpvReported > 0 ? t.lpvOrders / t.lpvReported : null,
  };
}

/**
 * The Budget and Used footers: component sums, each budget ONCE. A CBO ad
 * set's figure is its campaign's, so it is left out; and Meta's `Broad (IG)`
 * and `Broad (FB)` rows share one ad-set budget (`budgetOwnerName`), both
 * carrying the owner's full figures, so the second row adds nothing.
 *
 * Mixed: daily and lifetime amounts in one list have no sum ($500 a day plus
 * $12,000 for a whole run) and no shared rate (the lifetime one drowns the
 * rest), so there is no total to state. Each figure is judged on the rows IT
 * counts: a paused ad set has use in the range but no current budget.
 */
export function portfolioBudgetTotals(rows: readonly PortfolioCampaignRow[]): {
  budget: number | null;
  used: number | null;
  budgetMixed: boolean;
  usedMixed: boolean;
} {
  const budgetTypes = new Set<PortfolioCampaignRow["budgetType"]>();
  const usedTypes = new Set<PortfolioCampaignRow["budgetType"]>();
  let budget: number | null = null;
  let spend = 0;
  let base = 0;
  const counted = new Set<string>();
  for (const r of rows) {
    if (r.budgetShared) continue;
    const owner = isParentRow(r) ? r.parentId : JSON.stringify([r.parentId, r.adsetName]);
    if (counted.has(owner)) continue;
    counted.add(owner);
    if (r.budget !== null && r.budget !== undefined) {
      budget = (budget ?? 0) + r.budget;
      budgetTypes.add(r.budgetType);
    }
    // Spend with no budget to compare it to says nothing about use.
    if (r.budgetBase) {
      spend += r.budgetSpend ?? 0;
      base += r.budgetBase;
      usedTypes.add(r.budgetType);
    }
  }
  const budgetMixed = budgetTypes.size > 1;
  const usedMixed = usedTypes.size > 1;
  return {
    budget: budgetMixed ? null : budget,
    used: !usedMixed && base > 0 ? spend / base : null,
    budgetMixed,
    usedMixed,
  };
}
