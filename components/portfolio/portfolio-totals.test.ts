import { describe, expect, it } from "vitest";
import type { PortfolioCampaignRow } from "@/db/queries/portfolio";
import { portfolioBudgetTotals, portfolioTotals } from "@/components/portfolio/portfolio-totals";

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

describe("the Budget footer", () => {
  const owned = { budgetType: "daily" as const, budget: 100, budgetSpend: 80, budgetBase: 100, budgetShared: false };
  const ig = row({ parentId: "p1", adsetName: "Broad", ...owned });
  const fb = row({ parentId: "p1", adsetName: "Broad", ...owned });

  it("counts a Meta ad set's budget once across Instagram and Facebook", () => {
    const other = row({ parentId: "p1", adsetName: "Lookalike", ...owned, budgetSpend: 20 });
    const t = portfolioBudgetTotals([ig, fb, other]);
    expect(t.budget).toBe(200);
    expect(t.used).toBeCloseTo(100 / 200); // not (80 + 80 + 20) / 300
  });

  it("the same ad-set name under another campaign is another budget", () => {
    expect(portfolioBudgetTotals([ig, row({ ...ig, parentId: "p2" })]).budget).toBe(200);
  });

  it("has no total when daily and lifetime budgets are mixed; one type still adds up", () => {
    const life = row({ ...ig, parentId: "p2", budgetType: "lifetime", budget: 12000 });
    expect(portfolioBudgetTotals([ig, life])).toMatchObject({ budget: null, budgetMixed: true, used: null, usedMixed: true });
    const more = row({ ...life, parentId: "p3" });
    expect(portfolioBudgetTotals([life, more])).toMatchObject({ budget: 24000, budgetMixed: false, usedMixed: false });
    // A lifetime campaign with no amount recorded yet adds nothing to mix.
    const none = row({ ...life, budget: null });
    expect(portfolioBudgetTotals([ig, none])).toMatchObject({ budget: 100, budgetMixed: false });
  });

  it("Used is judged on the rows it counts, not on who has a current budget", () => {
    // A paused lifetime campaign: no current budget, but use in the range.
    const paused = row({ ...ig, parentId: "p2", budgetType: "lifetime", budget: null });
    expect(portfolioBudgetTotals([ig, paused])).toEqual({
      budget: 100,
      used: null,
      budgetMixed: false,
      usedMixed: true,
    });
  });

  it("Used leaves out spend that has no budget to compare it to", () => {
    const unrecorded = row({ ...ig, parentId: "p2", budget: null, budgetBase: 0, budgetSpend: 78 });
    expect(portfolioBudgetTotals([ig, unrecorded]).used).toBeCloseTo(0.8); // not 158 / 100
  });

  it("leaves a CBO ad set out, and has no total when nothing owns a budget", () => {
    const t = portfolioBudgetTotals([row({ ...ig, budgetShared: true })]);
    expect(t).toEqual({ budget: null, used: null, budgetMixed: false, usedMixed: false });
  });
});
