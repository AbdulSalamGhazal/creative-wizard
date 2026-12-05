import { describe, expect, it } from "vitest";
import { sampleVersionData } from "../engine/sample";
import { evaluateOffer } from "../engine/evaluate";
import type { Plan } from "../engine/types";
import { computeActual, dailyCml, daysInRange, daysWithoutAds, eachDay, listPriceInclVat, matchPlanProduct, MIN_CLOSED_FOR_RATE, resolveRates, withoutDays } from "./engine";
import type { ActualFacts, LineFact, OrderFact } from "./facts";

const data = sampleVersionData();
const ultra = data.products[0]!; // "Urjwan Watch Ultra 3", list 350; offers 15% off · B2G1 · B1G1 50%
const fifteen = ultra.offers[0]!;
const plan = data.plans.find((p) => p.id === data.activePlanId)!;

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

/** Ten delivered, four open COD, six lost — one product, one Library product of the same name. */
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
    rates: [
      { paymentMethod: "cod", delivered: 30, lost: 20 },
      { paymentMethod: "mada", delivered: 99, lost: 1 },
    ],
    ratesFrom: "2026-08-12",
    ratesTo: "2026-11-10",
    adSpend: [{ productId: "lib-ultra", productName: ultra.name, day: "2026-11-01", spendUsd: 200 }],
    adLinks: [],
    planLinks: [],
    ...over,
  };
}

const rowsFoot = (x: ReturnType<typeof computeActual>) =>
  x.products.reduce((s, p) => s + p.cml, 0) + x.fees + x.withoutProductsNet - x.adsNotTiedSpend;

describe("actual CML — real money, nothing mapped", () => {
  const r = computeActual(facts(), data, plan);

  it("counts lost orders for nothing and open orders at their payment method's rate", () => {
    // COD: 30 delivered of 50 closed = 60%.
    close(r.openExpectedNet, 1043.48 * 0.6);
    close(r.netRevenue, 2608.7 + 1043.48 * 0.6);
    close(r.cogs, 900 + 360 * 0.6);
    expect(r.counts).toEqual({ delivered: 10, open: 4, lost: 6, uploaded: 0, all: 20 });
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
          { libraryProductId: "lib-ultra-en", storeProductId: "store-ultra", storeProductName: ultra.name },
          { libraryProductId: "lib-collection", storeProductId: "store-ultra", storeProductName: ultra.name },
          { libraryProductId: "lib-collection", storeProductId: "store-g11", storeProductName: "Gen 11" },
          { libraryProductId: "lib-new", storeProductId: "store-later", storeProductName: "Launching" },
        ],
      }),
      data,
      plan,
    );
    const by = (k: string) => x.products.find((p) => p.key === k)!;
    // Ultra: its own 100 + Collection's 40 by net revenue; Gen 11: the rest of Collection.
    const u = by("store-ultra").revenue;
    const g = by("store-g11").revenue;
    close(u, 1875 + 1000 * 0.6); // its open COD line counts at 60%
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

  it("an uploaded order (no status) counts at the brand's rate, apart from the open orders", () => {
    const x = computeActual(
      facts({ orders: [...facts().orders, order({ outcome: "uploaded", paymentMethod: "not reported", orders: 5, net: 1000, totalInclVat: 1150, vat: 150, productNet: 0, feesNet: 0, ordersWithoutLines: 5, netWithoutLines: 1000 })] }),
      data,
      plan,
    );
    // Brand: (30 + 99) delivered of 150 closed.
    close(x.uploadedExpectedNet, 1000 * (129 / 150));
    expect(x.counts.uploaded).toBe(5);
    expect(x.open.map((o) => o.paymentMethod)).toEqual(["cod"]);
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
        rates: [],
        ratesFrom: "2026-08-12",
        ratesTo: "2026-11-10",
        adSpend: [{ productId: "lib-ultra", productName: ultra.name, day: "2026-11-01", spendUsd: (placed * e.adSpend) / data.settings.usdToSar }],
        adLinks: [],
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

describe("delivery rates", () => {
  it("falls back from method to brand to the version setting", () => {
    const few = MIN_CLOSED_FOR_RATE - 1;
    const { rateOf } = resolveRates(
      [
        { paymentMethod: "cod", delivered: 40, lost: 10 },
        { paymentMethod: "stc_pay", delivered: few, lost: 0 },
      ],
      0.85,
    );
    expect(rateOf("cod")).toMatchObject({ rate: 0.8, source: "method" });
    expect(rateOf("stc_pay").source).toBe("brand");
    expect(resolveRates([], 0.85).rateOf("cod")).toMatchObject({ rate: 0.85, source: "version" });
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
        { libraryProductId: "lib-coll", storeProductId: "store-ultra", storeProductName: ultra.name },
        { libraryProductId: "lib-coll", storeProductId: "store-gen", storeProductName: "Gen" },
      ],
    });
    const r = computeActual(linked, data, plan);
    const ds = dailyCml(linked, data, r);
    for (const p of r.products) close(ds.reduce((s, d) => s + (d.byProduct[p.key]?.cml ?? 0), 0), p.cml);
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
    expect(x.planCompare.find((r) => r.id === other.id)!.storeProducts).toEqual(["Nothing like it"]);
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

  it("plan vs actual: pace, shares, and the product furthest behind its orders", () => {
    const x = computeActual(facts(), data, plan);
    close(x.planCompare.reduce((s, r) => s + r.planShare, 0), 1);
    for (const r of x.planCompare) if (r.pace !== null) close(r.pace, r.actual.placed / r.plan.placed - 1);
    const paces = x.planCompare.filter((r) => r.pace !== null).map((r) => r.pace!);
    expect(x.planCompare[0]!.pace).toBe(Math.min(...paces));
    expect(x.needsAdjusting).toBe(Math.min(...paces) < 0 ? x.planCompare[0]!.id : null);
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
