import { describe, expect, it } from "vitest";
import type { PortfolioCampaignRow } from "@/db/queries/portfolio";
import { portfolioTotals } from "@/components/portfolio/portfolio-totals";

/** Only the fields the footer reads; the rest of a row never reaches it. */
const row = (over: Partial<PortfolioCampaignRow>): PortfolioCampaignRow =>
  ({
    spend: 0,
    impressions: 0,
    clicks: 0,
    lpv: null,
    orders: 0,
    revenue: 0,
    addToCart: null,
    addPayment: null,
    ...over,
  }) as PortfolioCampaignRow;

describe("the Campaigns list footer", () => {
  const meta = row({ spend: 100, impressions: 1000, clicks: 100, lpv: 50, orders: 5, revenue: 500 });
  // Google never reports LP views: NULL, not zero.
  const google = row({ spend: 100, impressions: 1000, clicks: 100, lpv: null, orders: 20, revenue: 900 });

  it("CvR and VOC leave a row that reports no LP views out of BOTH sides", () => {
    const t = portfolioTotals([meta, google]);
    // 5 ÷ 50 — not (5 + 20) ÷ 50 = 50%, the figure Google's orders used to inflate.
    expect(t.cvr).toBeCloseTo(0.1);
    expect(t.voc).toBeCloseTo(0.5);
    expect(t.lpvReported).toBe(50);
  });

  it("the ratios Google supports still count every row", () => {
    const t = portfolioTotals([meta, google]);
    expect(t.orders).toBe(25);
    expect(t.cpa).toBeCloseTo(200 / 25);
    expect(t.roas).toBeCloseTo(1400 / 200);
    expect(t.ctr).toBeCloseTo(200 / 2000);
  });

  it("with no row reporting LP views, CvR and VOC are undefined — never 0", () => {
    const t = portfolioTotals([google]);
    expect(t.cvr).toBeNull();
    expect(t.voc).toBeNull();
    expect(t.lpvReported).toBeNull();
  });
});
