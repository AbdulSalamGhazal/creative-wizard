import { describe, expect, it } from "vitest";
import { planOf } from "../engine/plan";
import { sampleVersionData } from "../engine/sample";
import type { VersionData } from "../engine/types";
import type { ActualFacts, LineFact, OrderFact } from "./facts";
import { buildResults, sumDays, type ResultsInput } from "./results";

// Pricing · Results' model (2026-12-25): orders and revenue count every day,
// CML and the shares leave out days whose ads aren't uploaded, and the plan
// beside them is the setup that was live on each day.

const data = sampleVersionData();
const [a, b] = data.products as [VersionData["products"][0], VersionData["products"][0]];
const rate = data.settings.usdToSar;
/** The same setup planning twice the orders. */
const double: VersionData = { ...data, plans: data.plans.map((p) => ({ ...p, ordersPerDay: p.ordersPerDay * 2 })) };

const line = (day: string, name: string, over: Partial<LineFact> = {}): LineFact => ({
  productKey: name, name, storeProductId: `s-${name}`, storeProductName: name, quantity: 1, bracket: 0, paidInclVat: 0,
  day, outcome: "delivered", paymentMethod: "mada", lines: 10, units: 10, revenue: 1000, cogs: 300, uncostedUnits: 0, ...over,
});
const order = (day: string, over: Partial<OrderFact> = {}): OrderFact => ({
  day, outcome: "delivered", paymentMethod: "mada", orders: 10, totalInclVat: 1150, vat: 150, net: 1000, productNet: 1000, feesNet: 0,
  ordersWithoutLines: 0, netWithoutLines: 0, ...over,
});
const facts = (over: Partial<ActualFacts> = {}): ActualFacts => ({
  from: "2026-11-01", to: "2026-11-03",
  lines: ["01", "02", "03"].map((d) => line(`2026-11-${d}`, a.name)),
  orders: ["01", "02", "03"].map((d) => order(`2026-11-${d}`)),
  adSpend: ["01", "03"].map((d) => ({ productId: "lib", productName: a.name, day: `2026-11-${d}`, spendUsd: 40 })),
  extraCosts: [], adLinks: [], adShareMode: "revenue", planLinks: [], ...over,
});
const input = (over: Partial<ResultsInput> = {}): ResultsInput => ({
  facts: facts(), prev: { ...facts(), from: "2026-10-29", to: "2026-10-31", lines: [], orders: [], adSpend: [] },
  live: data, liveName: "Now", periods: [{ from: "2026-01-01", name: "Now", data }], against: "then", extras: [], today: "2026-12-01", ...over,
});

describe("days without ads", () => {
  const m = buildResults(input());
  it("are named, counted in orders and revenue, and left out of CML and the shares", () => {
    expect(m.missingAds).toEqual(["2026-11-02"]);
    expect(m.figures.orders.value).toBe(30);
    expect(m.figures.netRevenue.value).toBeCloseTo(3000, 6);
    expect(m.figures.cml.value).toBeCloseTo(2 * (700 - 40 * rate), 6);
    expect(m.figures.cmlPct.value).toBeCloseTo((700 - 40 * rate) / 1000, 9);
  });
  it("leave the plan too, so the two sides cover the same days", () => {
    const all = buildResults(input({ facts: facts({ adSpend: ["01", "02", "03"].map((d) => ({ productId: "lib", productName: a.name, day: `2026-11-${d}`, spendUsd: 40 })) }) }));
    expect(m.figures.cml.plan!).toBeCloseTo((all.figures.cml.plan! * 2) / 3, 6);
    expect(m.figures.netRevenue.plan!).toBeCloseTo(all.figures.netRevenue.plan!, 6);
  });
  it("a range with no spend at all is not uploaded when the brand advertised just before", () => {
    const none = buildResults(input({ facts: facts({ adSpend: [] }), prev: { ...facts(), from: "2026-10-29", to: "2026-10-31" } }));
    expect(none.missingAds).toHaveLength(3);
    expect(none.figures.cml.value).toBeNull();
  });
});

describe("which plan it is held to", () => {
  const periods = [{ from: "2026-01-01", name: "Old", data }, { from: "2026-11-03", name: "New", data: double }];
  const per = planOf(data)!.ordersPerDay;
  it("by default the setup live on each day", () => {
    const m = buildResults(input({ live: double, liveName: "New", periods }));
    expect(m.figures.orders.plan).toBeCloseTo(per * 2 + per * 2, 6);
    expect(m.setups).toEqual([{ name: "Old", from: "2026-11-01", to: "2026-11-02" }, { name: "New", from: "2026-11-03", to: "2026-11-03" }]);
  });
  it("on request the current one on every day", () => {
    const m = buildResults(input({ live: double, liveName: "New", periods, against: "now" }));
    expect(m.figures.orders.plan).toBeCloseTo(per * 2 * 3, 6);
    expect(m.setups).toEqual([{ name: "New", from: "2026-11-01", to: "2026-11-03" }]);
  });
  it("days still ahead are not planned for", () => {
    expect(buildResults(input({ today: "2026-11-02" })).figures.orders.plan).toBeCloseTo(per * 2, 6);
  });
});

describe("products", () => {
  it("are listed by revenue, each beside its plan; one the plan lacks is named", () => {
    const m = buildResults(input({
      facts: facts({
        lines: [line("2026-11-01", a.name), line("2026-11-01", b.name, { revenue: 5000, cogs: 900 }), line("2026-11-01", "Not planned", { revenue: 10, cogs: 1 })],
        orders: [order("2026-11-01", { net: 6010, productNet: 6010 })],
      }),
    }));
    expect(m.products.filter((p) => p.orders > 0).map((p) => p.name)).toEqual([b.name, a.name, "Not planned"]);
    expect(m.products[0]!.planOrders).toBeGreaterThan(0);
    expect(m.notInPlan).toEqual(["Not planned"]);
    // The mix reads the same rows: the plan's products, then what sold outside it as one line.
    expect(m.mix.revenue.lines.map((l) => l.name).slice(0, 2)).toEqual([b.name, a.name]);
    expect(m.mix.revenue.outside!.lines.map((l) => l.name)).toEqual(["Not planned"]);
    expect(m.mix.revenue.outside!.share).toBeCloseTo(10 / 6010, 9);
    expect(m.mix.orders.planTotal).toBeCloseTo(m.figures.orders.plan!, 6);
    expect(m.mix.revenue.planTotal).toBeCloseTo(m.figures.netRevenue.plan!, 6);
    // Ads by revenue: every product carries the same share.
    const [x, y] = m.products;
    expect(x!.margin.ads).toBeCloseTo(y!.margin.ads!, 9);
  });
  it("an uncosted unit withholds CML and names the product", () => {
    const m = buildResults(input({ facts: facts({ lines: facts().lines.map((l, i) => (i === 0 ? { ...l, uncostedUnits: 2 } : l)) }) }));
    expect(m.withheld).toMatchObject({ units: 2, products: [a.name] });
    expect([m.figures.cml.value, m.figures.cmlPct.value]).toEqual([null, null]);
    expect(m.figures.netRevenue.value).toBeCloseTo(3000, 6);
  });
});

it("the days add up to the range, plan included", () => {
  const m = buildResults(input());
  const t = sumDays(m.days);
  expect(t.orders).toBe(30);
  expect(t.netRevenue).toBeCloseTo(m.figures.netRevenue.value!, 6);
  expect(t.judged!.cml).toBeCloseTo(m.figures.cml.value!, 6);
});

describe("needsAdjusting", () => {
  it("is the planned product furthest below its plan in SAR", () => {
    const m = buildResults(input());
    const below = m.products.filter((p) => p.planOrders !== null);
    expect(below.length).toBeGreaterThan(1);
    expect(m.needsAdjusting).not.toBeNull();
    // Nothing of `b` sold, so the whole of its planned CML is missing.
    expect(m.needsAdjusting!.gap).toBeLessThan(0);
    expect(below.map((p) => p.key)).toContain(m.needsAdjusting!.key);
  });
  it("is empty while CML is withheld, and when every product beats its plan", () => {
    const uncosted = facts({ lines: [line("2026-11-01", a.name, { uncostedUnits: 1 })] });
    expect(buildResults(input({ facts: uncosted })).needsAdjusting).toBeNull();
    const rich = facts({
      lines: data.products.map((p) => line("2026-11-01", p.name, { revenue: 1e7 })),
      orders: [order("2026-11-01", { net: 1e7 * data.products.length, productNet: 1e7 * data.products.length })],
    });
    expect(buildResults(input({ facts: rich })).needsAdjusting).toBeNull();
  });
});
