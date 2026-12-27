import { and, eq, gt, gte, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/lib/db";
import { performanceRecords, storeConnections } from "@/db/schema";
import { budgetPacingSeries, budgetPlansForMonths } from "@/db/queries/budget";
import { extraCostsInRange } from "@/db/queries/budget-costs";
import { creativeStatusMap } from "@/db/queries/creative-status";
import { brandUsdToSar } from "@/db/queries/fx";
import { launchFatigue } from "@/db/queries/performance";
import { pricingResults } from "@/db/queries/price-structure-actual";
import { platformHorizons, storeDataHorizon } from "@/db/queries/series-bounds";
import { resolveIncludeExcluded } from "@/db/queries/user-prefs";
import { monthBucketsInRange, monthStartIso } from "@/lib/budget";
import { buildRangeModel, type RangeModel } from "@/lib/budget-range";
import { shiftIso, type DateRangeValue } from "@/lib/date-presets";
import {
  budgetWindow,
  homeDays,
  homeTotals,
  homeYesterday,
  type HomeAccess,
  type HomeDay,
  type HomeYesterday,
} from "@/lib/home";
import { OFF_PLAN_MIN_DAYS, type HomeFacts, type HomeFactsWanted, type OrderRhythm } from "@/lib/home-attention";
import { assessFatigue, worstDrop } from "@/lib/launch-fatigue";
import type { ResultsModel } from "@/price-structure/actual/results";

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
  };
});

/** Pricing · Results over the same dates, each day against the setup live that day. */
const homeResults = cache((brand: string, from: string, to: string) =>
  pricingResults(from, to, "then", { brand, compare: false }),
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
}

/** Pricing's own four shares, or nothing: a bar with a part missing would lie. */
function splitOf(f: ResultsModel["figures"]): HomeCml["split"] {
  const [cogs, ads, extra, cml] = [f.cogsPct.value, f.adPct.value, f.extraPct.value, f.cmlPct.value];
  return cogs === null || ads === null || extra === null || cml === null ? null : { cogs, ads, extra, cml };
}

/** Null without a live pricing setup. */
export async function homeCml(brand: string, range: DateRangeValue, today: string): Promise<HomeCml | null> {
  const out = await homeResults(brand, range.from, range.to);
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
  return {
    spend: see.spend ? (totals?.spend ?? null) : null,
    spendDeviation: vsPlan("spend"),
    revenue: see.revenue ? (totals?.revenue ?? null) : null,
    revenueDeviation: vsPlan("revenue"),
    cmlPct: cml?.pct ?? null,
    cmlWithheld: Boolean(cml?.withheld),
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
