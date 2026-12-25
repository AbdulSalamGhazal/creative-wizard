import { describe, expect, it } from "vitest";
import { sampleVersionData } from "../engine/sample";
import { evaluateOffer } from "../engine/evaluate";
import type { Plan, VersionData } from "../engine/types";
import { computeActual as compute, dailyCml, daysInRange, daysWithoutAds, eachDay, listPriceInclVat, matchPlanProduct, openDays, withoutDays } from "./engine";
import type { ActualFacts, LineFact, OrderFact } from "./facts";
import { plannedOver, setupByDay } from "./planned";

const data = sampleVersionData();
const ultra = data.products[0]!; // "Urjwan Watch Ultra 3", list 350; offers 15% off · B2G1 · B1G1 50%
const fifteen = ultra.offers[0]!;
const plan = data.plans.find((p) => p.id === data.activePlanId)!;

/** The range held to ONE plan on every day, as a brand whose setup never changed. */
const computeActual = (f: ActualFacts, version: VersionData, p: Plan | null) =>
  compute(
    f,
    version,
    p && plannedOver(eachDay(f.from, f.to).map((day) => ({ day, data: { ...version, plans: [p], activePlanId: p.id } })), version),
  );

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

function line(p: Partial<LineFact>): LineFact {
  return {
    productKey: "S005-Black",
    name: ultra.name,
    storeProductId: "store-ultra",
    storeProductName: ultra.name,
    quantity: 1,
    bracket: 0,
    paidInclVat: 0,
    day: "2026-11-01",
    outcome: "delivered",
    paymentMethod: "mada",
    lines: 10,
    units: 10,
    revenue: 2500,
    cogs: 900,
    uncostedUnits: 0,
    ...p,
  };
}
function order(p: Partial<OrderFact>): OrderFact {
  return {
    day: "2026-11-01",
    outcome: "delivered",
    paymentMethod: "mada",
    orders: 10,
    totalInclVat: 3000,
    vat: 391.3,
    net: 2608.7,
    productNet: 2500,
    feesNet: 108.7,
    ordersWithoutLines: 0,
    netWithoutLines: 0,
    ...p,
  };
}

/**
 * Ten delivered, four open COD, six lost on ONE order day — one product, one
 * Library product of the same name. At the sample's 85% the day expects 3 of
 * its 20 orders to fail and has already lost 6: its open orders count in full.
 */
function facts(over: Partial<ActualFacts> = {}): ActualFacts {
  return {
    from: "2026-11-01",
    to: "2026-11-10",
    lines: [
      line({}),
      line({ outcome: "open", paymentMethod: "cod", lines: 4, units: 4, revenue: 1000, cogs: 360 }),
      line({ outcome: "lost", paymentMethod: "cod", lines: 6, units: 6, revenue: 1500, cogs: 540 }),
    ],
    orders: [
      order({}),
      order({ outcome: "open", paymentMethod: "cod", orders: 4, totalInclVat: 1200, vat: 156.52, net: 1043.48, productNet: 1000, feesNet: 43.48 }),
      order({ outcome: "lost", paymentMethod: "cod", orders: 6, totalInclVat: 1800, vat: 234.78, net: 1565.22, productNet: 1500, feesNet: 65.22 }),
    ],
    adShareMode: "ads",
    adSpend: [{ productId: "lib-ultra", productName: ultra.name, day: "2026-11-01", spendUsd: 200 }],
    extraCosts: [],
    adLinks: [],
    planLinks: [],
    ...over,
  };
}

const rowsFoot = (x: ReturnType<typeof computeActual>) =>
  x.products.reduce((s, p) => s + p.cml, 0) + x.fees + x.withoutProductsNet - x.adsNotTiedSpend;

describe("actual CML — real money, nothing mapped", () => {
  const r = computeActual(facts(), data, plan);

  it("counts lost orders for nothing; a day already past the rate counts its open orders in full", () => {
    expect(r.deliveryRate).toBe(0.85);
    close(r.openExpectedNet, 1043.48);
    close(r.netRevenue, 2608.7 + 1043.48);
    close(r.cogs, 900 + 360);
    expect(r.counts).toEqual({ delivered: 10, open: 4, lost: 6, uploaded: 0, all: 20 });
    expect(r.open).toEqual([expect.objectContaining({ day: "2026-11-01", placed: 20, lost: 6, open: 4, projectedFail: 0, factor: 1 })]);
  });

  it("a day short of its losses takes only the gap from its open orders, revenue and COGS alike", () => {
    // 100 orders at 80%: 40 delivered, 13 lost, 47 open → 20 expected to fail, 7 still to come.
    const at80 = { ...data, settings: { ...data.settings, deliveryRate: 0.8 } };
    const x = computeActual(
      facts({
        lines: [
          line({ lines: 40, units: 40, revenue: 8000, cogs: 2000 }),
          line({ outcome: "lost", lines: 13, units: 13, revenue: 2600, cogs: 650 }),
          line({ outcome: "open", lines: 47, units: 47, revenue: 9400, cogs: 2350 }),
        ],
        orders: [
          order({ orders: 40, net: 8000, productNet: 8000, feesNet: 0 }),
          order({ outcome: "lost", orders: 13, net: 2600, productNet: 2600, feesNet: 0 }),
          order({ outcome: "open", orders: 47, net: 9400, productNet: 9400, feesNet: 0 }),
        ],
      }),
      at80,
      null,
    );
    close(x.open[0]!.projectedFail, 7);
    close(x.open[0]!.factor, 40 / 47);
    close(x.openExpectedNet, 8000);
    close(x.netRevenue, 16000);
    close(x.cogs, 2000 + 2350 * (40 / 47));
    close(x.products[0]!.delivered, 80); // 40 delivered + 47 × 40/47: the day lands on its 80%
  });

  it("CML = net revenue − COGS − ad spend, ad spend at the version's rate", () => {
    close(r.adSpend, 200 * data.settings.usdToSar);
    close(r.cml, r.netRevenue - r.cogs - r.adSpend);
    close(r.settledCml + r.expectedCml, r.cml);
    close(r.settledCml, 2608.7 - 900 - r.adSpend);
  });

  it("the CML is the same whatever the names — no match, no plan, no product changes it", () => {
    const renamed = facts({
      lines: facts().lines.map((l) => ({ ...l, name: "Something else", storeProductId: null, storeProductName: null })),
      adSpend: [{ productId: "x", productName: "Unrelated", day: "2026-11-01", spendUsd: 200 }],
    });
    const blank = { ...data, products: [], plans: [] };
    close(computeActual(renamed, data, plan).cml, r.cml);
    close(computeActual(renamed, blank, null).cml, r.cml);
  });

  it("the waterfall foots: store total − VAT − lost − open expected to fail = net revenue", () => {
    close(r.storeTotalInclVat - r.vat - r.lostNet - r.openFailNet, r.netRevenue, 1e-6);
  });

  it("the rows foot to CML: products + fees + orders without products − ads tied to no product", () => {
    close(rowsFoot(r), r.cml);
    const other = computeActual(
      facts({
        lines: [...facts().lines, line({ productKey: "G999", name: "Earbuds", storeProductId: null, storeProductName: null, lines: 2, units: 2, revenue: 300, cogs: 100 })],
        orders: [...facts().orders, order({ orders: 2, totalInclVat: 345, vat: 45, net: 300, productNet: 300, feesNet: 0 })],
        adSpend: [...facts().adSpend, { productId: "lib-other", productName: "Other", day: "2026-11-01", spendUsd: 10 }],
      }),
      data,
      plan,
    );
    close(rowsFoot(other), other.cml);
    expect(other.adsNotTied.map((a) => a.productName)).toEqual(["Other"]);
  });

  it("a product is the user's: every SKU attached to it folds in; an Unassigned SKU stands alone", () => {
    const x = computeActual(
      facts({
        lines: [
          line({ productKey: "Urjwan-S005-Black", name: "ساعة أرجوان ألترا 3" }),
          line({ productKey: "Urjwan-S005-Silver", name: "a renamed Salla title", lines: 5, units: 5, revenue: 1250, cogs: 450 }),
          line({ productKey: "Urjwan-P005", name: "ساعة أرجوان ألترا 3", storeProductId: null, storeProductName: null, lines: 1, units: 1, revenue: 300, cogs: 100 }),
        ],
      }),
      data,
      plan,
    );
    expect(x.products).toHaveLength(2);
    expect(x.products[0]!.skus).toEqual(["Urjwan-S005-Black", "Urjwan-S005-Silver"]);
    expect(x.products[0]!.placed).toBe(15);
    expect(x.products[0]!.name).toBe(ultra.name); // the product's own name, not the Salla titles
    expect(x.products[0]!.unassigned).toBe(false);
    expect(x.products[1]).toMatchObject({ skus: ["Urjwan-P005"], unassigned: true });
  });

  it("reads what each product sold as: full price, a discount bracket, 2+ units; tiny brackets fold", () => {
    const x = computeActual(
      facts({
        lines: [
          line({ lines: 60, units: 60 }),
          line({ bracket: 5, lines: 25, units: 25 }),
          line({ bracket: 10, lines: 8, units: 8 }),
          line({ bracket: 25, lines: 2, units: 2 }), // 2% of the product's orders: folds
          line({ quantity: 2, bracket: 10, lines: 5, units: 10 }), // 2 units, whatever the discount
        ],
      }),
      { ...data, plans: [] },
      null,
    );
    const b = x.products[0]!.buckets;
    expect(b.map((y) => y.label)).toEqual(["Full price", "About 5% off", "About 10% off", "2+ units", "Other discounts"]);
    expect(b.map((y) => y.placed)).toEqual([60, 25, 8, 5, 2]);
    close(b.reduce((s, y) => s + y.share, 0), 1);
    expect(b.every((y) => y.planShare === null)).toBe(true);
  });

  it("sets the plan's share beside each bucket, for the Pricing product the name matches", () => {
    const onePlan: Plan = { ...plan, ordersPerDay: 10, productShare: { [ultra.id]: 1 }, offerShare: { [fifteen.id]: 3, [ultra.offers[1]!.id]: 1 } };
    const x = computeActual(facts({ lines: [line({ bracket: 15 })] }), data, onePlan);
    const p = x.products[0]!;
    expect(p.planProduct?.id).toBe(ultra.id);
    // 15% off → "About 15% off" (75% of the plan); B2G1 is 3 units → "2+ units" (25%), sold 0.
    expect(p.buckets.map((y) => [y.label, y.share, y.planShare])).toEqual([
      ["About 15% off", 1, 0.75],
      ["2+ units", 0, 0.25],
    ]);
  });

  it("matches a Pricing product by name, or by the SKU in its SKU field (or the colours' common start)", () => {
    const named = { ...ultra, name: "Ultra 3", sku: "Urjwan-S005" };
    expect(matchPlanProduct("ساعة أرجوان ألترا 3", ["Urjwan-S005-Black"], [named])?.id).toBe(ultra.id);
    expect(matchPlanProduct("ultra 3", [], [named])?.id).toBe(ultra.id);
    expect(matchPlanProduct("Ultra 3 Pro", ["Urjwan-S007-Black"], [named])).toBeNull();
  });

  it("ad spend goes to the product of the same name; the rest is its own row, still in the total", () => {
    const x = computeActual(facts({ adSpend: [{ productId: "a", productName: ultra.name, day: "2026-11-01", spendUsd: 100 }, { productId: "b", productName: "Rose Toner", day: "2026-11-01", spendUsd: 50 }] }), data, plan);
    close(x.products[0]!.adSpend, 100 * data.settings.usdToSar);
    expect(x.adsNotTied.map((a) => a.productName)).toEqual(["Rose Toner"]);
    close(x.adSpend, 150 * data.settings.usdToSar);
  });

  it("\"Ads from\": a linked Library product's spend goes to its product, shared ones split by net revenue", () => {
    const fx = data.settings.usdToSar;
    const x = computeActual(
      facts({
        // The default ten delivered lines split 1875 / 625 between two products, so lines still foot to the orders.
        lines: [
          line({ revenue: 1875, lines: 7, units: 7, cogs: 630 }),
          line({ productKey: "G11", name: "Gen 11", storeProductId: "store-g11", storeProductName: "Gen 11", lines: 3, units: 3, revenue: 625, cogs: 270 }),
          ...facts().lines.slice(1),
        ],
        adSpend: [
          { productId: "lib-ultra-en", productName: "Ultra 3", day: "2026-11-01", spendUsd: 100 },
          { productId: "lib-collection", productName: "Collection", day: "2026-11-01", spendUsd: 40 },
          { productId: "lib-new", productName: "Not sold yet", day: "2026-11-01", spendUsd: 10 },
          { productId: "lib-loose", productName: "Nothing like it", day: "2026-11-01", spendUsd: 5 },
        ],
        adLinks: [
          { libraryProductId: "lib-ultra-en", storeProductId: "store-ultra", storeProductName: ultra.name, sharePct: null },
          { libraryProductId: "lib-collection", storeProductId: "store-ultra", storeProductName: ultra.name, sharePct: null },
          { libraryProductId: "lib-collection", storeProductId: "store-g11", storeProductName: "Gen 11", sharePct: null },
          { libraryProductId: "lib-new", storeProductId: "store-later", storeProductName: "Launching", sharePct: null },
        ],
      }),
      data,
      plan,
    );
    const by = (k: string) => x.products.find((p) => p.key === k)!;
    // Ultra: its own 100 + Collection's 40 by net revenue; Gen 11: the rest of Collection.
    const u = by("store-ultra").revenue;
    const g = by("store-g11").revenue;
    close(u, 1875 + 1000); // its day is past the rate: the open COD line counts in full
    close(by("store-ultra").adSpend, (100 + (40 * u) / (u + g)) * fx);
    close(by("store-g11").adSpend, ((40 * g) / (u + g)) * fx);
    // A linked product that sold nothing carries its spend as a row of its own.
    expect(by("store-later")).toMatchObject({ name: "Launching", placed: 0, skus: [] });
    close(by("store-later").cml, -10 * fx);
    expect(x.adsNotTied.map((a) => a.productName)).toEqual(["Nothing like it"]);
    close(rowsFoot(x), x.cml);
    close(x.adSpend, 155 * fx);
  });

  it("withholds CML while a delivered or open unit has no cost — a lost one doesn't matter", () => {
    const lostOnly = computeActual(facts({ lines: [line({}), line({ outcome: "lost", paymentMethod: "cod", uncostedUnits: 3, cogs: 0 })] }), data, plan);
    expect(lostOnly.complete).toBe(true);
    const open = computeActual(facts({ lines: [line({ uncostedUnits: 2 })] }), data, plan);
    expect(open.complete).toBe(false);
    expect(open.uncostedProducts).toEqual([ultra.name]);
    expect(open.bridge).toBeNull();
    expect(open.bridgeUnavailable).toBe("incomplete");
  });

  it("an uploaded order (no status) is open on its day, on its own waterfall step", () => {
    const x = computeActual(
      facts({ orders: [...facts().orders, order({ day: "2026-11-02", outcome: "uploaded", paymentMethod: "not reported", orders: 5, net: 1000, totalInclVat: 1150, vat: 150, productNet: 0, feesNet: 0, ordersWithoutLines: 5, netWithoutLines: 1000 })] }),
      data,
      plan,
    );
    // Nov 2: five orders, none closed → 15% of them expected to fail.
    close(x.uploadedExpectedNet, 1000 * 0.85);
    expect(x.counts.uploaded).toBe(5);
    expect(x.open.map((o) => o.day)).toEqual(["2026-11-02", "2026-11-01"]);
    close(x.storeTotalInclVat - x.vat - x.lostNet - x.openFailNet - x.uploadedFailNet, x.netRevenue);
    expect(x.complete).toBe(false);
  });
});

describe("plan and actual", () => {
  it("the side by side is the plan over the same days", () => {
    const r = computeActual(facts(), data, plan);
    const p = r.plan!;
    close(p.placed, plan.ordersPerDay * daysInRange("2026-11-01", "2026-11-10"), 1e-6);
    close(p.cml, p.netRevenue - p.cogs - p.adSpend);
    expect(computeActual(facts(), data, null).plan).toBeNull();
  });

  it("the bridge adds up to the gap exactly", () => {
    const r = computeActual(facts({ lines: facts().lines.map((l) => ({ ...l, bracket: 15 })) }), data, plan);
    const steps = r.bridge!;
    const sum = steps.filter((s) => s.key !== "plan" && s.key !== "actual").reduce((s, x) => s + x.value, steps[0]!.value);
    close(sum, r.cml, 1e-6);
    expect(steps.at(-1)).toEqual({ key: "actual", value: r.cml });
  });

  it("an actual that IS the plan has zero steps", () => {
    const onePlan: Plan = { ...plan, ordersPerDay: 2, productShare: { [ultra.id]: 1 }, offerShare: { [fifteen.id]: 1 } };
    const e = evaluateOffer(ultra, fifteen, data.settings);
    const placed = 2 * 10; // 20 placed; the sample's 85% delivers 17, loses 3
    const delivered = placed * e.deliveryRate;
    const lost = placed - delivered;
    expect(delivered).toBe(17);
    const x = computeActual(
      {
        from: "2026-11-01",
        to: "2026-11-10",
        lines: [
          line({ bracket: 15, lines: delivered, units: delivered, revenue: delivered * e.netRevenue, cogs: delivered * e.cogs }),
          line({ bracket: 15, outcome: "lost", lines: lost, units: lost, revenue: lost * e.netRevenue, cogs: lost * e.cogs }),
        ],
        orders: [
          order({ orders: delivered, net: delivered * e.netRevenue, productNet: delivered * e.netRevenue, feesNet: 0 }),
          order({ outcome: "lost", orders: lost, net: lost * e.netRevenue, productNet: lost * e.netRevenue, feesNet: 0 }),
        ],
        adSpend: [{ productId: "lib-ultra", productName: ultra.name, day: "2026-11-01", spendUsd: (placed * e.adSpend) / data.settings.usdToSar }],
        extraCosts: [],
        adLinks: [],
        adShareMode: "ads",
        planLinks: [],
      },
      data,
      onePlan,
    );
    const by = Object.fromEntries(x.bridge!.map((s) => [s.key, s.value]));
    for (const k of ["volume", "mix", "price", "cogs", "ads", "notInPlan"]) close(by[k]!, 0, 1e-6);
    close(x.plan!.cml, x.cml, 1e-6);
  });

  it("is unavailable without a plan, or when no product sold matches one", () => {
    expect(computeActual(facts(), data, null).bridgeUnavailable).toBe("no-plan");
    const x = computeActual(facts({ lines: facts().lines.map((l) => ({ ...l, storeProductName: "Nothing like it" })) }), data, plan);
    expect(x.bridgeUnavailable).toBe("no-matched-orders");
  });
});

describe("open orders: each order day held to the brand's rate (2026-12-05)", () => {
  /** One day's orders: delivered, lost, open (counts), every order 200 SAR net. */
  const day = (d: string, delivered: number, lost: number, open: number, net = 200) =>
    [
      order({ day: d, orders: delivered, net: delivered * net }),
      order({ day: d, outcome: "lost", orders: lost, net: lost * net }),
      order({ day: d, outcome: "open", orders: open, net: open * net }),
    ].filter((o) => o.orders > 0);
  const one = (orders: ReturnType<typeof day>, rate = 0.8) => openDays(orders, rate).values().next().value!;

  it("the user's rows: only the gap to the rate is taken from the open orders", () => {
    expect(one(day("2026-11-01", 40, 13, 47))).toMatchObject({ placed: 100, open: 47 });
    close(one(day("2026-11-01", 40, 13, 47)).projectedFail, 7);
    close(one(day("2026-11-01", 40, 13, 47)).factor, 40 / 47);
    // Already worse than the rate: nothing more is projected.
    expect(one(day("2026-11-01", 45, 25, 30))).toMatchObject({ projectedFail: 0, factor: 1 });
    // Nothing known yet: the open orders count at the rate itself.
    close(one(day("2026-11-01", 0, 0, 100)).factor, 0.8);
  });

  it("the same day as it ages stays on the rate until it closes", () => {
    for (const [d, l, o] of [[0, 0, 100], [20, 6, 74], [40, 13, 47]] as const) {
      const x = one(day("2026-11-01", d, l, o));
      close(d + x.open * x.factor, 80);
    }
    const closed = one(day("2026-11-01", 82, 18, 0));
    expect(closed).toMatchObject({ open: 0, projectedFail: 0, factor: 1 });
  });

  it("no floor: a nearly closed day that beat the rate can count its last open orders at nothing", () => {
    expect(one(day("2026-11-01", 90, 5, 5))).toMatchObject({ projectedFail: 5, factor: 0 });
  });

  it("counts orders, not money: one huge cancelled order is one lost order", () => {
    const small = one([...day("2026-11-01", 40, 12, 47), order({ outcome: "lost", orders: 1, net: 200 })]);
    const huge = one([...day("2026-11-01", 40, 12, 47), order({ outcome: "lost", orders: 1, net: 30_000 })]);
    expect(huge.factor).toBe(small.factor);
  });

  it("each day stands alone: a closed day's surplus never moves another day's open orders", () => {
    const days = openDays([...day("2026-11-01", 85, 15, 0), ...day("2026-11-02", 0, 0, 100)], 0.8);
    close(days.get("2026-11-02")!.factor, 0.8);
    const x = computeActual(
      facts({ lines: [], orders: [...day("2026-11-01", 85, 15, 0), ...day("2026-11-02", 0, 0, 100)] }),
      { ...data, settings: { ...data.settings, deliveryRate: 0.8 } },
      null,
    );
    expect(x.open.map((o) => o.day)).toEqual(["2026-11-02"]);
    close(x.openExpectedNet, 100 * 200 * 0.8);
  });
  it("counts days inclusively", () => {
    expect(daysInRange("2026-11-01", "2026-11-26")).toBe(26);
    expect(daysInRange("2026-11-01", "2026-11-01")).toBe(1);
  });
});

describe("by day", () => {
  const two = facts({
    lines: [...facts().lines, line({ day: "2026-11-03", lines: 5, units: 5, revenue: 1250, cogs: 450 })],
    orders: [...facts().orders, order({ day: "2026-11-03", orders: 5, totalInclVat: 1500, vat: 195.65, net: 1304.35, productNet: 1250, feesNet: 54.35 })],
    adSpend: [...facts().adSpend, { productId: "lib-ultra", productName: ultra.name, day: "2026-11-05", spendUsd: 30 }],
  });
  const range = computeActual(two, data, plan);
  const days = dailyCml(two, data, range);

  it("has every day of the range, empty ones too", () => {
    expect(days.map((d) => d.day)).toEqual(eachDay("2026-11-01", "2026-11-10"));
    expect(days[1]!.placed).toBe(0);
  });

  it("the days add up to the range: CML, revenue, COGS and ads", () => {
    for (const k of ["cml", "netRevenue", "cogs", "adSpend"] as const) close(days.reduce((s, d) => s + d[k], 0), range[k]);
  });

  it("spend on one Library product over several days is one not-tied row", () => {
    const x = computeActual(
      facts({
        adSpend: [
          { productId: "lib-x", productName: "Nothing like it", day: "2026-11-01", spendUsd: 10 },
          { productId: "lib-x", productName: "Nothing like it", day: "2026-11-02", spendUsd: 5 },
        ],
      }),
      data,
      plan,
    );
    expect(x.adsNotTied).toHaveLength(1);
    close(x.adsNotTied[0]!.spend, 15 * data.settings.usdToSar);
  });

  it("a day with ad spend and no orders is a loss of that spend", () => {
    const d5 = days.find((d) => d.day === "2026-11-05")!;
    close(d5.cml, -30 * data.settings.usdToSar);
  });

  it("a linked product's days add up to its range row (shared spend splits by the range's revenue)", () => {
    const linked = facts({
      lines: [...facts().lines, line({ day: "2026-11-04", productKey: "G1", name: "Gen", storeProductId: "store-gen", storeProductName: "Gen", lines: 2, units: 2, revenue: 400, cogs: 100 })],
      orders: [...facts().orders, order({ day: "2026-11-04", orders: 2, totalInclVat: 460, vat: 60, net: 400, productNet: 400, feesNet: 0 })],
      adSpend: [{ productId: "lib-coll", productName: "Collection", day: "2026-11-02", spendUsd: 100 }],
      adLinks: [
        { libraryProductId: "lib-coll", storeProductId: "store-ultra", storeProductName: ultra.name, sharePct: null },
        { libraryProductId: "lib-coll", storeProductId: "store-gen", storeProductName: "Gen", sharePct: null },
      ],
    });
    const r = computeActual(linked, data, plan);
    const ds = dailyCml(linked, data, r);
    for (const p of r.products) close(ds.reduce((s, d) => s + (d.byProduct[p.key]?.cml ?? 0), 0), p.cml);
  });

  it("a NAME-tied product keeps its spend on a day it sold nothing (audit, 2026-12-05)", () => {
    // `two`'s 11-05 spend is on a day Ultra sold nothing: it was "not tied" that day.
    const d5 = days.find((d) => d.day === "2026-11-05")!;
    close(d5.byProduct["store-ultra"]!.cml, -30 * data.settings.usdToSar);
    expect(range.adsNotTied).toEqual([]);
    for (const p of range.products) close(days.reduce((s, d) => s + (d.byProduct[p.key]?.cml ?? 0), 0), p.cml);
  });
});

describe("ad spend tied by name (audit, 2026-12-05)", () => {
  /** Two store products, neither named like the Library product, both counting toward Ultra. */
  const twoUnderUltra = facts({
    lines: [
      line({ name: "Ultra Gift Box", storeProductName: "Ultra Gift Box", revenue: 3000 }),
      line({ productKey: "G2", storeProductId: "store-ultra-2", name: "Ultra Duo", storeProductName: "Ultra Duo", revenue: 1000 }),
    ],
    planLinks: [
      { storeProductId: "store-ultra", planProductId: ultra.id },
      { storeProductId: "store-ultra-2", planProductId: ultra.id },
    ],
  });

  it("with no store product of its name, splits across the ones its Pricing product holds, by net revenue", () => {
    const x = computeActual(twoUnderUltra, data, plan);
    const sar = 200 * data.settings.usdToSar;
    close(x.products.find((p) => p.key === "store-ultra")!.adSpend, sar * 0.75);
    close(x.products.find((p) => p.key === "store-ultra-2")!.adSpend, sar * 0.25);
    expect(x.adsNotTied).toEqual([]);
  });

  it("a store product of the same name still takes it all", () => {
    const x = computeActual(
      facts({ lines: [...twoUnderUltra.lines, line({ productKey: "G3", storeProductId: "store-exact" })], planLinks: twoUnderUltra.planLinks }),
      data,
      plan,
    );
    close(x.products.find((p) => p.key === "store-exact")!.adSpend, 200 * data.settings.usdToSar);
    expect(x.products.find((p) => p.key === "store-ultra")!.adSpend).toBe(0);
  });
});

describe("a linked product that sold nothing (audit, 2026-12-05)", () => {
  it("keeps its spend in plan vs actual through its Plan product", () => {
    const x = computeActual(
      facts({
        adSpend: [{ productId: "lib-coll", productName: "Collection", day: "2026-11-02", spendUsd: 100 }],
        adLinks: [{ libraryProductId: "lib-coll", storeProductId: "store-quiet", storeProductName: "Quiet", sharePct: null }],
        planLinks: [{ storeProductId: "store-quiet", planProductId: ultra.id }],
      }),
      data,
      plan,
    );
    const quiet = x.products.find((p) => p.key === "store-quiet")!;
    expect(quiet.planProduct?.id).toBe(ultra.id);
    close(x.planCompare.find((r) => r.id === ultra.id)!.actual.adSpend, 100 * data.settings.usdToSar);
  });
});

describe("plan product link and plan vs actual", () => {
  it("a store product counts toward the Pricing product its link names, whatever its name", () => {
    const other = data.products[1]!;
    const x = computeActual(
      facts({
        lines: facts().lines.map((l) => ({ ...l, name: "Nothing like it", storeProductName: "Nothing like it" })),
        planLinks: [{ storeProductId: "store-ultra", planProductId: other.id }],
      }),
      data,
      plan,
    );
    expect(x.products[0]!.planProduct?.id).toBe(other.id);
    expect(x.planCompare.find((r) => r.id === other.id)!.storeProducts.map((p) => p.name)).toEqual(["Nothing like it"]);
  });

  it("a link to a product the version lacks falls back to the name", () => {
    const x = computeActual(facts({ planLinks: [{ storeProductId: "store-ultra", planProductId: "gone" }] }), data, plan);
    expect(x.products[0]!.planProduct?.id).toBe(ultra.id);
  });

  it("the per-product plan adds up to the plan side; the actual to the matched products", () => {
    const x = computeActual(facts(), data, plan);
    close(x.planCompare.reduce((s, r) => s + r.plan.placed, 0), x.plan!.placed);
    close(x.planCompare.reduce((s, r) => s + r.plan.cml, 0), x.plan!.cml);
    const u = x.planCompare.find((r) => r.id === ultra.id)!;
    close(u.actual.placed, 20);
    close(u.buckets.reduce((s, b) => s + b.planPlaced, 0), u.plan.placed);
    close(u.buckets.reduce((s, b) => s + b.actualPlaced, 0), u.actual.placed);
    expect(computeActual(facts(), data, null).planCompare).toEqual([]);
  });
});

describe("percent first (2026-12-05)", () => {
  it("a planned product's sale is bracketed against its Pricing list price, VAT included, not Salla's", () => {
    const list = listPriceInclVat(ultra, data.settings);
    // Salla's "was" price read it as 15% off; it was paid the full list price.
    const x = computeActual(facts({ lines: [line({ bracket: 15, paidInclVat: Math.round(list) })] }), data, plan);
    expect(x.products[0]!.buckets.find((b) => b.placed > 0)!.key).toBe("full");
    const y = computeActual(facts({ lines: [line({ bracket: 0, paidInclVat: Math.round(list * 0.9) })] }), data, plan);
    expect(y.products[0]!.buckets.find((b) => b.placed > 0)!.key).toBe("d10");
    // Unknown paid price: Salla's bracket stands.
    const z = computeActual(facts({ lines: [line({ bracket: 20, paidInclVat: 0 })] }), data, plan);
    expect(z.products[0]!.buckets.find((b) => b.placed > 0)!.key).toBe("d20");
  });

  it("margins are shares of net revenue that add up to one", () => {
    const x = computeActual(facts(), data, plan);
    const p = x.products[0]!;
    close(p.margin.cml! + p.margin.cogs! + p.margin.ads!, 1);
    close(p.margin.cml!, p.cml / p.revenue);
  });

  it("plan vs actual: pace and shares, biggest net revenue first", () => {
    const x = computeActual(facts(), data, plan);
    close(x.planCompare.reduce((s, r) => s + r.planShare, 0), 1);
    for (const r of x.planCompare) if (r.pace !== null) close(r.pace, r.actual.placed / r.plan.placed - 1);
    expect(x.planCompare[0]!.id).toBe(ultra.id);
  });

  it("days without ads: a range with spend marks the days that have none, and margins can leave them out", () => {
    const f = facts();
    const missing = daysWithoutAds(f);
    expect(missing).toHaveLength(9);
    expect(missing).not.toContain("2026-11-01");
    expect(daysWithoutAds(facts({ adSpend: [] }))).toEqual([]);
    const days = dailyCml(f, data, computeActual(f, data, plan));
    expect(days.filter((d) => !d.adsUploaded).map((d) => d.day)).toEqual(missing);
    const covered = withoutDays(f, missing);
    expect(covered.lines.every((l) => l.day === "2026-11-01")).toBe(true);
    expect(covered.from).toBe(f.from);
  });
});

describe("margin totals with no net revenue (audit, 2026-12-06)", () => {
  it("are null — shown \"—\" like every product row — never 0%", () => {
    const r = computeActual(facts({ lines: [], orders: [] }), data, plan);
    expect(r.netRevenue).toBe(0);
    expect(r.adSpend).toBeGreaterThan(0);
    expect([r.cmlPct, r.cogsPct, r.adPct]).toEqual([null, null, null]);
  });
});

describe("extra costs (Budget, 2026-12-24)", () => {
  const sar = 100 * data.settings.usdToSar;
  const lines = facts().lines.map((l) => ({ ...l, bracket: 15 }));
  const withCosts = facts({
    lines,
    extraCosts: [
      { id: "c1", name: "Noura story", day: "2026-11-02", spendUsd: 60 },
      { id: "c1", name: "Noura story", day: "2026-11-03", spendUsd: 20 },
      { id: "c2", name: "Partnership ad", day: "2026-11-02", spendUsd: 20 },
    ],
  });
  const before = computeActual(facts({ lines }), data, plan);
  const after = computeActual(withCosts, data, plan);

  it("lower the CML by exactly what they cost, and no product's", () => {
    close(after.extraCosts, sar);
    close(after.cml, before.cml - sar);
    close(after.settledCml, before.settledCml - sar);
    close(after.expectedCml, before.expectedCml);
    expect(after.products.map((p) => p.cml)).toEqual(before.products.map((p) => p.cml));
    expect(after.extraCostRows.map((c) => c.name)).toEqual(["Noura story", "Partnership ad"]);
    close(after.cmlPct! + after.cogsPct! + after.adPct! + after.extraPct!, 1);
  });

  it("the days and the plan bridge still add up", () => {
    const days = dailyCml(withCosts, data, after);
    close(days.reduce((s, d) => s + d.cml, 0), after.cml);
    close(days.find((d) => d.day === "2026-11-02")!.extraCosts, 80 * data.settings.usdToSar);
    const steps = after.bridge!;
    close(steps.find((s) => s.key === "extraCosts")!.value, -sar);
    close(steps.slice(0, -1).reduce((s, x) => s + x.value, 0), after.cml, 1e-6);
    expect(before.bridge!.some((s) => s.key === "extraCosts")).toBe(false);
    close(steps.find((s) => s.key === "notInPlan")!.value, before.bridge!.find((s) => s.key === "notInPlan")!.value, 1e-6);
  });
});

describe("typed ad shares and Pricing's own picks (2026-12-24)", () => {
  const adSpend = [{ productId: "lib-coll", productName: "Collection", day: "2026-11-02", spendUsd: 100 }];
  const typedLinks = [
    { libraryProductId: "lib-coll", storeProductId: "store-ultra", storeProductName: ultra.name, sharePct: 80 },
    { libraryProductId: "lib-coll", storeProductId: "store-gen", storeProductName: "Gen", sharePct: 20 },
  ];

  it("splits by the typed percentages, not by what sold, and says so", () => {
    const f = facts({ adSpend, adLinks: typedLinks });
    const x = computeActual(f, data, plan);
    const sar = 100 * data.settings.usdToSar;
    close(x.products.find((p) => p.key === "store-ultra")!.adSpend, sar * 0.8);
    close(x.products.find((p) => p.key === "store-gen")!.adSpend, sar * 0.2);
    expect(x.adSharing).toHaveLength(1);
    expect(x.adSharing[0]).toMatchObject({ productId: "lib-coll", by: "typed" });
    close(x.adSharing[0]!.parts.reduce((s, p) => s + p.spend, 0), sar);
    // Its days add up to its range row, on the days nothing sold too.
    const ds = dailyCml(f, data, x);
    for (const p of x.products) close(ds.reduce((s, d) => s + (d.byProduct[p.key]?.cml ?? 0), 0), p.cml);
  });

  it("the Pricing product picked from a store product wins over its Plan product link and the name", () => {
    const [a, b] = [data.products[0]!, data.products[1]!];
    const picked = { ...data, products: data.products.map((p) => (p.id === b.id ? { ...p, storeProductId: "store-ultra" } : p)) };
    const x = computeActual(facts({ planLinks: [{ storeProductId: "store-ultra", planProductId: a.id }] }), picked, plan);
    expect(x.products.find((p) => p.key === "store-ultra")!.planProduct?.id).toBe(b.id);
  });
});

describe("ad spend shared by revenue (2026-12-25, the brand's default)", () => {
  const two = facts({
    adShareMode: "revenue",
    lines: [
      line({ day: "2026-11-01", revenue: 3000 }),
      line({ day: "2026-11-02", productKey: "G-1", name: "Gen", storeProductId: "store-gen", storeProductName: "Gen", revenue: 1000, cogs: 100 }),
      line({ day: "2026-11-02", productKey: "L-1", name: "Lost", storeProductId: "store-lost", storeProductName: "Lost", outcome: "lost", revenue: 900 }),
    ],
    orders: [order({ net: 4000, productNet: 4000, feesNet: 0 })],
    // Typed percentages and names say Gen carries all of it: by revenue, nobody asks them.
    adSpend: [
      { productId: "a", productName: "Gen", day: "2026-11-01", spendUsd: 60 },
      { productId: "b", productName: "Nobody's", day: "2026-11-02", spendUsd: 40 },
    ],
    adLinks: [{ libraryProductId: "a", storeProductId: "store-gen", storeProductName: "Gen", sharePct: 100 }],
  });
  const sar = 100 * data.settings.usdToSar;

  it("every product carries the same share of its net revenue, and nothing is left untied", () => {
    const x = computeActual(two, data, plan);
    close(x.products.find((p) => p.key === "store-ultra")!.adSpend, sar * 0.75);
    close(x.products.find((p) => p.key === "store-gen")!.adSpend, sar * 0.25);
    close(x.products.find((p) => p.key === "store-lost")!.adSpend, 0);
    expect(x.adsNotTied).toEqual([]);
    const [u, g] = [x.products.find((p) => p.key === "store-ultra")!, x.products.find((p) => p.key === "store-gen")!];
    close(u.margin.ads!, g.margin.ads!);
  });

  it("leaves the brand's CML exactly as the other way has it, and each product's days add up to its row", () => {
    const x = computeActual(two, data, plan);
    close(x.cml, computeActual({ ...two, adShareMode: "ads" }, data, plan).cml);
    const ds = dailyCml(two, data, x);
    close(ds.reduce((s, d) => s + d.cml, 0), x.cml);
    for (const p of x.products) {
      close(ds.reduce((s, d) => s + (d.byProduct[p.key]?.adSpend ?? 0), 0), p.adSpend);
      close(ds.reduce((s, d) => s + (d.byProduct[p.key]?.cml ?? 0), 0), p.cml);
    }
  });

  it("with nothing sold, the spend belongs to no product and still lowers the CML", () => {
    const x = computeActual(facts({ adShareMode: "revenue", lines: [], orders: [] }), data, plan);
    expect(x.products.every((p) => p.adSpend === 0)).toBe(true);
    close(x.cml, -x.adSpend);
    close(x.adsNotTiedSpend, x.adSpend);
  });
});

describe("the plan of each day's own setup (2026-12-25)", () => {
  const doubled = { ...data, plans: [{ ...plan, ordersPerDay: plan.ordersPerDay * 2 }], activePlanId: plan.id };

  it("a day before the first record is held to the first setup, a later one to the last that started", () => {
    const by = setupByDay(["2026-10-30", "2026-11-01", "2026-11-05", "2026-11-06"], [
      { from: "2026-11-06", name: "Second", data: doubled },
      { from: "2026-11-01", name: "First", data },
    ]);
    expect(by.map((d) => d.name)).toEqual(["First", "First", "First", "Second"]);
  });

  it("days add up across setups", () => {
    const one = plannedOver([{ day: "2026-11-01", data }], data)!;
    const mixed = plannedOver([{ day: "2026-11-01", data }, { day: "2026-11-02", data: doubled }], data)!;
    close(mixed.total.placed, one.total.placed * 3);
    close(mixed.total.cml, one.total.cml * 3);
    close(mixed.cells.reduce((s, c) => s + c.netRevenue, 0), mixed.total.netRevenue);
    close(mixed.byDay.get("2026-11-02")!.cml, one.total.cml * 2);
  });

  it("a product the current setup no longer has keeps its planned row", () => {
    const current = { ...data, products: data.products.slice(1) };
    const p = plannedOver([{ day: "2026-11-01", data }], current)!;
    expect(p.products.map((x) => x.id)).toContain(ultra.id);
  });

  it("a setup whose plan sells nothing plans nothing", () => {
    expect(plannedOver([{ day: "2026-11-01", data: { ...data, plans: [{ ...plan, ordersPerDay: 0 }] } }], data)).toBeNull();
  });
});
