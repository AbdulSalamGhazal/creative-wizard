import { describe, expect, it } from "vitest";
import { describeChanges } from "./changes";
import { comparedProducts, setupFigures } from "./compare";
import { evaluateOffer, missesWithoutAds, withFixedAdCost } from "./engine/evaluate";
import { baseOffer, blankVersionData, newProduct, sampleVersionData } from "./engine/sample";
import { priceOutcomes } from "./engine/try-prices";
import type { Product, Settings, Target } from "./engine/types";

const base = sampleVersionData();
const target: Target = { id: "t", metric: "margin", a: 0.4, b: 0.5, enabled: true };

describe("Try prices (2026-12-25)", () => {
  // The live setup the user agreed the feature on: Watch Ultra 3 at cost 90, 80% delivered, 3.77 SAR.
  const S: Settings = { ...base.settings, vatRate: 0.15, pricesIncludeVat: true, usdToSar: 3.77, deliveryRate: 0.8 };
  const ultra: Product = { ...newProduct(0, { id: "s", name: "Ultra 3", unitCost: 90 }), price: 299 };

  it("a price's room for ads is the ROAS an offer at that price would need", () => {
    for (const out of priceOutcomes(ultra, S, target, [250, 299, 350])) {
      const offer = baseOffer({ name: "x", mechanic: { kind: "percent", qty: 1, pct: 0 }, adMode: "cpa", cpaUsd: out.a!.maxCpaUsd });
      const r = evaluateOffer({ ...ultra, price: out.price }, offer, S);
      expect(r.margin).toBeCloseTo(0.4, 10);
      expect(r.platformRoas).toBeCloseTo(out.a!.roas, 8);
      expect(out.left).toBeCloseTo(out.price / 1.15 - 90, 10);
    }
  });
  it("reads the figures agreed with the user: 250 → $8.58, 299 → $14.01, 350 → $19.65", () => {
    const cpa = priceOutcomes(ultra, S, target, [250, 299, 350]).map((o) => o.a!.maxCpaUsd.toFixed(2));
    expect(cpa).toEqual(["8.58", "14.01", "19.65"]);
  });
  it("no target: what is left still shows; out of reach: no cost at all", () => {
    expect(priceOutcomes(ultra, S, null, [299])[0]).toMatchObject({ a: null, b: null });
    const [cheap] = priceOutcomes(ultra, S, target, [100]);
    expect(Number.isNaN(cheap!.a!.maxCpaUsd)).toBe(true);
  });
});

describe("Reach the target", () => {
  const p = base.products[0]!;
  const offer = baseOffer({ name: "x", mechanic: { kind: "percent", qty: 1, pct: 0 }, adMode: "target", targetMargin: 0.3 });

  it("lands on the CML % and follows the price", () => {
    const at = (price: number) => evaluateOffer({ ...p, price }, offer, base.settings);
    expect(at(p.price).margin).toBeCloseTo(0.3, 10);
    expect(at(p.price * 1.2).margin).toBeCloseTo(0.3, 10);
    expect(at(p.price * 1.2).cpaUsd).toBeGreaterThan(at(p.price).cpaUsd);
    expect(missesWithoutAds(offer, at(p.price))).toBe(false);
  });
  it("spends nothing, and says so, when no ads at all would still miss", () => {
    const r = evaluateOffer({ ...p, price: p.unitCost * 1.2 }, offer, base.settings);
    expect(r.adSpend).toBe(0);
    expect(missesWithoutAds(offer, r)).toBe(true);
  });
  it("What it takes moves the price against the ad cost of now, not one that follows it", () => {
    const r = evaluateOffer(p, offer, base.settings);
    const fixed = withFixedAdCost(offer, r);
    expect(evaluateOffer(p, fixed, base.settings).adSpend).toBeCloseTo(r.adSpend, 10);
    expect(evaluateOffer({ ...p, price: p.price * 1.2 }, fixed, base.settings).margin).toBeGreaterThan(0.3);
  });
});

describe("what differs between two setups", () => {
  it("says nothing for the same document, and one line for one price", () => {
    expect(describeChanges(base, structuredClone(base))).toEqual([]);
    const after = structuredClone(base);
    after.products[0]!.price = 299;
    expect(describeChanges(base, after)).toMatchObject([
      { where: base.products[0]!.name, what: "Price", from: "350.00 SAR", to: "299.00 SAR" },
    ]);
  });
  it("names an offer added, one removed and a target moved", () => {
    const after = structuredClone(base);
    const p = after.products[0]!;
    const gone = p.offers.shift()!;
    p.offers.push({ ...gone, id: "new", name: "Eid" });
    after.targets[0]!.a += 0.05;
    const out = describeChanges(base, after);
    expect(out.find((c) => c.what === `Offer ${gone.name}`)?.to).toBe("Removed");
    expect(out.find((c) => c.what === "Offer Eid")?.to).toMatch(/^Added/);
    expect(out.filter((c) => c.where === "Targets")).toHaveLength(1);
  });
});

describe("setups side by side", () => {
  it("an empty setup has no margin; a plan's month is 30 of its days", () => {
    expect(setupFigures(blankVersionData())).toMatchObject({ margin: null, orders: 0, revenue: 0 });
    const plan = base.plans.find((x) => x.id === base.activePlanId)!;
    expect(setupFigures(base).orders).toBeCloseTo(plan.ordersPerDay * 30, 6);
  });
  it("lines a product up by id, Store product or name, and leaves a hole where one doesn't sell it", () => {
    const other = structuredClone(base);
    other.products = [{ ...other.products[0]!, id: "copy", price: 1 }, { ...other.products[1]!, id: "z", name: "New" }];
    const rows = comparedProducts([base, other]);
    expect(rows).toHaveLength(base.products.length + 1);
    expect(rows[0]!.prices).toEqual([base.products[0]!.price, 1]);
    expect(rows.at(-1)).toMatchObject({ name: "New", prices: [null, base.products[1]!.price] });
  });
});
