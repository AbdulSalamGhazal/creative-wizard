import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  requirePermission: vi.fn(async () => ({ id: USER, role: "admin" })),
  requireAuth: vi.fn(async () => ({ id: USER, role: "admin" })),
  auth: vi.fn(async () => ({ id: USER, role: "admin" })),
}));

import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  notificationRoutes,
  notifications,
  performanceRecords,
  storeConnections,
  storeOrderItems,
  storeOrders,
  storeProductCosts,
  storeProductSkus,
  storeProducts,
  userAccounts,
  users,
} from "@/db/schema";
import { saveBudgetMonth } from "@/app/actions/budget";
import { saveExtraCost } from "@/app/actions/budget-costs";
import { sendAlerts } from "@/db/queries/alerts";
import { budgetPacingSeries, budgetPlansForMonths } from "@/db/queries/budget";
import { extraCostsInRange } from "@/db/queries/budget-costs";
import { homeBrandFigures, homeCml, homeFacts, homeMoney, homeStats } from "@/db/queries/home";
import { storeInsightsKpis, storeInsightsProfit } from "@/db/queries/store-insights";
import { grossProfit } from "@/lib/store-insights";
import { bootstrapVersion } from "@/db/queries/price-structure";
import { pricingResults } from "@/db/queries/price-structure-actual";
import { platformHorizons, storeDataHorizon } from "@/db/queries/series-bounds";
import { buildRangeModel } from "@/lib/budget-range";
import { brandTotals, homeTotals } from "@/lib/home";
import { homeItems } from "@/lib/home-attention";
import { sampleVersionData } from "@/price-structure/engine/sample";
import { resetAndSeed, USER } from "./fixtures";

// Home (2026-12-25) states other pages' numbers, for a brand the caller names,
// and the daily alerts read the same facts. Pinned: the numbers ARE Budget's
// and Results', another brand never leaks in, and each alert is told once.

const TODAY = "2026-01-05";
const MONTH = { from: "2026-01-01", to: TODAY };
const SEE = { spend: true, revenue: true, plan: true, cml: true, store: true, ads: true, tired: true };
const PLAN = {
  month: "2026-01",
  allocations: [
    { platform: "instagram", objective: "Awareness", plannedSpend: 3100 },
    { platform: "facebook", objective: "Awareness", plannedSpend: 1550 },
  ],
  plannedRevenueSar: 31_000,
  reserveSpendUsd: 0,
  dayWeights: [],
};

let seq = 0;
async function order(accountId: string, day: string, total: string, sku?: string) {
  seq += 1;
  const [row] = await db
    .insert(storeOrders)
    .values({
      accountId,
      orderId: `H${seq}`,
      orderDate: day,
      orderedAt: new Date(`${day}T09:00:00Z`),
      totalAmount: total,
      attributes: { order_status: "delivered", subtotal: Number(total) / 1.15, vat: Number(total) - Number(total) / 1.15 },
    })
    .returning({ id: storeOrders.id });
  if (sku) {
    await db.insert(storeOrderItems).values({ accountId, storeOrderId: row!.id, position: 0, sku, name: sku, quantity: 1, lineTotalSar: total });
  }
}

beforeEach(async () => {
  await resetAndSeed();
  expect((await saveBudgetMonth(PLAN)).ok).toBe(true);
  await order(ACCOUNT_A, "2026-01-01", "1150.00");
  await order(ACCOUNT_A, "2026-01-04", "575.00");
  await order(ACCOUNT_B, "2026-01-04", "99999.00");
});

describe("Home's figures", () => {
  it("are Budget's own, extra costs included, and the parts add up", async () => {
    const cost = {
      name: "Sara",
      currency: "USD",
      funding: "on_top",
      days: [{ date: "2026-01-02", amount: 50 }],
      platforms: [{ key: "instagram", amount: 50 }],
      sources: [],
      keepPast: false,
    };
    expect(await saveExtraCost(cost)).toMatchObject({ ok: true });
    const to = "2026-01-31";
    const [series, plans, costs, coverage, storeHorizon] = await Promise.all([
      budgetPacingSeries(MONTH.from, to),
      budgetPlansForMonths(["2026-01"]),
      extraCostsInRange(MONTH.from, to),
      platformHorizons(),
      storeDataHorizon(),
    ]);
    const home = await homeMoney(ACCOUNT_A, MONTH, TODAY);
    const page = buildRangeModel({ from: MONTH.from, to, series, plans, costs, rate: home.rate, platforms: [], coverage, storeHorizon, today: TODAY });
    expect(home.model.card).toEqual(page.card);
    expect(home.month).toBe("January 2026");
    const totals = homeTotals(home.model, true);
    // Raw, as Budget reads it: the excluded record's $1,000 counts.
    expect(totals.spend).toBe(1450);
    expect(totals.revenue).toBe(1725);
    expect(totals.parts).toEqual([
      { key: "instagram", usd: 1200 },
      { key: "facebook", usd: 200 },
      { key: "costs", usd: 50 },
    ]);
    expect(home.days.map((d) => d.spendUsd)).toEqual([300, 100, 1000, null, null]);
  });

  it("reads the brand it is given, whichever is active", async () => {
    const other = await homeBrandFigures(ACCOUNT_B, MONTH, TODAY, SEE);
    expect(other).toMatchObject({ spend: 777, revenue: 99_999, spendDeviation: null, revenueDeviation: null, cmlPct: null });
    const mine = await homeBrandFigures(ACCOUNT_A, MONTH, TODAY, SEE);
    expect(mine).toMatchObject({ spend: 1400, revenue: 1725 });
    expect(mine.spendDeviation).not.toBeNull();
  });

  it("gives no part the viewer can't open", async () => {
    const none = await homeBrandFigures(ACCOUNT_A, MONTH, TODAY, { ...SEE, revenue: false, plan: false, cml: false });
    const { parts, ...line } = none;
    expect(line).toEqual({
      spend: 1400, spendDeviation: null, revenue: null, revenueDeviation: null, cmlPct: null, cmlWithheld: false,
      orders: null, averageOrder: null, netRevenue: null, roas: null,
    });
    // Nor does it reach the totals line.
    expect(parts).toEqual({
      orders: null, ordersRevenue: null, revenue: null, spend: 1400, roasRevenue: null, roasSpendSar: null, net: null, cmlSar: null, cmlNet: null,
    });
    const closed = await homeStats(ACCOUNT_A, MONTH, TODAY, { spend: false, revenue: false, plan: false, cml: false, store: false, ads: false, tired: false });
    expect(closed).toMatchObject({ orders: null, store: null, adCostPerOrder: null, ads: null });
  });

  it("a brand's line carries its orders, and what its ROAS divides", async () => {
    const mine = await homeBrandFigures(ACCOUNT_A, MONTH, TODAY, SEE);
    expect(mine).toMatchObject({ orders: 2, averageOrder: 862.5 });
    expect(mine.parts).toMatchObject({ orders: 2, ordersRevenue: 1725 });
    expect(mine.roas).not.toBeNull();
    expect(mine.parts.roasRevenue! / mine.parts.roasSpendSar!).toBeCloseTo(mine.roas!, 6);
    // Two brands: the total ROAS is the sums divided, each brand's dollars at its own rate.
    const other = await homeBrandFigures(ACCOUNT_B, MONTH, TODAY, SEE);
    const all = brandTotals([mine.parts, other.parts]);
    expect(all.orders).toBe(3);
    expect(all.revenue).toBe(1725 + 99_999);
    if (other.parts.roasRevenue !== null && other.parts.roasSpendSar !== null) {
      expect(all.roas).toBeCloseTo(
        (mine.parts.roasRevenue! + other.parts.roasRevenue) / (mine.parts.roasSpendSar! + other.parts.roasSpendSar),
        6,
      );
    }
  });

  it("the smaller figures are Store · Insights' own, beside the equal period before, for the brand named", async () => {
    await order(ACCOUNT_A, "2025-12-30", "230.00"); // the period before: Dec 27 – Dec 31
    // Running ads read the signed-in person's Excluded choice: the MCP suite covers them.
    const stats = await homeStats(ACCOUNT_A, MONTH, TODAY, { ...SEE, ads: false, tired: false });
    expect(stats.before).toEqual({ from: "2025-12-27", to: "2025-12-31" });
    expect(stats.orders).toEqual({ now: 2, before: 1, yesterday: 1 });
    const [kpis, profit] = await Promise.all([
      storeInsightsKpis(MONTH.from, MONTH.to),
      storeInsightsProfit(MONTH.from, MONTH.to),
    ]);
    expect(stats.store!.now.averageOrder).toBe(kpis.revenue / kpis.orders);
    expect(stats.store!.now.averageOrder).toBe(862.5);
    expect(stats.store!.now.grossProfit).toBe(grossProfit(profit).profit);
    expect(stats.store!.now.deliveryRate).toBe(1);
    expect(stats.store!.before.averageOrder).toBe(230);
    // The other brand's one order, asked for by name while A is active.
    const other = await homeStats(ACCOUNT_B, MONTH, TODAY, { ...SEE, ads: false, tired: false });
    expect(other.orders!.now).toBe(1);
    expect(other.store!.now.averageOrder).toBe(99_999);
    expect((await storeInsightsKpis(MONTH.from, MONTH.to, {}, ACCOUNT_B)).orders).toBe(1);
  });

  it("CML is Pricing · Results' own", async () => {
    expect(await homeCml(ACCOUNT_A, MONTH, TODAY)).toBeNull(); // no live setup
    await bootstrapVersion(ACCOUNT_A, USER, () => ({ name: "Base", notes: "", data: sampleVersionData() }));
    await product("SKU-1", "10.00");
    await order(ACCOUNT_A, "2026-01-02", "230.00", "SKU-1");
    await db.delete(storeOrders).where(and(eq(storeOrders.accountId, ACCOUNT_A), eq(storeOrders.orderDate, "2026-01-01")));
    await db.delete(storeOrders).where(and(eq(storeOrders.accountId, ACCOUNT_A), eq(storeOrders.orderDate, "2026-01-04")));
    const page = await pricingResults(MONTH.from, MONTH.to, "then");
    const home = await homeCml(ACCOUNT_A, MONTH, TODAY);
    expect(page!.model.figures.cmlPct.value).not.toBeNull();
    expect(home!.netRevenue.value).toBe(page!.model.figures.netRevenue.value);
    // What the totals line divides gives the page's own share back.
    expect(home!.sar! / home!.cmlNet!).toBeCloseTo(home!.pct!, 9);
    expect((await homeCml(ACCOUNT_A, MONTH, TODAY, true))!.netRevenue.prev).toBe(page!.model.figures.netRevenue.prev);
    expect(home).toMatchObject({
      hasData: true,
      withheld: null,
      pct: page!.model.figures.cmlPct.value,
      sar: page!.model.figures.cml.value,
      planPct: page!.model.figures.cmlPct.plan,
    });
    // The bar's parts are the page's own, and they make up the whole.
    const { cogsPct, adPct, extraPct, cmlPct } = page!.model.figures;
    expect(home!.split).toEqual({
      cogs: cogsPct.value, ads: adPct.value, extra: extraPct.value, cml: cmlPct.value,
    });
    const { cogs, ads, extra, cml } = home!.split!;
    expect(cogs + ads + extra + cml).toBeCloseTo(1, 6);
  });
});

async function product(sku: string, cost: string | null) {
  const [p] = await db.insert(storeProducts).values({ accountId: ACCOUNT_A, name: sku }).returning({ id: storeProducts.id });
  await db.insert(storeProductSkus).values({ accountId: ACCOUNT_A, sku, storeProductId: p!.id });
  if (cost) {
    await db.insert(storeProductCosts).values({ accountId: ACCOUNT_A, storeProductId: p!.id, effectiveFrom: "2025-01-01", unitCostSar: cost });
  }
}

describe("the daily alerts", () => {
  const ADMIN_2 = "11111111-1111-1111-1111-1111111111d2";
  const route = (event: string, userId = USER, accountId = ACCOUNT_A) =>
    db.insert(notificationRoutes).values({ accountId, eventType: event, userId } as never);
  const inbox = () => db.select().from(notifications).orderBy(notifications.createdAt);

  beforeEach(async () => {
    await db.insert(users).values({ id: ADMIN_2, email: "two@test.local", name: "Two", role: "admin" });
  });

  it("tell nobody nothing: no route, no row, and it still counts as news later", async () => {
    await sendAlerts("2026-01-08");
    expect(await inbox()).toHaveLength(0);
    await route("alert.ads_missing");
    await sendAlerts("2026-01-08");
    expect(await inbox()).toHaveLength(1);
  });

  it("ads: told once, not every day it stays true, and again for a new platform", async () => {
    await route("alert.ads_missing");
    await route("alert.ads_missing", ADMIN_2);
    // Facebook ends on the 1st, Instagram on the 3rd.
    await sendAlerts("2026-01-04");
    let rows = await inbox();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ category: "alert", type: "alert.ads_missing", href: "/uploads", title: "Ads not uploaded: Facebook (last Jan 1)" });
    await sendAlerts("2026-01-04");
    await sendAlerts("2026-01-05");
    expect(await inbox()).toHaveLength(2);
    await sendAlerts("2026-01-06");
    rows = await inbox();
    expect(rows).toHaveLength(4);
    expect(rows.at(-1)!.title).toBe("Ads not uploaded: Instagram (last Jan 3)");
    // Uploaded, then missing again: a new gap is news.
    await db.update(performanceRecords).set({ date: "2026-01-07" }).where(and(eq(performanceRecords.accountId, ACCOUNT_A), eq(performanceRecords.platform, "facebook")));
    await sendAlerts("2026-01-08");
    expect(await inbox()).toHaveLength(4);
    await sendAlerts("2026-01-10");
    expect((await inbox()).at(-1)!.title).toBe("Ads not uploaded: Facebook (last Jan 7)");
  });

  it("spend off the plan: once a month and direction", async () => {
    await route("alert.off_plan");
    await sendAlerts("2026-01-04");
    await sendAlerts("2026-01-05");
    const rows = await inbox();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toMatch(/^January 2026 spend is \d+% above plan$/);
    expect(rows[0]!.href).toBe("/budget");
  });

  it("a product with no cost: once each", async () => {
    await route("alert.cost_missing");
    await bootstrapVersion(ACCOUNT_A, USER, () => ({ name: "Base", notes: "", data: sampleVersionData() }));
    await product("NO-COST", null);
    await order(ACCOUNT_A, "2026-01-02", "230.00", "NO-COST");
    await sendAlerts("2026-01-04");
    await sendAlerts("2026-01-05");
    let rows = await inbox();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toContain("NO-COST");
    await product("NO-COST-2", null);
    await order(ACCOUNT_A, "2026-01-03", "230.00", "NO-COST-2");
    await sendAlerts("2026-01-05");
    rows = await inbox();
    expect(rows).toHaveLength(2);
    expect(rows[1]!.title).toContain("NO-COST-2");
  });

  it("no orders: only a store linked to Salla, by its own rhythm", async () => {
    await route("alert.orders_stopped");
    await sendAlerts();
    expect(await inbox()).toHaveLength(0);
    await db.insert(storeConnections).values({ accountId: ACCOUNT_A, storeKey: "a" });
    for (let d = 5; d < 17; d += 1) await order(ACCOUNT_A, `2026-01-${String(d).padStart(2, "0")}`, "100.00");
    await sendAlerts();
    await sendAlerts();
    const rows = await inbox();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toMatch(/^No store orders for [\d,]+ hours$/);
    expect(rows[0]!.href).toBe("/store/orders");
  });

  it("reach only the brand's own people who may open the page", async () => {
    const editor = "11111111-1111-1111-1111-1111111111d3";
    await db.insert(users).values({ id: editor, email: "ed@test.local", name: "Ed", role: "editor", permissions: ["open.library"] });
    await db.insert(userAccounts).values({ userId: editor, accountId: ACCOUNT_A });
    await route("alert.off_plan", editor);
    await sendAlerts("2026-01-04");
    expect(await inbox()).toHaveLength(0);
  });

  it("and Home lists the same things", async () => {
    const facts = await homeFacts(ACCOUNT_A, "2026-01-04", { orders: true, budget: true, results: true, tired: false });
    expect(homeItems(facts).map((i) => i.kind)).toEqual(["ads", "off_plan"]);
  });
});
