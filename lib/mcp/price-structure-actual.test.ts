import { describe, expect, it } from "vitest";
import type { ActualFacts } from "@/price-structure/actual/facts";
import { results } from "@/price-structure/actual/results";
import { sampleVersionData } from "@/price-structure/engine/sample";
import { actualCmlPayload } from "./price-structure-actual";

// get_actual_cml withholds exactly what the page hides (user decision,
// 2026-12-06): CML and every margin go while ANY sold unit in the RANGE has
// no cost — even when the days with ads (the page's margins) are all costed.

const data = sampleVersionData();
const name = data.products[0]!.name;

function facts(uncosted: number): ActualFacts {
  return {
    from: "2026-11-01",
    to: "2026-11-02",
    lines: [
      { productKey: "S-1", name, storeProductId: "p1", storeProductName: name, quantity: 1, bracket: 0, paidInclVat: 0, day: "2026-11-01", outcome: "delivered", paymentMethod: "mada", lines: 4, units: 4, revenue: 1000, cogs: 300, uncostedUnits: 0 },
      { productKey: "S-2", name, storeProductId: "p1", storeProductName: name, quantity: 1, bracket: 0, paidInclVat: 0, day: "2026-11-02", outcome: "delivered", paymentMethod: "mada", lines: 1, units: 1, revenue: 250, cogs: 0, uncostedUnits: uncosted },
    ],
    orders: [
      { day: "2026-11-01", outcome: "delivered", paymentMethod: "mada", orders: 4, totalInclVat: 1150, vat: 150, net: 1000, productNet: 1000, feesNet: 0, ordersWithoutLines: 0, netWithoutLines: 0 },
      { day: "2026-11-02", outcome: "delivered", paymentMethod: "mada", orders: 1, totalInclVat: 287.5, vat: 37.5, net: 250, productNet: 250, feesNet: 0, ordersWithoutLines: 0, netWithoutLines: 0 },
    ],
    adSpend: [{ productId: "lib-1", productName: name, day: "2026-11-01", spendUsd: 20 }],
    extraCosts: [],
    adLinks: [],
    adShareMode: "revenue",
    planLinks: [],
  };
}

type Headline = { days_without_ads: string[] } & Record<"cml" | "cml_pct" | "cogs_pct" | "orders", { actual: number | null; plan: number | null }>;

const run = (uncosted: number) =>
  actualCmlPayload(
    results({
      facts: facts(uncosted),
      prev: { ...facts(0), from: "2026-10-30", to: "2026-10-31", lines: [], orders: [], adSpend: [] },
      live: data,
      liveName: "Main",
      periods: [{ from: "2026-01-01", name: "Main", data }],
      against: "then",
      extras: [],
      today: "2026-11-30",
    }),
  ) as Record<string, unknown> & { headline: Headline };

describe("actualCmlPayload withholding", () => {
  it("hides CML and every share when the range has an uncosted unit, though the days with ads are costed", () => {
    const out = run(1);
    expect(out.complete).toBe(false);
    expect(out.headline.days_without_ads).toEqual(["2026-11-02"]);
    expect(out.headline.cml.actual).toBeNull();
    expect(out.headline.cml_pct.actual).toBeNull();
    expect(out.headline.cogs_pct.actual).toBeNull();
  });

  it("shows them once every unit has a cost, beside the plan", () => {
    const out = run(0);
    expect(out.complete).toBe(true);
    expect(out.headline.orders.actual).toBe(5);
    // The day without ads stays out of the margins: 1000 − 300 − 20 USD.
    expect(out.headline.cml.actual).toBeCloseTo(1000 - 300 - 20 * data.settings.usdToSar, 2);
    expect(out.headline.cml_pct.plan).not.toBeNull();
  });

  it("carries the page's sales mix: shares of the product lines, the plan's beside them", () => {
    const mix = run(0).sales_mix as Record<"by_orders" | "by_net_revenue", { total: number; products: Array<{ product: string; share: number | null; plan_share: number | null }> }>;
    expect(mix.by_orders.total).toBe(5);
    const mine = mix.by_net_revenue.products.find((p) => p.product === name)!;
    expect(mine.share).toBe(1);
    expect(mine.plan_share).toBeGreaterThan(0);
  });
});
