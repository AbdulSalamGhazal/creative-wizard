import { and, eq, gt, gte, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/lib/db";
import { performanceRecords, storeConnections } from "@/db/schema";
import { budgetPacingSeries, budgetPlansForMonths, type BudgetPacingDayTotals } from "@/db/queries/budget";
import { extraCostsInRange } from "@/db/queries/budget-costs";
import { creativeStatusMap } from "@/db/queries/creative-status";
import { brandUsdToSar } from "@/db/queries/fx";
import { launchFatigue } from "@/db/queries/performance";
import { pricingResults } from "@/db/queries/price-structure-actual";
import { platformHorizons, storeDataHorizon } from "@/db/queries/series-bounds";
import { storeInsightsKpis, storeInsightsProfit } from "@/db/queries/store-insights";
import { resolveIncludeExcluded } from "@/db/queries/user-prefs";
import { monthBucketsInRange, monthStartIso } from "@/lib/budget";
import { buildRangeModel, type RangeModel } from "@/lib/budget-range";
import { shiftIso, type DateRangeValue } from "@/lib/date-presets";
import { prevPeriod } from "@/lib/period";
import { deliveryRate, grossProfit, aov, rate as shareOf } from "@/lib/store-insights";
import {
  adCostPerOrder,
  budgetWindow,
  ordersIn,
  type BrandParts,
  homeDays,
  homeTotals,
  homeYesterday,
  type HomeAccess,
  type HomeDay,
  type HomeYesterday,
} from "@/lib/home";
import { OFF_PLAN_MIN_DAYS, type HomeFacts, type HomeFactsWanted, type OrderRhythm } from "@/lib/home-attention";
import { assessFatigue, worstDrop } from "@/lib/launch-fatigue";
import type { Figure, ResultsModel } from "@/price-structure/actual/results";

/**
 * Home (2026-12-25) reads other pages' numbers through their own queries, for
 * a brand the CALLER names: the page's, each brand of its table (from
 * `listAccounts()`), or every brand in turn for the daily alerts. Nothing here
 * checks access; whoever passes a brand has.
 */

export interface HomeBudget {
  model: RangeModel;
  rate: number;
  storeHorizon: string | null;
  /** The store's orders and revenue, day by day (the series the model was built from). */
  days: BudgetPacingDayTotals[];
}

/** Budget · Daily's model over any dates. Cached: the cards, the chart and Needs attention share a month. */
export const homeBudget = cache(async (brand: string, from: string, to: string, today: string): Promise<HomeBudget> => {
  const months = monthBucketsInRange(from, to).map((b) => b.start.slice(0, 7));
  const [series, plans, costs, rate, coverage, storeHorizon] = await Promise.all([
    budgetPacingSeries(from, to, brand),
    budgetPlansForMonths(months, brand),
    extraCostsInRange(from, to, brand),
    brandUsdToSar(brand),
    platformHorizons(brand),
    storeDataHorizon(brand),
  ]);
  return {
    model: buildRangeModel({ from, to, series, plans, costs, rate, platforms: [], coverage, storeHorizon, today }),
    rate,
    storeHorizon,
    days: series.days,
  };
});

/** Pricing · Results over the same dates, each day against the setup live that day. */
const homeResults = cache((brand: string, from: string, to: string, compare = false) =>
  pricingResults(from, to, "then", { brand, compare }),
);

export interface HomeCml {
  /** False = nothing sold or spent in these dates. */
  hasData: boolean;
  pct: number | null;
  planPct: number | null;
  sar: number | null;
  planSar: number | null;
  /** Where each riyal of net revenue went, as shares of it; null while CML is withheld. */
  split: { cogs: number; ads: number; extra: number; cml: number } | null;
  /** Why there is no CML yet: something sold has no cost, or an order lists no products. */
  withheld: "cost" | "products" | null;
  /** Days left out because their ads aren't uploaded. */
  missingAds: number;
  /** Null = not in yet. */
  yesterdayPct: number | null;
  /** Pricing's net revenue (SAR before VAT), every day of the range; `prev` only when asked for. */
  netRevenue: Figure;
  /** The net revenue CML is a share of: the days with ads. Null while CML is withheld. */
  cmlNet: number | null;
}

/** Pricing's own four shares, or nothing: a bar with a part missing would lie. */
function splitOf(f: ResultsModel["figures"]): HomeCml["split"] {
  const [cogs, ads, extra, cml] = [f.cogsPct.value, f.adPct.value, f.extraPct.value, f.cmlPct.value];
  return cogs === null || ads === null || extra === null || cml === null ? null : { cogs, ads, extra, cml };
}

/** Null without a live pricing setup. `compare` also reads the equal period before (the page's own brand). */
export async function homeCml(brand: string, range: DateRangeValue, today: string, compare = false): Promise<HomeCml | null> {
  const out = await homeResults(brand, range.from, range.to, compare);
  if (!out) return null;
  const { figures: f, withheld, missingAds, days } = out.model;
  const yesterday = shiftIso(today, -1);
  let day = days.find((d) => d.day === yesterday);
  if (!day && range.to >= yesterday) {
    day = (await homeResults(brand, yesterday, yesterday))?.model.days.find((d) => d.day === yesterday);
  }
  return {
    hasData: out.model.hasData,
    pct: f.cmlPct.value,
    planPct: f.cmlPct.plan,
    sar: f.cml.value,
    planSar: f.cml.plan,
    split: splitOf(f),
    withheld: withheld && (withheld.units > 0 ? "cost" : "products"),
    missingAds: missingAds.length,
    yesterdayPct: day?.complete && day.adsUploaded && day.netRevenue > 0 ? day.cml / day.netRevenue : null,
    netRevenue: out.model.hasData ? f.netRevenue : { value: null, plan: f.netRevenue.plan, prev: f.netRevenue.prev },
    // Results' own division, read back: CML ÷ its share.
    cmlNet: f.cml.value !== null && f.cmlPct.value ? f.cml.value / f.cmlPct.value : null,
  };
}

export interface HomeMoney {
  model: RangeModel;
  rate: number;
  /** The month's name when the range is this month so far, else null. */
  month: string | null;
  days: HomeDay[];
  /** Null when the dates end before yesterday. */
  yesterday: HomeYesterday | null;
}

/** Spend, revenue and their plan, day by day and in total. */
export async function homeMoney(brand: string, range: DateRangeValue, today: string): Promise<HomeMoney> {
  const window = budgetWindow(range, today);
  const { model, rate, storeHorizon } = await homeBudget(brand, window.from, window.to, today);
  const yesterday = shiftIso(today, -1);
  let last: HomeYesterday | null = null;
  if (range.to >= yesterday) {
    // On the 1st, yesterday is another month's.
    const at = range.from <= yesterday ? model : (await homeBudget(brand, yesterday, yesterday, today)).model;
    last = homeYesterday(at, rate, storeHorizon, today);
  }
  return { model, rate, month: window.month, days: homeDays(model, range, storeHorizon, today), yesterday: last };
}

/** One brand's line in Home's table: only the parts the viewer may see are read. */
export interface HomeBrandFigures {
  /** USD, extra costs included. */
  spend: number | null;
  spendDeviation: number | null;
  /** SAR. */
  revenue: number | null;
  revenueDeviation: number | null;
  cmlPct: number | null;
  cmlWithheld: boolean;
  /** Store orders in the dates; null = the store's orders don't reach them. */
  orders: number | null;
  averageOrder: number | null;
  /** Pricing's, SAR before VAT. */
  netRevenue: number | null;
  roas: number | null;
  /** What the totals line adds up. */
  parts: BrandParts;
}

export async function homeBrandFigures(
  brand: string,
  range: DateRangeValue,
  today: string,
  see: HomeAccess,
): Promise<HomeBrandFigures> {
  const window = budgetWindow(range, today);
  const [money, cml] = await Promise.all([
    see.spend || see.revenue ? homeBudget(brand, window.from, window.to, today) : null,
    see.cml ? homeCml(brand, range, today) : null,
  ]);
  const card = money?.model.card;
  const totals = money && homeTotals(money.model, see.plan);
  const vsPlan = (side: "spend" | "revenue") =>
    see.plan && card && card[side].unplanned.months === 0 ? card[side].bar.deviation : null;
  const sold = money && see.revenue ? ordersIn(money.days, range, money.storeHorizon, today) : null;
  const both = see.spend && see.revenue && card ? card.roas : null;
  const spend = see.spend ? (totals?.spend ?? null) : null;
  const revenue = see.revenue ? (totals?.revenue ?? null) : null;
  const netRevenue = cml?.netRevenue.value ?? null;
  return {
    spend,
    spendDeviation: vsPlan("spend"),
    revenue,
    revenueDeviation: vsPlan("revenue"),
    cmlPct: cml?.pct ?? null,
    cmlWithheld: Boolean(cml?.withheld),
    orders: sold?.orders ?? null,
    averageOrder: sold ? aov(sold.revenueSar, sold.orders) : null,
    netRevenue,
    roas: both?.actual ?? null,
    parts: {
      orders: sold?.orders ?? null,
      ordersRevenue: sold?.revenueSar ?? null,
      revenue,
      spend,
      roasRevenue: both && both.actual !== null ? both.parts.revenueSar : null,
      roasSpendSar: both && both.actual !== null && money ? both.parts.spendUsd * money.rate : null,
      net: netRevenue,
      cmlSar: cml && !cml.withheld ? cml.sar : null,
      cmlNet: cml && !cml.withheld ? cml.cmlNet : null,
    },
  };
}

// ── More figures for the page's own brand (2026-12-27) ──────────────────────

/** Store · Insights' own tiles, worked out by its own helpers. */
export interface HomeStoreStats {
  averageOrder: number | null;
  /** Null while no sold line has a cost. */
  grossProfit: number | null;
  unitsWithoutCost: number;
  /** Delivered ÷ (delivered + lost + on the way), and the three as shares of that. */
  deliveryRate: number | null;
  onTheWayShare: number | null;
  lostShare: number | null;
  /** First orders ÷ orders whose customer is known. */
  newShare: number | null;
}

async function storeStats(brand: string, from: string, to: string): Promise<HomeStoreStats> {
  const [k, profit] = await Promise.all([
    storeInsightsKpis(from, to, {}, brand),
    storeInsightsProfit(from, to, {}, brand),
  ]);
  const lost = k.cancelled + k.refunded;
  const shipped = k.delivered + lost + k.onTheWay;
  return {
    averageOrder: aov(k.revenue, k.orders),
    grossProfit: grossProfit(profit).profit,
    unitsWithoutCost: profit.unitsWithoutCost,
    deliveryRate: deliveryRate({ delivered: k.delivered, lost, onTheWay: k.onTheWay }),
    onTheWayShare: shareOf(k.onTheWay, shipped),
    lostShare: shareOf(lost, shipped),
    newShare: shareOf(k.newOrders, k.newOrders + k.returningOrders),
  };
}

/** A figure beside the equal period before it. */
export interface Then<T> {
  now: T;
  before: T;
}

export interface HomeStats {
  /** The period every `before` is: equal length, right before the dates. */
  before: DateRangeValue;
  /** Null = the viewer can't open a page that states it. */
  orders: (Then<number | null> & { yesterday: number | null }) | null;
  store: Then<HomeStoreStats> | null;
  adCostPerOrder: Then<number | null> | null;
  /** Ads running now, whatever the dates; `tired` null = Fatigue is closed to the viewer. */
  ads: { running: number; tired: number | null } | null;
}

/**
 * The page's smaller figures. `ads` reads the ACTIVE brand (as Needs
 * attention's tired ads do), so `brand` must be it.
 */
export async function homeStats(brand: string, range: DateRangeValue, today: string, see: HomeAccess): Promise<HomeStats> {
  const before = prevPeriod(range.from, range.to);
  const window = budgetWindow(range, today);
  const money = see.revenue || see.spend;
  const [now, then, store, storeBefore, status, tired] = await Promise.all([
    money ? homeBudget(brand, window.from, window.to, today) : null,
    money ? homeBudget(brand, before.from, before.to, today) : null,
    see.store ? storeStats(brand, range.from, range.to) : null,
    see.store ? storeStats(brand, before.from, before.to) : null,
    see.ads ? creativeStatusMap() : null,
    see.ads && see.tired ? tiredCreatives() : null,
  ]);
  const yesterday = shiftIso(today, -1);
  const day =
    now && range.to >= yesterday && now.storeHorizon !== null && now.storeHorizon >= yesterday
      ? (now.days.find((d) => d.date === yesterday) ?? (await homeBudget(brand, yesterday, yesterday, today)).days[0])
      : undefined;
  return {
    before,
    orders:
      see.revenue && now && then
        ? {
            now: ordersIn(now.days, range, now.storeHorizon, today)?.orders ?? null,
            before: ordersIn(then.days, before, then.storeHorizon, today)?.orders ?? null,
            yesterday: day?.orders ?? null,
          }
        : null,
    store: store && storeBefore ? { now: store, before: storeBefore } : null,
    adCostPerOrder:
      see.spend && see.revenue && now && then
        ? {
            now: adCostPerOrder(now.model, now.days, range, now.storeHorizon, today).usd,
            before: adCostPerOrder(then.model, then.days, before, then.storeHorizon, today).usd,
          }
        : null,
    ads: status
      ? { running: [...status.values()].filter((s) => s.general === "active").length, tired: tired?.length ?? null }
      : null,
  };
}

// ── What needs action now ───────────────────────────────────────────────────

/** Platforms with spend in the last 7 days, excluded records included (raw, as Budget reads them). */
async function recentPlatforms(brand: string, today: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ platform: performanceRecords.platform })
    .from(performanceRecords)
    .where(
      and(
        eq(performanceRecords.accountId, brand),
        gte(performanceRecords.date, shiftIso(today, -7)),
        gt(performanceRecords.spend, "0"),
      ),
    );
  return rows.map((r) => r.platform);
}

/** How often this store's orders arrive; null for a brand with no Salla link. */
async function orderRhythm(brand: string): Promise<OrderRhythm | null> {
  const [link] = await db
    .select({ accountId: storeConnections.accountId })
    .from(storeConnections)
    .where(eq(storeConnections.accountId, brand))
    .limit(1);
  const last = link ? await storeDataHorizon(brand) : null;
  if (!last) return null;
  const rows = await db.execute<{ last_at: string | null; n: number; gap: number | null }>(sql`
    SELECT to_char(MAX(ordered_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_at,
           COUNT(*)::int AS n,
           (MAX(EXTRACT(EPOCH FROM ordered_at - prev)) / 3600)::float8 AS gap
    FROM (
      SELECT ordered_at, LAG(ordered_at) OVER (ORDER BY ordered_at) AS prev
      FROM store_orders
      WHERE account_id = ${brand} AND order_date >= ${shiftIso(last, -30)} AND ordered_at IS NOT NULL
    ) o`);
  const row = rows[0];
  return row?.last_at ? { lastAt: row.last_at, count: row.n, longestGapHours: row.gap ?? 0 } : null;
}

/** The ads Analyzers · Fatigue lists first: running, and fatigued. Reads the ACTIVE brand. */
async function tiredCreatives(): Promise<Array<{ name: string; platform: string }>> {
  const [rows, status] = await Promise.all([
    launchFatigue({ includeExcluded: await resolveIncludeExcluded(undefined) }),
    creativeStatusMap(),
  ]);
  return rows
    .filter((r) => status.get(r.creativeId)?.perPlatform[r.platform] === "active")
    .map((r) => ({ name: r.name, platform: r.platform as string, at: assessFatigue(r.w1, r.w2, r.w3, r.recent) }))
    .filter((r) => r.at.tier === "fatigued")
    .sort((a, b) => (worstDrop(b.at) ?? 0) - (worstDrop(a.at) ?? 0))
    .map(({ name, platform }) => ({ name, platform }));
}

/** The facts behind Needs attention and the alerts, for this month whatever dates the page shows. */
export async function homeFacts(brand: string, today: string, want: HomeFactsWanted): Promise<HomeFacts> {
  const window = budgetWindow({ from: monthStartIso(today), to: today }, today);
  const [money, recent, coverage, orders, results, tired] = await Promise.all([
    want.budget ? homeBudget(brand, window.from, window.to, today) : null,
    want.budget ? recentPlatforms(brand, today) : [],
    want.budget ? platformHorizons(brand) : {},
    want.orders ? orderRhythm(brand) : null,
    want.results ? homeResults(brand, window.from, today) : null,
    want.tired ? tiredCreatives() : [],
  ]);
  const model = results?.model;
  const targetA = results?.live.data.targets.find((t) => t.enabled && t.metric === "margin")?.a;
  const pct = model?.figures.cmlPct.value ?? null;
  const judged = model?.days.filter((d) => d.adsUploaded).length ?? 0;
  return {
    today,
    now: new Date().toISOString(),
    month: money?.model ?? null,
    coverage,
    recentPlatforms: recent,
    orders,
    uncosted: model?.withheld?.products ?? [],
    cml: pct !== null && targetA !== undefined && judged >= OFF_PLAN_MIN_DAYS ? { pct, target: targetA } : null,
    tired,
  };
}
