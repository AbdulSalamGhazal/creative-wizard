import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));

import { sql } from "drizzle-orm";
import { getActiveAccountId } from "@/lib/tenant";
import { db } from "@/lib/db";
import {
  storeOrderItems,
  storeOrders,
  storeProductCosts,
  storeProducts,
  storeProductSkus,
  storeSourceMappings,
} from "@/db/schema";
import {
  IS_CANCELLED_SQL,
  IS_REFUNDED_SQL,
  storeInsightsDaily,
  storeInsightsHours,
  storeInsightsKpis,
  storeInsightsPairs,
  storeInsightsPayment,
  storeInsightsProducts,
  storeInsightsProfit,
  storeInsightsSections,
} from "@/db/queries/store-insights";
import { orderStatusTone } from "@/store/order-status";
import { SECTION_LENS_KEYS, deliveryRate, foldSection, grossProfit, sumPay } from "@/lib/store-insights";
import { resetAndSeed } from "./fixtures";

// The decision sections (2026-11-27). Pinned: every scan reads the SAME
// filtered set as the trend (so the tiles and sections agree), every section's
// rows fold back to the range total, the SQL status stage is
// `orderStatusTone`'s, "returning" sees orders BEFORE the range, and gross
// profit counts only costed lines.

const D0 = "2026-05-20"; // before the range
const D1 = "2026-06-01";
const D2 = "2026-06-02";

const setAccount = (id: string) => vi.mocked(getActiveAccountId).mockResolvedValue(id);

let seq = 0;
async function order(
  orderDate: string,
  total: string,
  attributes: Record<string, string | number>,
  accountId = ACCOUNT_A,
): Promise<string> {
  seq += 1;
  const [row] = await db
    .insert(storeOrders)
    .values({
      accountId,
      orderId: `S${seq}`,
      orderDate,
      totalAmount: total,
      attributes,
      // created_at orders same-day arrivals for the returning rank
      createdAt: new Date(Date.parse(`${orderDate}T08:00:00Z`) + seq * 1000),
    })
    .returning({ id: storeOrders.id });
  return row!.id;
}

beforeAll(async () => {
  await resetAndSeed();
  await db.insert(storeSourceMappings).values([
    { accountId: ACCOUNT_A, rawValue: "tt", platform: "tiktok" },
  ]);

  // Customer +966500000001 ordered BEFORE the range → returning in range.
  await order(D0, "100.00", { phone: "+966500000001", utm_source: "tt" });
  const o1 = await order(D1, "300.00", {
    phone: "+966500000001",
    utm_source: "tt",
    payment_method: "cod",
    order_status: "canceled",
    city: "Riyadh",
    coupon_code: "SAVE10",
    coupon_discount: 20,
  });
  // A brand-new customer who orders twice in range: new, then returning.
  const o2 = await order(D1, "200.00", {
    phone: "+966500000002",
    utm_source: "tt",
    payment_method: "mada",
    order_status: "delivered",
    delivered_date: "2026-06-04",
    city: "Jeddah",
  });
  const o3 = await order(D2, "150.00", {
    salla_customer_id: "777",
    payment_method: "tamara_installment",
    order_status: "restored",
    city: "Riyadh",
    offers: "Buy 2 get 1",
    offers_discount: 50,
  });
  await order(D2, "50.00", { phone: "+966500000002", payment_method: "mada", order_status: "shipped" });
  // No customer key, no payment method: the "not reported" buckets.
  await order(D2, "10.00", {});

  // Another brand's order on the same day — never seen.
  await order(D1, "999.00", { phone: "+966500000001", payment_method: "cod" }, ACCOUNT_B);

  await db.insert(storeOrderItems).values([
    // o1: 1 × SKU-A, costed (cancelled order → lost units)
    { accountId: ACCOUNT_A, storeOrderId: o1, position: 0, sku: "SKU-A", name: "A", quantity: 1, lineTotalSar: "230.00", unitPriceSar: "200.00", originalUnitPriceSar: "250.00" },
    // o2: 2 × SKU-A costed + 1 × SKU-B with no cost
    { accountId: ACCOUNT_A, storeOrderId: o2, position: 0, sku: "SKU-A", name: "A", quantity: 2, lineTotalSar: "115.00", unitPriceSar: "50.00", originalUnitPriceSar: "50.00" },
    { accountId: ACCOUNT_A, storeOrderId: o2, position: 1, sku: "SKU-B", name: "B", quantity: 1, lineTotalSar: "85.00" },
    // o3: SKU-A's other colour, and SKU-B — the product and B are together twice.
    { accountId: ACCOUNT_A, storeOrderId: o3, position: 0, sku: "SKU-A2", name: "A white", quantity: 1, lineTotalSar: "100.00" },
    { accountId: ACCOUNT_A, storeOrderId: o3, position: 1, sku: "SKU-A", name: "A", quantity: 1, lineTotalSar: "23.00" },
    { accountId: ACCOUNT_A, storeOrderId: o3, position: 2, sku: "SKU-B", name: "B", quantity: 1, lineTotalSar: "50.00" },
  ]);
  // The user's own product holds both colours; SKU-B stays unassigned.
  const [product] = await db.insert(storeProducts).values({ accountId: ACCOUNT_A, name: "Watch" }).returning();
  await db.insert(storeProductSkus).values(
    ["SKU-A", "SKU-A2"].map((sku) => ({ accountId: ACCOUNT_A, sku, storeProductId: product!.id })),
  );
  // o1 placed Sunday 31 May 22:30 UTC = Monday 01:30 in Riyadh.
  await db.update(storeOrders).set({ orderedAt: new Date("2026-05-31T22:30:00Z") }).where(sql`${storeOrders.id} = ${o1}`);
  await db.insert(storeProductCosts).values([
    { accountId: ACCOUNT_A, productKey: "SKU-A", unitCostSar: "40.00", effectiveFrom: "2026-01-01" },
  ]);
});

beforeEach(() => setAccount(ACCOUNT_A));

describe("the SQL status stage", () => {
  it("matches orderStatusTone for every known slug and an unknown one", async () => {
    const slugs = [
      "payment_pending", "under_review", "in_progress", "completed", "shipped",
      "delivering", "delivered", "canceled", "restoring", "restored", "deleted",
      "something_new", "",
    ];
    for (const s of slugs) {
      const [r] = await db.execute<{ c: boolean; r: boolean }>(sql`
        SELECT ${IS_CANCELLED_SQL} AS c, ${IS_REFUNDED_SQL} AS r
          FROM (SELECT ${JSON.stringify({ order_status: s })}::jsonb AS attributes) AS store_orders
      `);
      const tone = orderStatusTone(s);
      expect({ s, c: r!.c, r: r!.r }).toEqual({ s, c: tone === "neg", r: tone === "warn" });
    }
  });
});

describe("storeInsightsKpis", () => {
  it("agrees with the daily series and counts statuses as flags only", async () => {
    const [k, daily] = await Promise.all([storeInsightsKpis(D1, D2), storeInsightsDaily(D1, D2)]);
    expect(k.orders).toBe(daily.reduce((a, d) => a + d.orders, 0));
    expect(k.revenue).toBeCloseTo(daily.reduce((a, d) => a + d.revenue, 0), 2);
    expect(k.orders).toBe(5);
    expect(k.cancelled).toBe(1);
    expect(k.refunded).toBe(1);
  });

  it("sees a customer's order BEFORE the range: returning vs new", async () => {
    const k = await storeInsightsKpis(D1, D2);
    // returning: o1 (ordered D0) and the +…002 second order
    expect(k.returningOrders).toBe(2);
    expect(k.returningRevenue).toBeCloseTo(350, 2);
    // new: o2 and the salla-id-only customer
    expect(k.newOrders).toBe(2);
    expect(k.unknownCustomerOrders).toBe(1);
    expect(k.newOrders + k.returningOrders + k.unknownCustomerOrders).toBe(k.orders);
    expect(k.customers).toBe(3);
    expect(k.repeatCustomers).toBe(1);
    expect(k.historyFrom).toBe(D0);
  });

  it("sums promos", async () => {
    const k = await storeInsightsKpis(D1, D2);
    expect(k.couponOrders).toBe(1);
    expect(k.couponDiscount).toBeCloseTo(20, 2);
    expect(k.offerOrders).toBe(1);
    expect(k.offerDiscount).toBeCloseTo(50, 2);
  });

  it("applies the platform filter like the trend", async () => {
    const k = await storeInsightsKpis(D1, D2, { platforms: ["tiktok"] });
    expect(k.orders).toBe(2);
  });

  it("is account-scoped", async () => {
    setAccount(ACCOUNT_B);
    const k = await storeInsightsKpis(D1, D2);
    expect(k.orders).toBe(1);
    expect(k.returningOrders).toBe(0);
  });
});

describe("storeInsightsSections", () => {
  it("every lens folds back to the range total", async () => {
    const { lenses, total } = await storeInsightsSections(D1, D2);
    expect(total.orders).toBe(5);
    for (const k of SECTION_LENS_KEYS) {
      const rows = foldSection(lenses[k], total);
      expect(rows.reduce((a, r) => a + r.orders, 0)).toBe(total.orders);
      expect(rows.reduce((a, r) => a + r.revenue, 0)).toBeCloseTo(total.revenue, 2);
    }
  });

  it("carries lost orders and delivery days per value, blanks as their own bucket", async () => {
    const { lenses } = await storeInsightsSections(D1, D2);
    const pay = Object.fromEntries(lenses.payment.map((r) => [r.value ?? "__blank__", r]));
    expect(pay.cod!.lost).toBe(1);
    expect(pay.mada!.orders).toBe(2);
    expect(pay.mada!.delivered).toBe(1);
    expect(pay.mada!.deliveryDays).toBe(3);
    expect(pay.__blank__!.orders).toBe(1);
    const city = Object.fromEntries(lenses.city.map((r) => [r.value ?? "__blank__", r.orders]));
    expect(city).toEqual({ Riyadh: 2, Jeddah: 1, __blank__: 2 });
  });
});

describe("storeInsightsProducts", () => {
  it("prices gross profit on costed lines only, before VAT, when asked", async () => {
    const p = await storeInsightsProducts(D1, D2, {}, { costs: true });
    expect(p.total.units).toBe(7);
    expect(p.total.unitsWithoutCost).toBe(3);
    // costed lines: 230 + 115 + 23 incl. VAT → 320 ex VAT; cogs 4 × 40
    expect(p.total.costedSalesExVat).toBeCloseTo(320, 2);
    expect(p.total.cogs).toBeCloseTo(160, 2);
    expect(grossProfit(p.total).profit).toBeCloseTo(160, 2);
    expect(p.total.markdown).toBeCloseTo(50, 2);
    expect(p.ordersWithoutProducts).toBe(2);
  });

  it("groups SKUs under the user's product, each order counted once", async () => {
    const { rows, total } = await storeInsightsProducts(D1, D2);
    expect(rows.map((r) => [r.name, r.units, r.orders])).toEqual([
      ["Watch", 5, 3],
      ["B", 2, 2],
    ]);
    const watch = rows[0]!;
    expect(watch.skus.map((s) => [s.sku, s.units])).toEqual([["SKU-A", 4], ["SKU-A2", 1]]);
    expect(watch.lostUnits).toBe(3);
    expect(rows.reduce((a, r) => a + r.sales, 0)).toBeCloseTo(total.sales, 2);
  });

  it("limits products, never their SKUs or the total", async () => {
    const one = await storeInsightsProducts(D1, D2, {}, { limit: 1 });
    expect(one.rows).toHaveLength(1);
    expect(one.rows[0]!.skus).toHaveLength(2);
    expect(one.total.units).toBe(7);
    expect((await storeInsightsProducts(D1, D2, {}, { limit: 0 })).rows).toEqual([]);
  });

  it("follows the filters", async () => {
    // o1 and o2 came from TikTok; o3's product lines did not.
    const p = await storeInsightsProducts(D1, D2, { platforms: ["tiktok"] });
    expect(p.total.units).toBe(4);
  });
});

describe("storeInsightsProfit", () => {
  it("leaves lost orders out, on both sides, and names the units with no cost", async () => {
    // Only o2 was kept: 2 × SKU-A (115 incl. VAT, 40 each) and one SKU-B with no cost.
    const p = await storeInsightsProfit(D1, D2);
    expect(p).toEqual({ units: 3, costedSalesExVat: 100, cogs: 80, unitsWithoutCost: 1 });
    expect(grossProfit(p)).toEqual({ profit: 20, margin: 0.2 });
  });

  it("follows the filters and the brand", async () => {
    expect((await storeInsightsProfit(D1, D2, { platforms: ["snapchat"] })).units).toBe(0);
    setAccount(ACCOUNT_B);
    expect(grossProfit(await storeInsightsProfit(D1, D2)).profit).toBeNull();
  });
});

describe("delivery and revenue kept", () => {
  it("counts the on-the-way orders against the rate, and lost ones out of the kept revenue", async () => {
    const k = await storeInsightsKpis(D1, D2);
    expect([k.delivered, k.onTheWay]).toEqual([1, 1]);
    // 1 delivered of 1 delivered + 2 lost + 1 on the way
    expect(deliveryRate({ delivered: k.delivered, onTheWay: k.onTheWay, lost: k.cancelled + k.refunded })).toBe(0.25);
    expect(k.keptRevenue).toBeCloseTo(260, 2);
  });
});

describe("storeInsightsPayment", () => {
  it("splits COD from prepaid, reads the method when Salla sent no type, and adds up", async () => {
    const p = await storeInsightsPayment(D1, D2);
    const cod = sumPay(p.days.filter((d) => d.kind === "cod"));
    const prepaid = sumPay(p.days.filter((d) => d.kind === "prepaid"));
    expect(cod).toEqual({ orders: 1, revenue: 300, lost: 1, lostRevenue: 300, delivered: 0, onTheWay: 0 });
    expect(prepaid).toEqual({ orders: 3, revenue: 400, lost: 1, lostRevenue: 150, delivered: 1, onTheWay: 1 });
    expect(p.unknownOrders).toBe(1);
    expect(p.codCities).toEqual([{ value: "Riyadh", orders: 1, lost: 1, lostRevenue: 300 }]);
    expect(p.codPlatforms).toEqual([{ value: "tiktok", orders: 1, lost: 1, lostRevenue: 300 }]);
  });
});

describe("storeInsightsHours", () => {
  it("places an order by its Riyadh weekday and hour, and leaves untimed ones out", async () => {
    expect(await storeInsightsHours(D1, D2)).toEqual([{ dow: 1, hour: 1, orders: 1 }]);
  });
});

describe("storeInsightsPairs", () => {
  it("pairs products, never two colours of one, on the less-ordered one's orders", async () => {
    const pairs = await storeInsightsPairs(D1, D2);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ name: "B", withName: "Watch", together: 2, orders: 2 });
  });

  it("is account-scoped", async () => {
    setAccount(ACCOUNT_B);
    expect(await storeInsightsPairs(D1, D2)).toEqual([]);
    expect((await storeInsightsPayment(D1, D2)).codCities).toHaveLength(0);
  });
});
