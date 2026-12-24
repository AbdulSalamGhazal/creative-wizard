import { describe, expect, it } from "vitest";
import { sampleVersionData } from "@/price-structure/engine/sample";
import { computeActual } from "@/price-structure/actual/engine";
import type { ActualFacts } from "@/price-structure/actual/facts";
import { actualCmlPayload } from "./price-structure-actual";

// get_actual_cml withholds exactly what the page hides (user decision,
// 2026-12-06): CML and every margin go while ANY sold unit in the RANGE has
// no cost — even when the days with ads (the page's margins) are all costed.

const data = sampleVersionData();
const plan = data.plans.find((p) => p.id === data.activePlanId)!;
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
    planLinks: [],
  };
}

describe("actualCmlPayload withholding", () => {
  it("hides CML, COGS and every margin when the range has an uncosted unit, though the days with ads are costed", () => {
    const r = computeActual(facts(1), data, plan);
    const covered = computeActual({ ...facts(1), to: "2026-11-01", lines: facts(1).lines.slice(0, 1), orders: facts(1).orders.slice(0, 1) }, data, plan);
    expect(r.complete).toBe(false);
    expect(covered.complete).toBe(true);
    const out = actualCmlPayload(r, { id: "v", name: "V" }, null, [], { m: covered, missing: ["2026-11-02"] });
    expect(out.cml).toBeNull();
    expect(out.cogs).toBeNull();
    expect(out.cogs_pct).toBeNull();
    expect(out.margins).toMatchObject({ cml_margin: null, cogs_pct: null, ad_pct: null });
  });

  it("shows them once every unit has a cost, with the page's orders vs plan", () => {
    const r = computeActual(facts(0), data, plan);
    const out = actualCmlPayload(r, { id: "v", name: "V" }, { id: plan.id, name: plan.name });
    expect(out.cml).not.toBeNull();
    expect((out.margins as { cml_margin: number | null }).cml_margin).not.toBeNull();
    expect(out.product_orders).toBe(5);
  });
});
