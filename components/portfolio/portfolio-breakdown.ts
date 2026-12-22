import type { PortfolioCampaignRow, PortfolioPeriod } from "@/db/queries/portfolio";
import { periodLabel, type PeriodBreakdown } from "@/lib/row-breakdown";

/**
 * The open row's "Break down by" rows (2026-12, Ads list 18.16): one per
 * period, carrying the row's identity (so the table's columns read the same
 * fields) and the period's numbers. Budget figures are the ROW's, never a
 * period's, so they are dropped. A pure module — the server page builds these
 * and the client table only draws them.
 */
export function periodRows<R extends PortfolioCampaignRow>(
  open: R,
  periods: readonly PortfolioPeriod[],
  by: PeriodBreakdown,
): R[] {
  return periods.map((p) => {
    const { key, ...metrics } = p;
    return {
      ...open,
      ...metrics,
      campaignId: `${open.campaignId}:${key}`,
      campaign: periodLabel(by, key),
      breakdownOf: open.campaignId,
      hasData: true,
      budget: undefined,
      budgetUsed: undefined,
      budgetBand: undefined,
      budgetSpend: undefined,
      budgetBase: undefined,
      budgetShared: undefined,
    };
  });
}
