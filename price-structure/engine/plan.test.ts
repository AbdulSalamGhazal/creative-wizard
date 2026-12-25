import { describe, expect, it } from "vitest";
import { describeChanges } from "../changes";
import { blend, roasFor } from "./blend";
import { computePlan, planDays, planExtraPerDay } from "./plan";
import { sampleVersionData } from "./sample";
import { dropFromPlan, normaliseShares, planMix, setOrders, setShare, sharesOff, splitEvenly, splitOffersEvenly } from "./shares";
import type { Plan } from "./types";

// The Plan page's maths (2026-12-25): what the plan starts from, how it
// splits, and what sets the ad spend.

const data = sampleVersionData();
const { products, settings } = data;
const base: Plan = { ...data.plans[0]!, ordersPerDay: 100 };
const [p0, p1] = products as [(typeof products)[0], (typeof products)[0]];
const run = (plan: Plan, extra = 0) => computePlan(plan, products, settings, extra);

describe("dates and extra costs", () => {
  const dated = { ...base, from: "2026-12-12", to: "2027-01-12" };
  it("counts both ends, and 30 days with no dates", () => {
    expect(planDays(dated)).toBe(32);
    expect(planDays(base)).toBe(30);
    expect(planDays({ ...base, from: "2026-12-12", to: "2026-12-01" })).toBe(30);
  });
  it("reads only the extra costs on its own dates, and they come off the CML", () => {
    const extras = [{ day: "2026-12-11", sar: 999 }, { day: "2026-12-12", sar: 320 }, { day: "2027-01-12", sar: 320 }];
    const extra = planExtraPerDay(dated, extras);
    expect(extra).toBeCloseTo(20, 9);
    expect(planExtraPerDay(base, extras)).toBe(0);
    const without = run(dated);
    const r = run(dated, extra);
    expect(r.total.profit).toBeCloseTo(without.total.profit - 20, 6);
    expect(r.total.cogsPct + r.total.marketingPct + r.extraPct + r.total.margin).toBeCloseTo(1, 9);
  });
});

describe("starting from revenue", () => {
  it("works out the orders that bring it, over the plan's days", () => {
    const r = run({ ...base, goalBy: "revenue", revenueGoal: 1_000_000 });
    expect(r.total.gross * r.days).toBeCloseTo(1_000_000, 2);
    expect(r.target).toBeCloseTo(r.offers.orders, 6);
  });
  it("other products bring their part of it first", () => {
    const r = run({ ...base, goalBy: "revenue", revenueGoal: 1_000_000, other: { revenue: 200_000, margin: 0.4 } });
    expect(r.offers.gross * r.days).toBeCloseTo(800_000, 2);
    expect(r.total.gross * r.days).toBeCloseTo(1_000_000, 2);
    expect(r.other.cml).toBeCloseTo(r.other.netRevenue * 0.4, 9);
  });
  it("typed orders stay as typed", () => {
    const r = run({ ...base, goalBy: "revenue", revenueGoal: 1_000_000, productOrders: { [p0.id]: 5 } });
    expect(r.lines.filter((l) => l.product.id === p0.id).reduce((s, l) => s + l.orders, 0)).toBeCloseTo(5, 6);
    expect(r.total.gross * r.days).toBeCloseTo(1_000_000, 2);
  });
});

describe("ad spend from a CML target", () => {
  it("spends exactly what the target leaves, extra costs included, by revenue", () => {
    const r = run({ ...base, adBy: "cml", cmlGoal: 0.2 }, 50);
    expect(r.total.margin).toBeCloseTo(0.2, 9);
    expect(r.outOfReach).toBe(false);
    const share = r.lines.filter((l) => l.orders > 0).map((l) => blend([l], settings).marketingPct);
    for (const s of share) expect(s).toBeCloseTo(share[0]!, 9);
    expect(r.total.platformRoas).toBeCloseTo(roasFor(r.total, "margin", 0.2), 6);
  });
  it("says so when even no ads at all would miss it", () => {
    const r = run({ ...base, adBy: "cml", cmlGoal: 0.95 });
    expect(r.outOfReach).toBe(true);
    expect(r.total.adSpend).toBe(0);
  });
});

describe("the mix", () => {
  it("a typed number holds when the total changes; the shares split the rest", () => {
    const plan = setOrders(base, "product", p0.id, 40, 0);
    for (const total of [100, 200]) {
      const m = planMix({ ...plan, ordersPerDay: total }, products);
      expect(m.products.get(p0.id)).toMatchObject({ orders: 40, fixed: true });
      expect([...m.products.values()].reduce((s, p) => s + p.orders, 0)).toBeCloseTo(total, 6);
    }
  });
  it("one button makes it 100% again, typed numbers untouched", () => {
    const plan = setOrders(base, "product", p0.id, 40, 0);
    expect(sharesOff(plan, products)).toBe(true);
    const fixed = normaliseShares(plan, products);
    expect(sharesOff(fixed, products)).toBe(false);
    expect(fixed.productOrders).toEqual({ [p0.id]: 40 });
    expect(planMix(fixed, products).products.get(p0.id)!.share).toBeCloseTo(0.4, 9);
  });
  it("typing a share takes the typed number away", () => {
    const plan = setShare(setOrders(base, "product", p0.id, 40, 0), "product", p0.id, 0.25);
    expect(plan.productOrders).toBeUndefined();
    expect(plan.productShare[p0.id]).toBe(0.25);
  });
  it("a product whose offers have no share is told, and its orders count nowhere", () => {
    const plan = { ...base, offerShare: { ...base.offerShare, ...Object.fromEntries(p0.offers.map((o) => [o.id, 0])) } };
    const m = planMix(plan, products).products.get(p0.id)!;
    expect(m).toMatchObject({ noOffer: true, offersOff: false });
    expect(run(plan).offers.orders).toBeCloseTo(100 - m.orders, 6);
    expect(planMix(splitOffersEvenly(plan, p0), products).products.get(p0.id)!.noOffer).toBe(false);
  });
  it("typed orders for everything replace the total, and it says which it used", () => {
    const all = products.reduce((pl, p) => setOrders(pl, "product", p.id, 10, 0), base);
    expect(planMix(all, products).typedInstead).toBe(10 * products.length);
    expect(run(all).offers.orders).toBeCloseTo(10 * products.length, 6);
    expect(planMix(base, products).typedInstead).toBeNull();
  });
  it("an empty plan is empty, not wrong", () => {
    const m = planMix({ ...base, productShare: {}, offerShare: {} }, products);
    expect(m).toMatchObject({ sum: 0, off: false });
    expect(run({ ...base, productShare: {}, offerShare: {} }).total.margin).toBe(0);
  });
  it("split evenly drops the typed numbers; a deleted product leaves nothing behind", () => {
    const plan = setOrders(setOrders(base, "product", p0.id, 40, 0), "offer", p1.offers[0]!.id, 5, 0);
    const even = splitEvenly(plan, products);
    expect([even.productOrders, even.offerOrders]).toEqual([undefined, undefined]);
    expect(sharesOff(even, products)).toBe(false);
    const gone = dropFromPlan(plan, [p0.id], p0.offers.map((o) => o.id));
    expect(gone.productOrders).toBeUndefined();
    expect(gone.productShare[p0.id]).toBeUndefined();
    expect(gone.offerOrders).toEqual({ [p1.offers[0]!.id]: 5 });
  });
});

describe("what changed, in words", () => {
  it("names every new part of a plan", () => {
    const after: Plan = { ...base, from: "2026-12-12", to: "2027-01-12", goalBy: "revenue", revenueGoal: 1_000_000, adBy: "cml", cmlGoal: 0.4, productOrders: { [p0.id]: 40 }, other: { revenue: 5000, margin: 0.3 } };
    const out = describeChanges({ ...data, plans: [base] }, { ...data, plans: [after] });
    expect(Object.fromEntries(out.map((c) => [c.what, c.to]))).toEqual({
      Dates: "2026-12-12 to 2027-01-12",
      "Starts from": "1,000,000 SAR",
      "Ad spend from": "CML target 40.0%",
      "Other products": "5,000 SAR at 30.0% CML",
      [`Share of ${p0.name}`]: "40 orders a day",
    });
  });
});
