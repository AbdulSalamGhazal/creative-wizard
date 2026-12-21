import { and, between, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import {
  creatives,
  creativeAngles,
  performanceRecords,
  platformEnum,
  products,
} from "@/db/schema";
import {
  aov,
  completeRate,
  ctr,
  cpa,
  cpc,
  cpm,
  cvr,
  hookRate,
  holdRate,
  roas,
  sumAddPayment,
  sumAddToCart,
  sumClicks,
  sumConversionValue,
  sumConversions,
  sumImpressions,
  sumLandingPageViews,
  sumSpend,
  sumVideoViews2s,
  sumVideoViews25,
  sumVideoViews50,
  sumVideoViews75,
  sumVideoViews100,
  voc,
} from "@/lib/metrics";
import { prevPeriod } from "@/lib/period";
import { getActiveAccountId } from "@/lib/tenant";
import { numOrNull } from "@/db/queries/values";

type Platform = (typeof platformEnum)[number];

/**
 * CREATIVE-LEVEL SCOPE (google). Every query in this module groups by a
 * creative attribute (angle, type, the creative itself) and compares platforms
 * on metrics google doesn't report, so google's ROWS stay out — derived from
 * `PLATFORMS_WITH_CREATIVES`, never a bare "google" literal. The creatives
 * google names are ordinary creatives; only the PLATFORM is scoped here. The
 * caller's own platform filter still applies on top.
 */
const CREATIVE_SCOPE: SQL[] = [
  inArray(performanceRecords.platform, [...PLATFORMS_WITH_CREATIVES]),
];

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

export interface TrendsFilters {
  from?: string;
  to?: string;
  platforms?: Platform[];
  productIds?: string[];
  includeExcluded?: boolean;
}

// =====================================================================
// By angle
// =====================================================================

/** The metric set surfaced per angle (current window or the prior one). */
export interface AngleMetrics {
  creatives: number;
  // additive
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  // ratios (weighted)
  ctr: number | null;
  cvr: number | null;
  cpa: number | null;
  cpm: number | null;
  cpc: number | null;
  roas: number | null;
  voc: number | null;
  hookRate: number | null;
  holdRate: number | null;
  completeRate: number | null;
  aov: number | null;
  // Offered, hidden by default (2026-11): the funnel counts, same scan.
  // Cart/payment are optional upload columns, so they stay NULL-able.
  landingPageViews: number;
  addToCart: number | null;
  addPayment: number | null;
}

export interface AngleRollupRow extends AngleMetrics {
  angle: string;
  /**
   * The same metrics for the immediately-prior equal-length window — powers
   * the table's "Vs prev" view. Null when unbounded (no range to compare).
   */
  prev: AngleMetrics | null;
}

interface AngleAgg {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  landingPageViews: number;
  addToCart: number | null;
  addPayment: number | null;
  ctr: number | null;
  cvr: number | null;
  cpa: number | null;
  cpm: number | null;
  cpc: number | null;
  roas: number | null;
  voc: number | null;
  hookRate: number | null;
  holdRate: number | null;
  completeRate: number | null;
  aov: number | null;
  creatives: number;
}

/**
 * What a Breakdown row groups by (2026-12, list 12.3): the creative's ANGLE —
 * fanned out, a creative's spend counting toward each angle it carries — or
 * its PRODUCT (one per creative, so product rows DO sum to the total). Both
 * come back keyed by the row's label (an angle, or a product's name — unique
 * per brand), so one set of components draws either.
 */
export type BreakdownDim = "angle" | "product";

/** Raw per-row aggregates for one window, by angle or by product. */
async function angleAggregates(
  f: TrendsFilters,
  dim: BreakdownDim = "angle",
): Promise<Map<string, AngleAgg>> {
  const acct = await getActiveAccountId();
  const conds: SQL[] = [eq(performanceRecords.accountId, acct)];
  if (f.from && f.to) conds.push(between(performanceRecords.date, f.from, f.to));
  if (!f.includeExcluded) conds.push(eq(performanceRecords.excludedFromAggregates, false));
  conds.push(...CREATIVE_SCOPE);
  if (f.platforms && f.platforms.length > 0) {
    conds.push(inArray(performanceRecords.platform, f.platforms));
  }
  if (f.productIds && f.productIds.length > 0) {
    conds.push(inArray(creatives.productId, f.productIds));
  }

  const label = dim === "angle" ? creativeAngles.angle : products.name;
  const base = db
    .select({
      angle: label,
      creatives: sql<number>`COUNT(DISTINCT ${creatives.id})`,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      conversions: sumConversions,
      revenue: sumConversionValue,
      landingPageViews: sumLandingPageViews,
      addToCart: sumAddToCart,
      addPayment: sumAddPayment,
      ctr,
      cvr,
      cpa,
      cpm,
      cpc,
      roas,
      voc,
      hookRate,
      holdRate,
      completeRate,
      aov,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  const rows = await (dim === "angle"
    ? base.innerJoin(creativeAngles, eq(creativeAngles.creativeId, creatives.id))
    : base.innerJoin(products, eq(products.id, creatives.productId))
  )
    .where(conds.length > 0 ? and(...conds) : undefined)
    .groupBy(label);

  const map = new Map<string, AngleAgg>();
  for (const r of rows) {
    map.set(r.angle, {
      spend: num(r.spend),
      impressions: num(r.impressions),
      clicks: num(r.clicks),
      conversions: num(r.conversions),
      revenue: num(r.revenue),
      landingPageViews: num(r.landingPageViews),
      addToCart: numOrNull(r.addToCart),
      addPayment: numOrNull(r.addPayment),
      ctr: numOrNull(r.ctr),
      cvr: numOrNull(r.cvr),
      cpa: numOrNull(r.cpa),
      cpm: numOrNull(r.cpm),
      cpc: numOrNull(r.cpc),
      roas: numOrNull(r.roas),
      voc: numOrNull(r.voc),
      hookRate: numOrNull(r.hookRate),
      holdRate: numOrNull(r.holdRate),
      completeRate: numOrNull(r.completeRate),
      aov: numOrNull(r.aov),
      creatives: num(r.creatives),
    });
  }
  return map;
}

/** Project a per-window aggregate to the surfaced metric set. */
function toAngleMetrics(a: AngleAgg): AngleMetrics {
  return {
    creatives: a.creatives,
    spend: a.spend,
    impressions: a.impressions,
    clicks: a.clicks,
    conversions: a.conversions,
    revenue: a.revenue,
    ctr: a.ctr,
    cvr: a.cvr,
    cpa: a.cpa,
    cpm: a.cpm,
    cpc: a.cpc,
    roas: a.roas,
    voc: a.voc,
    hookRate: a.hookRate,
    holdRate: a.holdRate,
    completeRate: a.completeRate,
    aov: a.aov,
    landingPageViews: a.landingPageViews,
    addToCart: a.addToCart,
    addPayment: a.addPayment,
  };
}

/**
 * Per-angle rollup for Trends → By angle. Weighted metrics per angle, plus the same
 * metrics for the immediately-prior equal-length window (when a date range is
 * set) so the table can render its rank / vs-average / vs-previous views.
 */
export async function angleRollup(
  f: TrendsFilters,
  dim: BreakdownDim = "angle",
): Promise<AngleRollupRow[]> {
  const bounded = Boolean(f.from && f.to);
  const current = await angleAggregates(f, dim);

  let prevMap = new Map<string, AngleAgg>();
  if (bounded) {
    const prev = prevPeriod(f.from!, f.to!);
    prevMap = await angleAggregates({ ...f, from: prev.from, to: prev.to }, dim);
  }

  const rows: AngleRollupRow[] = [];
  for (const [angle, c] of current) {
    const p = prevMap.get(angle);
    rows.push({
      angle,
      ...toAngleMetrics(c),
      prev: p ? toAngleMetrics(p) : null,
    });
  }
  rows.sort((a, b) => b.spend - a.spend);
  return rows;
}

// =====================================================================
// By angle × platform — powers the platform-comparison section
// =====================================================================

export interface AnglePlatformRow extends AngleMetrics {
  platform: Platform;
  angle: string;
}

/**
 * Angle metrics broken out per platform (group by platform, angle). Same fan-out
 * as the blended rollup — a creative's spend counts toward each angle it carries
 * — but kept per platform so the UI can rank the top angles within each channel.
 */
export async function angleByPlatform(
  f: TrendsFilters,
  dim: BreakdownDim = "angle",
): Promise<AnglePlatformRow[]> {
  const acct = await getActiveAccountId();
  const conds: SQL[] = [eq(performanceRecords.accountId, acct)];
  if (f.from && f.to) conds.push(between(performanceRecords.date, f.from, f.to));
  if (!f.includeExcluded) conds.push(eq(performanceRecords.excludedFromAggregates, false));
  conds.push(...CREATIVE_SCOPE);
  if (f.platforms && f.platforms.length > 0) {
    conds.push(inArray(performanceRecords.platform, f.platforms));
  }
  if (f.productIds && f.productIds.length > 0) {
    conds.push(inArray(creatives.productId, f.productIds));
  }

  const label = dim === "angle" ? creativeAngles.angle : products.name;
  const base = db
    .select({
      platform: performanceRecords.platform,
      angle: label,
      creatives: sql<number>`COUNT(DISTINCT ${creatives.id})`,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      conversions: sumConversions,
      revenue: sumConversionValue,
      landingPageViews: sumLandingPageViews,
      addToCart: sumAddToCart,
      addPayment: sumAddPayment,
      ctr,
      cvr,
      cpa,
      cpm,
      cpc,
      roas,
      voc,
      hookRate,
      holdRate,
      completeRate,
      aov,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  const rows = await (dim === "angle"
    ? base.innerJoin(creativeAngles, eq(creativeAngles.creativeId, creatives.id))
    : base.innerJoin(products, eq(products.id, creatives.productId))
  )
    .where(conds.length > 0 ? and(...conds) : undefined)
    .groupBy(performanceRecords.platform, label);

  return rows.map((r) => ({
    platform: r.platform as Platform,
    angle: r.angle,
    creatives: num(r.creatives),
    spend: num(r.spend),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    conversions: num(r.conversions),
    revenue: num(r.revenue),
    ctr: numOrNull(r.ctr),
    cvr: numOrNull(r.cvr),
    cpa: numOrNull(r.cpa),
    cpm: numOrNull(r.cpm),
    cpc: numOrNull(r.cpc),
    roas: numOrNull(r.roas),
    voc: numOrNull(r.voc),
    hookRate: numOrNull(r.hookRate),
    holdRate: numOrNull(r.holdRate),
    completeRate: numOrNull(r.completeRate),
    aov: numOrNull(r.aov),
    landingPageViews: num(r.landingPageViews),
    addToCart: numOrNull(r.addToCart),
    addPayment: numOrNull(r.addPayment),
  }));
}

// =====================================================================
// By type (video / image / slides), optionally split by platform
// =====================================================================

export interface TypeRollupRow {
  type: "video" | "image" | "slides";
  /** null = blended across all platforms; otherwise the platform for this row. */
  platform: Platform | null;
  creatives: number;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number | null;
  cpc: number | null;
  cpa: number | null;
  roas: number | null;
  cvr: number | null;
  // Offered, hidden by default (2026-11): same scan, lib/metrics fragments.
  conversions: number;
  revenue: number;
  landingPageViews: number;
  cpm: number | null;
  voc: number | null;
  /** Video rates — NULL on an image/slides row (no video data). */
  hookRate: number | null;
  holdRate: number | null;
  aov: number | null;
}

const TYPE_ORDER: Record<TypeRollupRow["type"], number> = {
  video: 0,
  image: 1,
  slides: 2,
};

/**
 * Performance rolled up by creative type (video/image/slides). With
 * `byPlatform`, it additionally splits each type by platform — every
 * performance row belongs to exactly one creative (one type), so there's no
 * fan-out and the weighted metrics are exact. Sorted type-first, then by spend.
 */
export async function typeRollup(
  f: TrendsFilters,
  opts: { byPlatform?: boolean } = {},
): Promise<TypeRollupRow[]> {
  const byPlatform = opts.byPlatform === true;

  const acct = await getActiveAccountId();
  const conds: SQL[] = [eq(performanceRecords.accountId, acct)];
  if (f.from && f.to) conds.push(between(performanceRecords.date, f.from, f.to));
  if (!f.includeExcluded) {
    conds.push(eq(performanceRecords.excludedFromAggregates, false));
  }
  conds.push(...CREATIVE_SCOPE);
  if (f.platforms && f.platforms.length > 0) {
    conds.push(inArray(performanceRecords.platform, f.platforms));
  }
  if (f.productIds && f.productIds.length > 0) {
    conds.push(inArray(creatives.productId, f.productIds));
  }

  const rows = await db
    .select({
      type: creatives.type,
      platform: byPlatform
        ? sql<string | null>`${performanceRecords.platform}`
        : sql<string | null>`NULL`,
      creatives: sql<number>`COUNT(DISTINCT ${creatives.id})`,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      ctr,
      cpc,
      cpa,
      roas,
      cvr,
      conversions: sumConversions,
      revenue: sumConversionValue,
      landingPageViews: sumLandingPageViews,
      cpm,
      voc,
      hookRate,
      holdRate,
      aov,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .where(conds.length > 0 ? and(...conds) : undefined)
    .groupBy(
      ...(byPlatform
        ? [creatives.type, performanceRecords.platform]
        : [creatives.type]),
    );

  const out: TypeRollupRow[] = rows.map((r) => ({
    type: r.type as TypeRollupRow["type"],
    platform: (r.platform as Platform | null) ?? null,
    creatives: num(r.creatives),
    spend: num(r.spend),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    ctr: numOrNull(r.ctr),
    cpc: numOrNull(r.cpc),
    cpa: numOrNull(r.cpa),
    roas: numOrNull(r.roas),
    cvr: numOrNull(r.cvr),
    conversions: num(r.conversions),
    revenue: num(r.revenue),
    landingPageViews: num(r.landingPageViews),
    cpm: numOrNull(r.cpm),
    voc: numOrNull(r.voc),
    hookRate: numOrNull(r.hookRate),
    holdRate: numOrNull(r.holdRate),
    aov: numOrNull(r.aov),
  }));

  out.sort((a, b) =>
    a.type !== b.type ? TYPE_ORDER[a.type] - TYPE_ORDER[b.type] : b.spend - a.spend,
  );
  return out;
}

// =====================================================================
// One video's viewers (the creative page, 17.7 — the Video page went)
// =====================================================================

/** Raw retention funnel counts for one video. */
export interface VideoFunnel {
  impressions: number;
  v2s: number; // 2-second "hook" plays
  v25: number;
  v50: number;
  v75: number;
  v100: number; // completions
}

/** One video's funnel in a range, with the three rates Ads shows for it. */
export interface CreativeVideoFunnel extends VideoFunnel {
  /** 2s ÷ impressions — does the open stop the scroll (`lib/metrics`). */
  hookRate: number | null;
  /** 50% ÷ 2s — does it hold past the midpoint. */
  holdRate: number | null;
  /** 100% ÷ 2s — do they finish. */
  completeRate: number | null;
}

/**
 * A video creative's viewer funnel (impressions → 2s → 25/50/75/100%) in the
 * dates shown (all-time with none), on the platforms that report video (Google is out, like every
 * creative breakdown). The rates are the SAME fragments as the Ads table, so
 * the creative page and its Ads row agree; the curve is the raw counts.
 */
export async function creativeVideoFunnel(
  creativeId: string,
  f: { from?: string; to?: string; includeExcluded?: boolean },
): Promise<CreativeVideoFunnel> {
  const acct = await getActiveAccountId();
  const conds: SQL[] = [
    eq(performanceRecords.accountId, acct),
    eq(performanceRecords.creativeId, creativeId),
    ...CREATIVE_SCOPE,
  ];
  // All-time without a range (the MCP's get_creative); the page always has one.
  if (f.from && f.to) conds.push(between(performanceRecords.date, f.from, f.to));
  if (!f.includeExcluded) conds.push(eq(performanceRecords.excludedFromAggregates, false));

  const [r] = await db
    .select({
      impressions: sumImpressions,
      v2s: sumVideoViews2s,
      v25: sumVideoViews25,
      v50: sumVideoViews50,
      v75: sumVideoViews75,
      v100: sumVideoViews100,
      hookRate,
      holdRate,
      completeRate,
    })
    .from(performanceRecords)
    .where(and(...conds));

  return {
    impressions: num(r?.impressions),
    v2s: num(r?.v2s),
    v25: num(r?.v25),
    v50: num(r?.v50),
    v75: num(r?.v75),
    v100: num(r?.v100),
    hookRate: numOrNull(r?.hookRate),
    holdRate: numOrNull(r?.holdRate),
    completeRate: numOrNull(r?.completeRate),
  };
}
