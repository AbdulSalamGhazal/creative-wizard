import { and, asc, between, desc, eq, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  campaigns,
  creatives,
  creativeAngles,
  landingPages,
  parentCampaigns,
  performanceRecords,
  products,
  platformEnum,
  creativeStatusEnum,
  creativeTypeEnum,
  uploadBatches,
} from "@/db/schema";
import { creativeStatusMap, statusFor } from "@/db/queries/creative-status";
import type { CreativeStatus } from "@/lib/creative-status";
import { FATIGUE_WINDOWS, type FatigueWindowSums } from "@/lib/launch-fatigue";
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
  periodStart,
  roas,
  sumAddPayment,
  sumAddToCart,
  sumClicks,
  sumConversionValue,
  sumConversions,
  sumImpressions,
  sumLandingPageViews,
  sumSpend,
  voc,
  scopedMetrics,
  cvrComponents,
} from "@/lib/metrics";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { AD_NETWORKS, AD_NETWORK_LABEL, adNetwork, type AdNetwork } from "@/lib/campaign";
import {
  computeDelta,
  prevPeriod,
  type Delta,
} from "@/lib/period";
import { fillDailyGaps } from "@/lib/time-series";
import { getActiveAccountId } from "@/lib/tenant";
import { sortStages } from "@/lib/funnel-stages";

type Platform = (typeof platformEnum)[number];

/**
 * FUNNEL SCOPE (google, phase 2). The funnel surfaces are all-or-nothing on
 * google — it reports no funnel steps, so it appears on none of them. This
 * predicate is the one place that says so for `db/queries/performance.ts`;
 * `db/queries/funnel.ts` applies the same rule to /funnel's own queries.
 * Derived from PLATFORMS_WITH_CREATIVES, never a "google" literal.
 */
const FUNNEL_PLATFORMS: SQL = inArray(performanceRecords.platform, [
  ...PLATFORMS_WITH_CREATIVES,
]);
/** CPM/CTR over those platforms only — the funnel card's own two rates. */
const funnelScoped = scopedMetrics(FUNNEL_PLATFORMS);
type CreativeType = (typeof creativeTypeEnum)[number];
/** The OLD, now-frozen manual status enum. Only kept for the (unused)
 *  `KpiFilters.statuses` field — the dynamic status comes from
 *  `@/lib/creative-status` via `CreativeStatus`. */
type FrozenStatus = (typeof creativeStatusEnum)[number];

export interface KpiFilters {
  from?: string; // ISO date YYYY-MM-DD; omit for all-time
  to?: string; // ISO date YYYY-MM-DD; omit for all-time
  productIds?: string[];
  platforms?: Platform[];
  types?: CreativeType[];
  /** No longer applied — the dynamic status can't be a SQL WHERE. Kept so
   *  existing callers that still pass it don't break. */
  statuses?: FrozenStatus[];
  angles?: string[];
  creativeIds?: string[];
  /** Registered landing pages to include (records whose ad name carried the
   *  page's ` @code`) — the landing page detail page's scope. */
  landingPageIds?: string[];
  /** Also include records with NO landing code — the product's own page.
   *  With `landingPageIds`, the two OR together (Compare's "Product page"). */
  ownLandingPage?: boolean;
  /** Combined "Campaign ➤ Adset" values to include (used by Compare sides). */
  campaignNames?: string[];
  /**
   * CAMPAIGNS to include (`parent_campaigns` ids, 2026-11): every record of
   * every ad set under them. With `campaignNames` the two AND together — the
   * chosen ad sets INSIDE the chosen campaigns.
   */
  parentCampaignIds?: string[];
  includeExcluded?: boolean;
}

export interface Kpis {
  spend: number | null;
  impressions: number | null;
  clicks: number | null;
  conversions: number | null;
  conversionValue: number | null;
  ctr: number | null;
  cpm: number | null;
  cpc: number | null;
  cpa: number | null;
  roas: number | null;
  cvr: number | null;
  voc: number | null;
  landingPageViews: number | null;
  hookRate: number | null;
  holdRate: number | null;
  /** Funnel-step sums and two more derived rates the Compare totals table
   *  OFFERS (defaultHidden) — riding the same SELECT, no extra scan. NULL when
   *  no row in scope reported the step (NULL ≠ 0). */
  addToCart: number | null;
  addPayment: number | null;
  completeRate: number | null;
  aov: number | null;
  /**
   * CPM and CTR restricted to the platforms that report a funnel (google
   * excluded — see FUNNEL_PLATFORMS). ONLY the funnel-rates card reads these:
   * its four tiles must tell one story, and `voc`/`cvr` are already
   * google-free through the lib/metrics guard. Everywhere else uses `cpm` /
   * `ctr`, which include every platform — that is the brand-level truth.
   */
  funnelCpm: number | null;
  funnelCtr: number | null;
}

export interface PlatformMixRow {
  platform: Platform;
  spend: number;
  impressions: number;
  clicks: number;
  /**
   * Component sum — lets consumers derive VOC (LPV/clicks) + CvR (conv/LPV)
   * weighted totals from sums rather than averaging per-row ratios. NULL when
   * the platform never reported landing-page views at all (google): "not
   * measured" is not "measured zero", and only NULL renders as "—" and keeps
   * the row out of both sides of a JS-side ratio (`lib/funnel-totals.ts`).
   */
  landingPageViews: number | null;
  conversions: number | null;
  conversionValue: number;
  cpm: number | null;
  ctr: number | null;
  voc: number | null;
  cvr: number | null;
  cpa: number | null;
  roas: number | null;
}

export interface ProductMixRow {
  productId: string;
  productName: string;
  spend: number;
  impressions: number;
  conversions: number | null;
}

export interface AngleMixRow {
  angle: string;
  spend: number;
  impressions: number;
  conversions: number | null;
}

export interface LeaderboardRow {
  creativeId: string;
  name: string;
  productName: string;
  type: CreativeType;
  status: CreativeStatus;
  /** Creative identity the table OFFERS (defaultHidden) — columns of the
   *  `creatives` row this query already joins, no extra scan. */
  priority: number | null;
  stages: string[];
  launchDate: string | null;
  thumbnailUrl: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number | null;
  conversionValue: number | null;
  /** NULL = no platform in scope reported LP views (google) — never 0. */
  landingPageViews: number | null;
  cpm: number | null;
  cpc: number | null;
  ctr: number | null;
  voc: number | null;
  cvr: number | null;
  cpa: number | null;
  roas: number | null;
  hookRate: number | null;
  holdRate: number | null;
  /** Daily-spend series across the filter window, ordered ASC by date. Only
   *  populated for the ranking-candidate pool (see creativeLeaderboard). */
  sparkline: number[];
}

const num = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);

/** Build the WHERE/JOIN scaffolding shared by every aggregation query. */
async function buildBaseConditions(filters: KpiFilters): Promise<{
  conditions: SQL[];
  needsCreativeJoin: boolean;
  needsAngleJoin: boolean;
  /** The active brand the conditions are scoped to. */
  acct: string;
}> {
  const acct = await getActiveAccountId();
  const conditions: SQL[] = [eq(performanceRecords.accountId, acct)];

  if (filters.from && filters.to) {
    conditions.push(between(performanceRecords.date, filters.from, filters.to));
  }
  if (!filters.includeExcluded) {
    conditions.push(eq(performanceRecords.excludedFromAggregates, false));
  }
  if (filters.platforms && filters.platforms.length > 0) {
    conditions.push(inArray(performanceRecords.platform, filters.platforms));
  }
  if (filters.creativeIds && filters.creativeIds.length > 0) {
    conditions.push(inArray(performanceRecords.creativeId, filters.creativeIds));
  }
  // Rides `perf_landing_page_idx`. Record-level, so no join and no fan-out.
  // "Product page" (no @code) is the NULL landing page; with registered
  // pages chosen too, the side is their union.
  {
    const lpConds: SQL[] = [];
    if (filters.landingPageIds && filters.landingPageIds.length > 0) {
      lpConds.push(inArray(performanceRecords.landingPageId, filters.landingPageIds));
    }
    if (filters.ownLandingPage) lpConds.push(isNull(performanceRecords.landingPageId));
    if (lpConds.length === 1) conditions.push(lpConds[0]!);
    else if (lpConds.length > 1) conditions.push(or(...lpConds)!);
  }
  if (filters.campaignNames && filters.campaignNames.length > 0) {
    const campIds = await db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(
        and(
          eq(campaigns.accountId, acct),
          inArray(campaigns.name, filters.campaignNames),
        ),
      );
    conditions.push(
      inArray(
        performanceRecords.campaignId,
        campIds.map((c) => c.id),
      ),
    );
  }

  // A whole CAMPAIGN = the records of its ad sets. A subquery, not a join (no
  // fan-out, no second round-trip), and account-scoped on its own: an id from
  // another brand matches no ad set here.
  if (filters.parentCampaignIds && filters.parentCampaignIds.length > 0) {
    conditions.push(
      sql`${performanceRecords.campaignId} IN (
        SELECT ${campaigns.id} FROM ${campaigns}
        WHERE ${campaigns.accountId} = ${acct}
          AND ${inArray(campaigns.parentId, filters.parentCampaignIds)}
      )`,
    );
  }

  // NOTE: `filters.statuses` (the OLD manual status enum) is intentionally NOT
  // applied. Status is now DERIVED dynamically (spend-based) and can't be
  // expressed as a SQL WHERE here, so the aggregate views no longer filter by
  // it. The field is kept on KpiFilters for caller compatibility only.
  const needsCreativeJoin =
    (filters.productIds && filters.productIds.length > 0) ||
    (filters.types && filters.types.length > 0);

  if (needsCreativeJoin) {
    if (filters.productIds && filters.productIds.length > 0) {
      conditions.push(inArray(creatives.productId, filters.productIds));
    }
    if (filters.types && filters.types.length > 0) {
      conditions.push(inArray(creatives.type, filters.types));
    }
  }

  // Angle filter via a correlated EXISTS, NOT a JOIN. A creative can carry several
  // angles, so JOINing creative_angles fans out its performance rows (one copy per
  // matching angle) and inflates every SUM — e.g. a 2-angle creative filtered by
  // both angles would double its spend. EXISTS matches each row at most once.
  if (filters.angles && filters.angles.length > 0) {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM ${creativeAngles} WHERE ${creativeAngles.creativeId} = ${performanceRecords.creativeId} AND ${inArray(creativeAngles.angle, filters.angles)})`,
    );
  }

  return {
    conditions,
    needsCreativeJoin: needsCreativeJoin ?? false,
    // Angles are handled via EXISTS above (no join → no fan-out). Always false now;
    // the callers' `if (needsAngleJoin) innerJoin(creativeAngles)` blocks never fire.
    needsAngleJoin: false,
    acct,
  };
}

/**
 * A CAMPAIGN's key in a breakdown (2026-11): its name — and, only when the
 * brand has the SAME name on another ad network (a name is unique per
 * network, not per brand), "Name (Network)", so two campaigns never share a
 * key. Read with `parent_campaigns` joined and its id, name and network in
 * the GROUP BY (`breakdownDim`).
 */
function parentCampaignKey(acct: string, platforms?: readonly string[]): SQL<string> {
  // Scoped to ONE network (a platform filter that is all Meta, or one other
  // platform — always the case on the one-platform Dashboard), a name is
  // already unique: no suffix to compute, and none to read.
  const networks = new Set((platforms ?? []).map((p) => adNetwork(p)));
  if (networks.size === 1 && !networks.has(null)) {
    return sql<string>`${parentCampaigns.name}::text`;
  }
  const networkLabel = sql.join(
    AD_NETWORKS.map((n) => sql`WHEN ${n} THEN ${AD_NETWORK_LABEL[n]}`),
    sql` `,
  );
  return sql<string>`CASE WHEN (
      SELECT count(*) FROM parent_campaigns pc2
      WHERE pc2.account_id = ${acct} AND pc2.name = ${parentCampaigns.name}
    ) > 1
    THEN ${parentCampaigns.name} || ' (' || (CASE ${parentCampaigns.network}::text ${networkLabel} ELSE ${parentCampaigns.network}::text END) || ')'
    ELSE ${parentCampaigns.name}::text END`;
}

/**
 * What a breakdown DIMENSION groups by, in one place for every query that
 * takes one: the platform, the AD SET (`campaign` — its stored name), or the
 * CAMPAIGN (`parent_campaign` — every record of every ad set under it, one
 * group, so its figures are component sums and never a roll-up of ad-set
 * ratios). An ad set the reconcile hasn't given a campaign yet is left out of
 * the campaign dimension, the Campaigns list's own rule.
 */
function breakdownDim(
  dimension: BreakdownDimension,
  acct: string,
  /** The query's platform filter — decides whether a campaign key needs its network. */
  platforms?: readonly string[],
): { key: SQL<string> | AnyPgColumn; groupBy: AnyPgColumn[]; campaigns: boolean; parents: boolean } {
  if (dimension === "platform") {
    return { key: performanceRecords.platform, groupBy: [performanceRecords.platform], campaigns: false, parents: false };
  }
  if (dimension === "campaign") {
    return { key: campaigns.name, groupBy: [campaigns.name], campaigns: true, parents: false };
  }
  return {
    key: parentCampaignKey(acct, platforms),
    groupBy: [parentCampaigns.id, parentCampaigns.name, parentCampaigns.network],
    campaigns: true,
    parents: true,
  };
}

/**
 * First-ever record date PER PLATFORM for a filter set, unbounded by the window
 * — the per-platform leading anchor for the dashboard's ungrouped platform
 * lines. A platform absent from the map has no data in the filter set.
 */
export async function filteredPlatformFirstDays(
  filters: KpiFilters,
): Promise<Partial<Record<Platform, string>>> {
  const { conditions, needsCreativeJoin } = await buildBaseConditions({
    ...filters,
    from: undefined,
    to: undefined,
  });
  // One MIN per platform, each an index probe on `perf_account_platform_
  // date_idx` (W2-9, 2026-10) instead of a GROUP BY over every matching row of
  // the brand. Same conditions, so the same answer; a platform the filter
  // excludes simply finds nothing.
  let first = db
    .select({ min: sql<string | null>`MIN(${performanceRecords.date})` })
    .from(performanceRecords)
    .$dynamic();
  if (needsCreativeJoin) {
    first = first.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  const perPlatform = first.where(
    and(...conditions, sql`${performanceRecords.platform} = p.platform`),
  );
  const rows = await db.execute<{ platform: string; min: string | null }>(sql`
    SELECT p.platform, (${perPlatform})::text AS min
      FROM unnest(${sql.param([...platformEnum])}::varchar[]) AS p(platform)`);
  const out: Partial<Record<Platform, string>> = {};
  for (const r of rows) if (r.min) out[r.platform as Platform] = r.min;
  return out;
}

/**
 * KPI aggregates for the Overview tiles.
 *
 * Honors every dashboard filter via URL searchParams (see tech-spec §8.1).
 * All blended/derived metrics come from `lib/metrics.ts` (weighted via
 * component sums per §8.2). Default filter strips rows with
 * `excluded_from_aggregates = true`; pass `includeExcluded` to drop that
 * filter for diagnostic views.
 */
/** The columns every KPI read selects — ONE list, so a grouped read can never drift from the tiles. */
const KPI_COLUMNS = {
  spend: sumSpend,
  impressions: sumImpressions,
  clicks: sumClicks,
  conversions: sumConversions,
  conversionValue: sumConversionValue,
  ctr,
  cpm,
  cpc,
  cpa,
  roas,
  cvr,
  voc,
  landingPageViews: sumLandingPageViews,
  hookRate,
  holdRate,
  addToCart: sumAddToCart,
  addPayment: sumAddPayment,
  completeRate,
  aov,
  funnelCpm: funnelScoped.cpm,
  funnelCtr: funnelScoped.ctr,
};

function kpisOf(row: Partial<Record<keyof Kpis, unknown>> | undefined): Kpis {
  return {
    spend: num(row?.spend),
    impressions: num(row?.impressions),
    clicks: num(row?.clicks),
    conversions: num(row?.conversions),
    conversionValue: num(row?.conversionValue),
    ctr: num(row?.ctr),
    cpm: num(row?.cpm),
    cpc: num(row?.cpc),
    cpa: num(row?.cpa),
    roas: num(row?.roas),
    cvr: num(row?.cvr),
    voc: num(row?.voc),
    landingPageViews: num(row?.landingPageViews),
    hookRate: num(row?.hookRate),
    holdRate: num(row?.holdRate),
    addToCart: num(row?.addToCart),
    addPayment: num(row?.addPayment),
    completeRate: num(row?.completeRate),
    aov: num(row?.aov),
    funnelCpm: num(row?.funnelCpm),
    funnelCtr: num(row?.funnelCtr),
  };
}

export async function kpis(filters: KpiFilters): Promise<Kpis> {
  const { conditions, needsCreativeJoin, needsAngleJoin } =
    await buildBaseConditions(filters);

  let q = db.select(KPI_COLUMNS).from(performanceRecords).$dynamic();

  if (needsCreativeJoin || needsAngleJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q.where(and(...conditions));
  return kpisOf(rows[0]);
}

/** What `kpisBy` can group the same KPI read by. `campaign` = the AD SET, `parent_campaign` = the CAMPAIGN. */
export type KpiDimension =
  | "day"
  | "week"
  | "month"
  | "platform"
  | "campaign"
  | "parent_campaign"
  | "creative"
  | "product"
  | "landing_page";

/** A record with no ` @code` ran to the product's own page. */
export const OWN_LANDING_PAGE_LABEL = "Product page";

export interface KpisByRow extends Kpis {
  /** One key and one label per dimension asked for, in that order. */
  keys: string[];
  labels: string[];
}

/**
 * The KPI tiles' own read, GROUPED (2026-12-31, Reports' tables and split
 * charts): the same columns as `kpis`, so every figure of a group is a
 * weighted sum of that group's records — never a roll-up of finer ratios.
 * One scan however many groups. A period dimension uses the house
 * `periodStart` (Sunday-start weeks). Ordered by spend, highest first.
 */
export async function kpisBy(
  filters: KpiFilters,
  dimensions: readonly KpiDimension[],
  /** Read every date as this many days later (a comparison period, keyed by the dates it is compared with). */
  shiftDays = 0,
): Promise<KpisByRow[]> {
  const { conditions, acct } = await buildBaseConditions(filters);
  const has = (d: KpiDimension) => dimensions.includes(d);
  const needCampaigns = has("campaign") || has("parent_campaign");
  const needProducts = has("product");
  const productScoped = !!(filters.productIds?.length || filters.types?.length);
  const needCreatives = has("creative") || needProducts || productScoped;

  const dim = (d: KpiDimension): { key: SQL<string>; label: SQL<string>; groupBy: Array<SQL | AnyPgColumn> } => {
    switch (d) {
      case "day":
      case "week":
      case "month": {
        const start = periodStart(d, shiftDays);
        return { key: start, label: start, groupBy: [start] };
      }
      case "platform": {
        const platform = sql<string>`${performanceRecords.platform}::text`;
        return { key: platform, label: platform, groupBy: [performanceRecords.platform] };
      }
      case "campaign":
        return {
          key: sql<string>`${campaigns.id}::text`,
          label: sql<string>`${campaigns.name}::text`,
          groupBy: [campaigns.id, campaigns.name],
        };
      case "parent_campaign":
        return {
          key: sql<string>`${parentCampaigns.id}::text`,
          label: parentCampaignKey(acct, filters.platforms),
          groupBy: [parentCampaigns.id, parentCampaigns.name, parentCampaigns.network],
        };
      case "creative":
        return {
          key: sql<string>`${creatives.id}::text`,
          label: sql<string>`${creatives.name}::text`,
          groupBy: [creatives.id, creatives.name],
        };
      case "product":
        return {
          key: sql<string>`${products.id}::text`,
          label: sql<string>`${products.name}::text`,
          groupBy: [products.id, products.name],
        };
      case "landing_page":
        return {
          key: sql<string>`COALESCE(${landingPages.id}::text, '')`,
          label: sql<string>`COALESCE(${landingPages.name}::text, ${OWN_LANDING_PAGE_LABEL})`,
          groupBy: [landingPages.id, landingPages.name],
        };
    }
  };
  const dims = dimensions.map(dim);
  const keyCols: Record<string, SQL<string>> = {};
  dims.forEach((d, i) => {
    keyCols[`k${i}`] = d.key;
    keyCols[`l${i}`] = d.label;
  });

  let q = db
    .select({ ...keyCols, ...KPI_COLUMNS })
    .from(performanceRecords)
    .$dynamic();
  if (needCreatives) q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  if (needProducts) q = q.innerJoin(products, eq(products.id, creatives.productId));
  if (needCampaigns) q = q.innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId));
  if (has("parent_campaign")) q = q.innerJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId));
  if (has("landing_page")) q = q.leftJoin(landingPages, eq(landingPages.id, performanceRecords.landingPageId));

  const rows = await q
    .where(and(...conditions))
    .groupBy(...dims.flatMap((d) => d.groupBy))
    .orderBy(desc(sumSpend));

  return rows.map((r) => {
    const raw = r as Record<string, unknown>;
    return {
      ...kpisOf(raw),
      keys: dims.map((_, i) => String(raw[`k${i}`] ?? "")),
      labels: dims.map((_, i) => String(raw[`l${i}`] ?? "")),
    };
  });
}


export interface DailyMetricRow {
  date: string;
  platform: Platform;
  spend: number;
  impressions: number;
  clicks: number;
  landingPageViews: number;
  conversions: number | null;
  conversionValue: number;
  cpm: number | null;
  ctr: number | null;
  voc: number | null;
  cvr: number | null;
  cpa: number | null;
  roas: number | null;
}

/**
 * Per (date, platform) metrics for the perf line chart — one weighted figure
 * per metric per platform per day, so the chart can switch which metric it
 * plots client-side. Ratios are recombined from component sums in SQL (never an
 * average of per-row ratios). Honours the usual filters via buildBaseConditions.
 *
 * Pass `edges` (per-platform leading/trailing bounds, already clamped to the
 * requested window by the caller — see `resolvePlatformBounds` in
 * db/queries/series-bounds.ts) to also draw a paused platform's trailing zeros
 * up to THAT platform's own data horizon, and leading zeros back to the window
 * start for a platform that existed before it. Omit for interior-only fill.
 */
export async function creativeDailyMetrics(
  filters: KpiFilters,
  edges?: {
    fillFrom?: Partial<Record<Platform, string>>;
    fillTo?: Partial<Record<Platform, string>>;
  },
): Promise<DailyMetricRow[]> {
  const { conditions, needsCreativeJoin, needsAngleJoin } =
    await buildBaseConditions(filters);

  let q = db
    .select({
      date: performanceRecords.date,
      platform: performanceRecords.platform,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      landingPageViews: sumLandingPageViews,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      cpm,
      ctr,
      voc,
      cvr,
      cpa,
      roas,
    })
    .from(performanceRecords)
    .$dynamic();

  if (needsCreativeJoin || needsAngleJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q
    .where(and(...conditions))
    .groupBy(performanceRecords.date, performanceRecords.platform)
    .orderBy(performanceRecords.date);

  // Fill interior no-data days PER PLATFORM: 0 for sums, null for ratios so
  // the perf line breaks across the gap instead of inventing a 0%.
  return fillDailyGaps(
    rows.map((r) => ({
      date: r.date,
      platform: r.platform as Platform,
      spend: Number(r.spend ?? 0),
      impressions: Number(r.impressions ?? 0),
      clicks: Number(r.clicks ?? 0),
      landingPageViews: Number(r.landingPageViews ?? 0),
      conversions: num(r.conversions),
      conversionValue: Number(r.conversionValue ?? 0),
      cpm: num(r.cpm),
      ctr: num(r.ctr),
      voc: num(r.voc),
      cvr: num(r.cvr),
      cpa: num(r.cpa),
      roas: num(r.roas),
    })),
    {
      dateKey: "date",
      groupKey: "platform",
      additiveKeys: [
        "spend",
        "impressions",
        "clicks",
        "landingPageViews",
        "conversions",
        "conversionValue",
      ],
      ratioKeys: ["cpm", "ctr", "voc", "cvr", "cpa", "roas"],
      fillFrom: edges?.fillFrom
        ? (p) => edges.fillFrom![p as Platform]
        : undefined,
      fillTo: edges?.fillTo ? (p) => edges.fillTo![p as Platform] : undefined,
    },
  );
}

/**
 * All creatives over the filter window with their full metric set, for the
 * dashboard leaderboard table — the client re-ranks (by spend / CPM / CTR / VOC
 * / CvR / ROAS) and slices the top N, so the whole candidate set is returned,
 * not a pre-sliced top-N. Joins creatives + products for the human-readable
 * names. Daily-spend sparklines are fetched only for the ranking-candidate pool
 * (the union of the top 12 by each rankable metric), so any displayed row has
 * its trend without pulling daily rows for every creative.
 */
export async function creativeLeaderboard(
  filters: KpiFilters,
  minSpend = 300,
): Promise<LeaderboardRow[]> {
  const { conditions, needsAngleJoin } = await buildBaseConditions(filters);

  let q = db
    .select({
      creativeId: creatives.id,
      name: creatives.name,
      productName: products.name,
      type: creatives.type,
      // Identity fields for the table's opt-in columns — the joined creative's
      // own columns, functionally dependent on the GROUP BY's PK.
      priority: creatives.priority,
      stages: creatives.stages,
      launchDate: creatives.launchDate,
      thumbnailUrl: creatives.thumbnailUrl,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      landingPageViews: sumLandingPageViews,
      cpm,
      cpc,
      ctr,
      voc,
      cvr,
      cpa,
      roas,
      hookRate,
      holdRate,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(products, eq(products.id, creatives.productId))
    .$dynamic();

  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const raw = await q
    .where(and(...conditions))
    .groupBy(
      creatives.id,
      creatives.name,
      products.name,
      creatives.type,
      creatives.priority,
      creatives.stages,
      creatives.launchDate,
      creatives.thumbnailUrl,
    )
    .orderBy(desc(sumSpend));

  const base = raw
    .map((r) => ({
      creativeId: r.creativeId,
      name: r.name,
      productName: r.productName,
      type: r.type as CreativeType,
      priority: r.priority,
      // Stored unordered; presented in funnel order like every other surface.
      stages: sortStages(r.stages ?? []),
      launchDate: r.launchDate,
      thumbnailUrl: r.thumbnailUrl,
      spend: Number(r.spend ?? 0),
      impressions: Number(r.impressions ?? 0),
      clicks: Number(r.clicks ?? 0),
      conversions: num(r.conversions),
      conversionValue: num(r.conversionValue),
      landingPageViews: num(r.landingPageViews),
      cpm: num(r.cpm),
      cpc: num(r.cpc),
      ctr: num(r.ctr),
      voc: num(r.voc),
      cvr: num(r.cvr),
      cpa: num(r.cpa),
      roas: num(r.roas),
      hookRate: num(r.hookRate),
      holdRate: num(r.holdRate),
    }))
    // Spend floor: creatives below it carry too little signal to rank on (a $5
    // creative shouldn't top the CTR/ROAS board), so they're dropped before
    // both the candidate pool and the client-side ranking.
    .filter((r) => r.spend >= minSpend);

  // Candidate pool = union of the top 12 by each rankable metric.
  const RANK: Array<{
    pick: (r: (typeof base)[number]) => number | null;
    lower?: boolean;
  }> = [
    { pick: (r) => r.spend },
    { pick: (r) => r.cpm, lower: true },
    { pick: (r) => r.ctr },
    { pick: (r) => r.voc },
    { pick: (r) => r.cvr },
    { pick: (r) => r.roas },
  ];
  const pool = new Set<string>();
  for (const { pick, lower } of RANK) {
    [...base]
      .filter((r) => pick(r) !== null)
      .sort((a, b) => (lower ? pick(a)! - pick(b)! : pick(b)! - pick(a)!))
      .slice(0, 12)
      .forEach((r) => pool.add(r.creativeId));
  }

  const sMap = await creativeStatusMap();

  const seriesByCreative = new Map<string, number[]>();
  const poolIds = [...pool];
  if (poolIds.length > 0) {
    // Mirror the base query's record-level scope so the sparkline can't diverge
    // from the aggregate: account (defense-in-depth), date, excluded, platform,
    // and campaign. (Creative-level filters — product/type/angle — are already
    // baked into poolIds, which is a subset of the filtered `base`.)
    const acct = await getActiveAccountId();
    const sparkConditions: SQL[] = [
      inArray(performanceRecords.creativeId, poolIds),
      eq(performanceRecords.accountId, acct),
    ];
    if (filters.from && filters.to) {
      sparkConditions.push(
        between(performanceRecords.date, filters.from, filters.to),
      );
    }
    if (!filters.includeExcluded) {
      sparkConditions.push(eq(performanceRecords.excludedFromAggregates, false));
    }
    if (filters.platforms && filters.platforms.length > 0) {
      sparkConditions.push(
        inArray(performanceRecords.platform, filters.platforms),
      );
    }
    if (filters.campaignNames && filters.campaignNames.length > 0) {
      const campIds = await db
        .select({ id: campaigns.id })
        .from(campaigns)
        .where(
          and(
            eq(campaigns.accountId, acct),
            inArray(campaigns.name, filters.campaignNames),
          ),
        );
      sparkConditions.push(
        inArray(
          performanceRecords.campaignId,
          campIds.map((c) => c.id),
        ),
      );
    }
    const sparkRows = await db
      .select({
        creativeId: performanceRecords.creativeId,
        date: performanceRecords.date,
        spend: sumSpend,
      })
      .from(performanceRecords)
      .where(and(...sparkConditions))
      .groupBy(performanceRecords.creativeId, performanceRecords.date)
      .orderBy(performanceRecords.creativeId, performanceRecords.date);
    // Fill interior no-spend days with 0 per creative so a sparkline shows the
    // dip instead of silently compressing the time axis.
    const sparkFilled = fillDailyGaps(
      sparkRows.map((r) => ({
        creativeId: r.creativeId,
        date: r.date,
        spend: Number(r.spend ?? 0),
      })),
      { dateKey: "date", groupKey: "creativeId", additiveKeys: ["spend"] },
    );
    for (const r of sparkFilled) {
      const list = seriesByCreative.get(r.creativeId) ?? [];
      list.push(r.spend);
      seriesByCreative.set(r.creativeId, list);
    }
  }

  return base.map((r) => ({
    ...r,
    status: statusFor(sMap, r.creativeId).general,
    sparkline: seriesByCreative.get(r.creativeId) ?? [],
  }));
}

/**
 * Spend per platform for the platform-mix donut. Always returns one row per
 * platform that has at least one record after filtering. Ordered by spend
 * descending so the donut renders biggest-slice-first.
 */
export async function platformMix(
  filters: KpiFilters,
): Promise<PlatformMixRow[]> {
  const { conditions, needsCreativeJoin, needsAngleJoin } =
    await buildBaseConditions(filters);

  let q = db
    .select({
      platform: performanceRecords.platform,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      landingPageViews: sumLandingPageViews,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      cpm,
      ctr,
      voc,
      cvr,
      cpa,
      roas,
    })
    .from(performanceRecords)
    .$dynamic();

  if (needsCreativeJoin || needsAngleJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q
    .where(and(...conditions))
    .groupBy(performanceRecords.platform)
    .orderBy(desc(sumSpend));

  return rows.map((r) => ({
    platform: r.platform as Platform,
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    clicks: Number(r.clicks ?? 0),
    landingPageViews: num(r.landingPageViews),
    conversions: num(r.conversions),
    conversionValue: Number(r.conversionValue ?? 0),
    cpm: num(r.cpm),
    ctr: num(r.ctr),
    voc: num(r.voc),
    cvr: num(r.cvr),
    cpa: num(r.cpa),
    roas: num(r.roas),
  }));
}

export interface CampaignMixRow extends PlatformMixRow {
  /** The ad set's id — the key "Break down by" opens it with (2026-12). */
  campaignId: string;
  /** The AD SET's stored name: `Campaign ➤ Adset` (with platform suffix for IG/FB). */
  campaign: string;
  /** The CAMPAIGN that ad set sits under, and its network — the way up
   *  (2026-11): a PK join on the row the GROUP BY already has. */
  parentCampaign: string;
  network: AdNetwork;
  /** The campaign's objective — a column of the row the GROUP BY's PK
   *  (`campaigns.id`) already joins, offered as a defaultHidden column. */
  objective: string;
}

/**
 * Same shape as {@link platformMix} but one row per (platform, campaign) — the
 * per-platform totals broken out by campaign. Used by the creative detail page
 * to expand each platform row into its campaigns. Honours the same filters
 * (creativeIds, date range, excluded, account scope) via buildBaseConditions.
 */
export async function campaignMix(
  filters: KpiFilters,
): Promise<CampaignMixRow[]> {
  const { conditions, needsCreativeJoin, needsAngleJoin } =
    await buildBaseConditions(filters);

  let q = db
    .select({
      platform: performanceRecords.platform,
      campaignId: campaigns.id,
      campaign: campaigns.name,
      parentCampaign: parentCampaigns.name,
      network: parentCampaigns.network,
      objective: campaigns.objective,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      landingPageViews: sumLandingPageViews,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      cpm,
      ctr,
      voc,
      cvr,
      cpa,
      roas,
    })
    .from(performanceRecords)
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    // Every ad set has its campaign (`parent_id` is NOT NULL).
    .innerJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId))
    .$dynamic();

  if (needsCreativeJoin || needsAngleJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q
    .where(and(...conditions))
    .groupBy(performanceRecords.platform, campaigns.id, parentCampaigns.id)
    .orderBy(desc(sumSpend));

  return rows.map((r) => ({
    platform: r.platform as Platform,
    campaignId: r.campaignId,
    campaign: r.campaign as string,
    parentCampaign: r.parentCampaign,
    network: r.network,
    objective: r.objective as string,
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    clicks: Number(r.clicks ?? 0),
    // NULL survives — see PlatformMixRow.landingPageViews.
    landingPageViews: num(r.landingPageViews),
    conversions: num(r.conversions),
    conversionValue: Number(r.conversionValue ?? 0),
    cpm: num(r.cpm),
    ctr: num(r.ctr),
    voc: num(r.voc),
    cvr: num(r.cvr),
    cpa: num(r.cpa),
    roas: num(r.roas),
  }));
}

export interface DailyRatesRow {
  date: string;
  cpm: number | null;
  ctr: number | null;
  voc: number | null;
  cvr: number | null;
}

/**
 * Per-day blended funnel rates (CPM / CTR / VOC / CvR) for the Dashboard's
 * funnel-rate sparklines. Each day's rate is the weighted ratio of that day's
 * component sums. Ordered by date.
 */
export async function dailyFunnelRates(
  filters: KpiFilters,
): Promise<DailyRatesRow[]> {
  const { conditions, needsCreativeJoin, needsAngleJoin } =
    await buildBaseConditions(filters);
  // The sparklines under the funnel-rates card must match the numbers above
  // them, so they share the card's google-free scope (phase 2).
  conditions.push(FUNNEL_PLATFORMS);

  let q = db
    .select({ date: performanceRecords.date, cpm, ctr, voc, cvr })
    .from(performanceRecords)
    .$dynamic();

  if (needsCreativeJoin || needsAngleJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q
    .where(and(...conditions))
    .groupBy(performanceRecords.date)
    .orderBy(performanceRecords.date);

  // Fill interior no-data days with null rates (undefined, line breaks) — a
  // fabricated 0% CTR on a day with zero impressions would be a lie.
  return fillDailyGaps(
    rows.map((r) => ({
      date: r.date,
      cpm: num(r.cpm),
      ctr: num(r.ctr),
      voc: num(r.voc),
      cvr: num(r.cvr),
    })),
    { dateKey: "date", additiveKeys: [], ratioKeys: ["cpm", "ctr", "voc", "cvr"] },
  );
}

export interface CreativeDimensionSpend {
  creativeId: string;
  key: string; // platform value or campaign name
  /** What the row is judged IN: the platform, the ad set's id or the
   *  campaign's id — the fair-test lookup key (db/queries/fair-test.ts). */
  entityId: string;
  spend: number;
}

/**
 * Each creative's spend per breakdown key over the SELECTED range — the
 * Dashboard's "Spend by rating" buckets it by the creative's Rate there over
 * the same dates (`db/queries/fair-test.ts`, 2026-12), so the old lookback
 * windows this query once carried are gone.
 */
export async function creativeDimensionSpend(
  filters: KpiFilters,
  dimension: BreakdownDimension,
): Promise<CreativeDimensionSpend[]> {
  const { conditions, needsCreativeJoin, needsAngleJoin, acct } = await buildBaseConditions(filters);
  const dim = breakdownDim(dimension, acct, filters.platforms);
  const columns: Record<string, SQL | AnyPgColumn> = {
    creativeId: performanceRecords.creativeId,
    key: dim.key,
    entityId:
      dimension === "platform"
        ? performanceRecords.platform
        : dimension === "campaign"
          ? campaigns.id
          : parentCampaigns.id,
    spend: sumSpend,
  };

  let q = db.select(columns).from(performanceRecords).$dynamic();
  if (needsCreativeJoin || needsAngleJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (dim.campaigns) {
    q = q.innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId));
  }
  if (dim.parents) {
    q = q.innerJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }
  const groupBy = dimension === "campaign" ? [...dim.groupBy, campaigns.id] : dim.groupBy;
  const rows = (await q
    .where(and(...conditions))
    .groupBy(performanceRecords.creativeId, ...groupBy)) as Array<Record<string, unknown>>;
  return rows
    .map((r) => ({
      creativeId: String(r.creativeId),
      key: String(r.key),
      entityId: String(r.entityId),
      spend: Number(r.spend ?? 0),
    }))
    .filter((r) => r.spend > 0);
}

/**
 * `campaign` is the AD SET (code's word — lib/campaign.ts "TWO LEVELS");
 * `parent_campaign` is the CAMPAIGN above it (2026-11).
 */
export type BreakdownDimension = "platform" | "campaign" | "parent_campaign";

export interface MetricBreakdownRow {
  /** Platform value (e.g. "instagram"), the ad set's stored name, or the
   *  campaign's name (`parentCampaignKey`). */
  key: string;
  spend: number;
  conversions: number | null;
  conversionValue: number | null;
  cpa: number | null;
  roas: number | null;
}

/**
 * Per-dimension metric breakdown for the Dashboard metric cards. Groups the
 * filtered records by EITHER platform OR campaign name and returns spend /
 * conversions / revenue / CPA / ROAS per group, ordered by spend desc. All
 * derived metrics use the canonical weighted fragments from `lib/metrics.ts`.
 *
 * `dimension = "campaign"` is used when the view is pinned to a single platform
 * (the filters already restrict to it), so the cards drill one level deeper.
 */
export async function metricBreakdown(
  filters: KpiFilters,
  dimension: BreakdownDimension,
): Promise<MetricBreakdownRow[]> {
  const { conditions, needsCreativeJoin, needsAngleJoin, acct } =
    await buildBaseConditions(filters);

  const dim = breakdownDim(dimension, acct, filters.platforms);

  let q = db
    .select({
      key: dim.key,
      spend: sumSpend,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      cpa,
      roas,
    })
    .from(performanceRecords)
    .$dynamic();

  if (needsCreativeJoin || needsAngleJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (dim.campaigns) {
    q = q.innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId));
  }
  if (dim.parents) {
    q = q.innerJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q
    .where(and(...conditions))
    .groupBy(...dim.groupBy)
    .orderBy(desc(sumSpend));

  return rows.map((r) => ({
    key: String(r.key),
    spend: Number(r.spend ?? 0),
    conversions: num(r.conversions),
    conversionValue: num(r.conversionValue),
    cpa: num(r.cpa),
    roas: num(r.roas),
  }));
}

export interface MetricOverTimeRow {
  date: string; // YYYY-MM-DD
  key: string; // platform value or campaign name
  spend: number;
  conversions: number | null;
  conversionValue: number | null;
  cpa: number | null;
  roas: number | null;
}

/**
 * Per-(date, dimension) metrics for the Dashboard's "X over time" line chart.
 * One row per (day, platform) — or (day, campaign) when the view is pinned to a
 * single platform — carrying every selectable metric so the client can switch
 * which one it plots without a refetch. Derived metrics use the canonical
 * weighted fragments. Ordered by date for a stable x-axis.
 */
export async function metricOverTime(
  filters: KpiFilters,
  dimension: BreakdownDimension,
  edges?: {
    fillFrom?: Partial<Record<string, string>>;
    fillTo?: Partial<Record<string, string>>;
  },
): Promise<MetricOverTimeRow[]> {
  const { conditions, needsCreativeJoin, needsAngleJoin, acct } =
    await buildBaseConditions(filters);

  const dim = breakdownDim(dimension, acct, filters.platforms);

  let q = db
    .select({
      date: performanceRecords.date,
      key: dim.key,
      spend: sumSpend,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      cpa,
      roas,
    })
    .from(performanceRecords)
    .$dynamic();

  if (needsCreativeJoin || needsAngleJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (dim.campaigns) {
    q = q.innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId));
  }
  if (dim.parents) {
    q = q.innerJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q
    .where(and(...conditions))
    .groupBy(performanceRecords.date, ...dim.groupBy)
    .orderBy(performanceRecords.date);

  // Fill interior no-data days PER DIMENSION KEY (platform/campaign): 0 for
  // sums, null for ratios so the dashboard line dips to zero / breaks instead
  // of skipping the day.
  return fillDailyGaps(
    rows.map((r) => ({
      date: r.date,
      key: String(r.key),
      spend: Number(r.spend ?? 0),
      conversions: num(r.conversions),
      conversionValue: num(r.conversionValue),
      cpa: num(r.cpa),
      roas: num(r.roas),
    })),
    {
      dateKey: "date",
      groupKey: "key",
      additiveKeys: ["spend", "conversions", "conversionValue"],
      ratioKeys: ["cpa", "roas"],
      // Per-key edge fill (platform dimension only — see the caller). Each
      // platform line trails to its own horizon / leads from its own first day.
      fillFrom: edges?.fillFrom
        ? (k) => edges.fillFrom![String(k)]
        : undefined,
      fillTo: edges?.fillTo ? (k) => edges.fillTo![String(k)] : undefined,
    },
  );
}

export interface TypeDimensionSpendRow {
  type: CreativeType;
  key: string; // platform value or campaign name
  spend: number;
}

/**
 * Spend per (creative type, dimension) for the Dashboard's type-mix lines —
 * each dimension's spend split across the creative types. Dimension is platform
 * normally, or campaign when the view is pinned to a single platform. Joins
 * creatives for the `type` column; honors all base filters.
 */
export async function typeDimensionSpend(
  filters: KpiFilters,
  dimension: BreakdownDimension,
): Promise<TypeDimensionSpendRow[]> {
  const { conditions, needsAngleJoin, acct } = await buildBaseConditions(filters);

  const dim = breakdownDim(dimension, acct, filters.platforms);

  let q = db
    .select({
      type: creatives.type,
      key: dim.key,
      spend: sumSpend,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .$dynamic();

  if (dim.campaigns) {
    q = q.innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId));
  }
  if (dim.parents) {
    q = q.innerJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q
    .where(and(...conditions))
    .groupBy(creatives.type, ...dim.groupBy);

  return rows.map((r) => ({
    type: r.type as CreativeType,
    key: String(r.key),
    spend: Number(r.spend ?? 0),
  }));
}

/**
 * Spend per product for the Overview product-mix donut. Always joins
 * creatives → products. Filters from `buildBaseConditions` apply; we just
 * always need the products join here.
 */
export async function productMix(
  filters: KpiFilters,
): Promise<ProductMixRow[]> {
  const { conditions, needsAngleJoin } = await buildBaseConditions(filters);

  let q = db
    .select({
      productId: products.id,
      productName: products.name,
      spend: sumSpend,
      impressions: sumImpressions,
      conversions: sumConversions,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(products, eq(products.id, creatives.productId))
    .$dynamic();

  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q
    .where(and(...conditions))
    .groupBy(products.id, products.name)
    .orderBy(desc(sumSpend));

  return rows.map((r) => ({
    productId: r.productId,
    productName: r.productName,
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    conversions: num(r.conversions),
  }));
}

/**
 * Spend per angle for the Overview angle-mix donut. Joins creative_angles, so a
 * creative's spend counts toward each angle it carries (intentional fan-out
 * — the same semantics as the Trends "By angle" rollup).
 */
export async function angleMix(filters: KpiFilters): Promise<AngleMixRow[]> {
  const acct = await getActiveAccountId();
  const conditions: SQL[] = [eq(performanceRecords.accountId, acct)];
  if (filters.from && filters.to) {
    conditions.push(between(performanceRecords.date, filters.from, filters.to));
  }
  if (!filters.includeExcluded) {
    conditions.push(eq(performanceRecords.excludedFromAggregates, false));
  }
  if (filters.platforms && filters.platforms.length > 0) {
    conditions.push(inArray(performanceRecords.platform, filters.platforms));
  }
  if (filters.creativeIds && filters.creativeIds.length > 0) {
    conditions.push(inArray(performanceRecords.creativeId, filters.creativeIds));
  }
  if (filters.landingPageIds && filters.landingPageIds.length > 0) {
    conditions.push(inArray(performanceRecords.landingPageId, filters.landingPageIds));
  }
  if (filters.productIds && filters.productIds.length > 0) {
    conditions.push(inArray(creatives.productId, filters.productIds));
  }
  if (filters.types && filters.types.length > 0) {
    conditions.push(inArray(creatives.type, filters.types));
  }
  // NOTE: `filters.statuses` is no longer applied — status is dynamic now.
  // When an angle filter is set we still group by angle; the filter narrows which
  // angles appear.
  if (filters.angles && filters.angles.length > 0) {
    conditions.push(inArray(creativeAngles.angle, filters.angles));
  }

  const rows = await db
    .select({
      angle: creativeAngles.angle,
      spend: sumSpend,
      impressions: sumImpressions,
      conversions: sumConversions,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(creativeAngles, eq(creativeAngles.creativeId, creatives.id))
    .where(and(...conditions))
    .groupBy(creativeAngles.angle)
    .orderBy(desc(sumSpend));

  return rows.map((r) => ({
    angle: r.angle,
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    conversions: num(r.conversions),
  }));
}

export type CompareMetric =
  | "spend"
  | "impressions"
  | "clicks"
  | "conversions"
  | "ctr"
  | "cvr"
  | "cpm"
  | "cpc"
  | "cpa"
  | "roas"
  | "hookRate";

export interface CompareSeriesPoint {
  creativeId: string;
  date: string;
  value: number | null;
}

export interface CompareTotalsRow {
  creativeId: string;
  creativeName: string;
  productName: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number | null;
  ctr: number | null;
  cpm: number | null;
  cpa: number | null;
  roas: number | null;
  hookRate: number | null;
}

function metricForCompare(m: CompareMetric): SQL<number> {
  switch (m) {
    case "spend":
      return sumSpend;
    case "impressions":
      return sumImpressions;
    case "clicks":
      return sumClicks;
    case "conversions":
      return sumConversions as SQL<number>;
    case "ctr":
      return ctr;
    case "cvr":
      return cvr;
    case "cpm":
      return cpm;
    case "cpc":
      return cpc;
    case "cpa":
      return cpa;
    case "roas":
      return roas;
    case "hookRate":
      return hookRate;
  }
}

/** Per-creative totals for the comparison table. */
export async function compareTotals(
  filters: KpiFilters & { creativeIds: string[] },
): Promise<CompareTotalsRow[]> {
  if (filters.creativeIds.length === 0) return [];
  const { conditions, needsAngleJoin } = await buildBaseConditions(filters);

  let q = db
    .select({
      creativeId: creatives.id,
      creativeName: creatives.name,
      productName: products.name,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      conversions: sumConversions,
      ctr,
      cpm,
      cpa,
      roas,
      hookRate,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(products, eq(products.id, creatives.productId))
    .$dynamic();

  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const rows = await q
    .where(and(...conditions))
    .groupBy(creatives.id, creatives.name, products.name);

  return rows.map((r) => ({
    creativeId: r.creativeId,
    creativeName: r.creativeName,
    productName: r.productName,
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    clicks: Number(r.clicks ?? 0),
    conversions: num(r.conversions),
    ctr: num(r.ctr),
    cpm: num(r.cpm),
    cpa: num(r.cpa),
    roas: num(r.roas),
    hookRate: num(r.hookRate),
  }));
}

// =====================================================================
// Period-over-period (Trends / Over time)
// =====================================================================

export interface KpisWithDelta {
  current: Kpis;
  previous: Kpis;
  delta: {
    spend: Delta;
    impressions: Delta;
    clicks: Delta;
    conversions: Delta;
    ctr: Delta;
    cpm: Delta;
    /** The funnel card's google-free CPM/CTR — see Kpis.funnelCpm. */
    funnelCpm: Delta;
    funnelCtr: Delta;
    cpc: Delta;
    cpa: Delta;
    roas: Delta;
    cvr: Delta;
    hookRate: Delta;
    holdRate: Delta;
  };
  /** ISO range of the prior window we compared against. */
  prevRange: { from: string; to: string };
}

/**
 * Run kpis() twice in parallel — once for the current window, once for the
 * immediately preceding window of equal length — and return both plus
 * per-metric deltas. Used by every Trends KPI tile.
 *
 * Requires `filters.from` and `filters.to` to be set (Trends views always
 * compare bounded windows; an all-time delta is meaningless).
 */
/**
 * The Dashboard's headline numbers, fetched ONCE per render and shared by the
 * tiles and the funnel card (W2-3, 2026-10 — both sections used to run the KPI
 * pair themselves). A bounded range gets the delta pair; an unbounded one the
 * plain totals.
 */
export async function dashboardKpis(
  filters: KpiFilters,
): Promise<{ k: Kpis; kd: KpisWithDelta | null }> {
  if (filters.from && filters.to) {
    const kd = await kpisWithDelta(filters as KpiFilters & { from: string; to: string });
    return { k: kd.current, kd };
  }
  return { k: await kpis(filters), kd: null };
}

export async function kpisWithDelta(
  filters: KpiFilters & { from: string; to: string },
): Promise<KpisWithDelta> {
  const prev = prevPeriod(filters.from, filters.to);

  const [current, previous] = await Promise.all([
    kpis(filters),
    kpis({ ...filters, from: prev.from, to: prev.to }),
  ]);

  return {
    current,
    previous,
    prevRange: prev,
    delta: {
      spend: computeDelta(current.spend, previous.spend),
      impressions: computeDelta(current.impressions, previous.impressions),
      clicks: computeDelta(current.clicks, previous.clicks),
      conversions: computeDelta(current.conversions, previous.conversions),
      ctr: computeDelta(current.ctr, previous.ctr),
      cpm: computeDelta(current.cpm, previous.cpm),
      funnelCpm: computeDelta(current.funnelCpm, previous.funnelCpm),
      funnelCtr: computeDelta(current.funnelCtr, previous.funnelCtr),
      cpc: computeDelta(current.cpc, previous.cpc),
      cpa: computeDelta(current.cpa, previous.cpa),
      roas: computeDelta(current.roas, previous.roas),
      cvr: computeDelta(current.cvr, previous.cvr),
      hookRate: computeDelta(current.hookRate, previous.hookRate),
      holdRate: computeDelta(current.holdRate, previous.holdRate),
    },
  };
}


export interface CompareDimensionRow {
  platform: Platform;
  /** The AD SET's stored name. */
  campaign: string;
  /** The CAMPAIGN the ad set sits under — null until the reconcile reaches it. */
  parentId: string | null;
  parentName: string | null;
  parentNetwork: AdNetwork | null;
  creativeId: string;
  creativeName: string;
  productName: string;
  /** The creative's product, type and angles — a side's folded picks (14.9). */
  productId: string;
  creativeType: CreativeType;
  creativeAngles: string[];
  /** The registered landing page the ads named (` @code`); null = the
   *  product's own page (no code). */
  landingPageId: string | null;
  landingPageName: string | null;
  landingPageCode: string | null;
}

/**
 * Distinct (platform, campaign, creative, landing page) combinations present
 * in the data — powers the cascading Platform → Campaign → Creative → Landing
 * page selectors on Compare.
 */
export async function compareDimensions({
  includeExcluded = false,
}: { includeExcluded?: boolean } = {}): Promise<CompareDimensionRow[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .selectDistinct({
      platform: performanceRecords.platform,
      campaign: campaigns.name,
      parentId: parentCampaigns.id,
      parentName: parentCampaigns.name,
      parentNetwork: parentCampaigns.network,
      creativeId: creatives.id,
      creativeName: creatives.name,
      productName: products.name,
      productId: creatives.productId,
      creativeType: creatives.type,
      landingPageId: performanceRecords.landingPageId,
      landingPageName: landingPages.name,
      landingPageCode: landingPages.code,
    })
    .from(performanceRecords)
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    .leftJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId))
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(products, eq(products.id, creatives.productId))
    .leftJoin(landingPages, eq(landingPages.id, performanceRecords.landingPageId))
    .where(
      and(
        eq(performanceRecords.accountId, acct),
        includeExcluded ? undefined : eq(performanceRecords.excludedFromAggregates, false),
        // Compare is CREATIVE-level and compares platforms on metrics google
        // doesn't report, so its rows stay out — which takes google's
        // platform and campaigns out of the pickers with them. The creatives
        // google names are ordinary creatives; they simply have no data on
        // the platforms Compare covers.
        FUNNEL_PLATFORMS,
      ),
    )
    .orderBy(
      asc(performanceRecords.platform),
      asc(campaigns.name),
      asc(creatives.name),
    );
  // The angles in a second, small read — a join would fan the rows out.
  const ids = [...new Set(rows.map((r) => r.creativeId))];
  const angleRows = ids.length
    ? await db
        .select({ creativeId: creativeAngles.creativeId, angle: creativeAngles.angle })
        .from(creativeAngles)
        .where(inArray(creativeAngles.creativeId, ids))
    : [];
  const anglesOf = new Map<string, string[]>();
  for (const a of angleRows) {
    const list = anglesOf.get(a.creativeId) ?? [];
    list.push(a.angle);
    anglesOf.set(a.creativeId, list);
  }
  return rows.map((r) => ({
    platform: r.platform as Platform,
    campaign: r.campaign,
    parentId: r.parentId,
    parentName: r.parentName,
    parentNetwork: r.parentNetwork,
    creativeId: r.creativeId,
    creativeName: r.creativeName,
    productName: r.productName,
    productId: r.productId,
    creativeType: r.creativeType as CreativeType,
    creativeAngles: anglesOf.get(r.creativeId) ?? [],
    landingPageId: r.landingPageId,
    landingPageName: r.landingPageName,
    landingPageCode: r.landingPageCode,
  }));
}

export interface CompareSidePoint {
  date: string;
  value: number | null;
}

/**
 * Every chosen metric's daily series for ONE Compare side, aggregated across
 * the side's filter (platforms / campaigns / creatives). Each `value` is that
 * metric per day, weighted via component sums.
 *
 * ONE scan per side, not one per side × metric: every metric is a column of
 * the same `GROUP BY date`, so the WHERE, the groups and each metric's
 * expression are exactly what a single-metric query would run (a page of
 * 3 sides × 6 blocks went from 18 series queries to 3).
 * EXEMPT from fillDailyGaps: the compare chart may align sides by day-INDEX
 * since each side's first data day, so the chart fills the empty days itself
 * (`compareChartRows`, lib/compare-rows).
 */
export async function compareSideSeries(
  filters: KpiFilters & { metrics: readonly CompareMetric[] },
): Promise<Map<CompareMetric, CompareSidePoint[]>> {
  const out = new Map<CompareMetric, CompareSidePoint[]>();
  if (filters.metrics.length === 0) return out;
  const { conditions, needsCreativeJoin } = await buildBaseConditions(filters);
  // Positional aliases (m0, m1, …) — a metric key is not a safe column name.
  const metricCols: Record<string, SQL<number>> = {};
  filters.metrics.forEach((m, i) => {
    metricCols[`m${i}`] = metricForCompare(m);
  });
  let q = db
    .select({ date: performanceRecords.date, ...metricCols })
    .from(performanceRecords)
    .$dynamic();
  if (needsCreativeJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  const rows = await q
    .where(and(...conditions))
    .groupBy(performanceRecords.date)
    .orderBy(performanceRecords.date);
  filters.metrics.forEach((m, i) => {
    out.set(
      m,
      rows.map((r) => {
        const v = (r as Record<string, unknown>)[`m${i}`];
        return { date: r.date, value: v === null || v === undefined ? null : Number(v) };
      }),
    );
  });
  return out;
}

// =====================================================================
// Change breakdown — powers Trends → Over time ("what changed")
// =====================================================================

/** `campaign` = the AD SET, `parent_campaign` = the CAMPAIGN (2026-11). */
export type ChangeDim = "platform" | "parent_campaign" | "campaign" | "creative";

export interface ChangeBreakdownEntity {
  /** platform value / campaign id / ad set name / creative id, per dim. */
  key: string;
  /** Display label (the NAME for the creative and campaign dims). */
  label: string;
  /** Secondary line — the product (creative dim) or the ad network (campaign dim). */
  sub: string | null;
  /** The campaign's ad network key — its page address needs it (campaign dim only). */
  network: AdNetwork | null;
  cur: ChangeWindowSums;
  prev: ChangeWindowSums;
}

export interface ChangeWindowSums {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  landingPageViews: number;
  /** Conversions on platforms that report LP views — CvR's numerator. */
  cvrConversions: number;
}

/**
 * Component sums per entity (platform / campaign / creative) for the selected
 * window AND the immediately-prior equal-length window, in one scan: the WHERE
 * spans both windows and FILTER clauses split the aggregates. Ratios are
 * recombined in lib/change-radar.ts from these sums (weighted averages).
 * Entities with no rows in either window simply don't appear.
 */
export async function changeBreakdown(
  filters: KpiFilters & { from: string; to: string },
  dim: ChangeDim,
): Promise<{
  rows: ChangeBreakdownEntity[];
  prevRange: { from: string; to: string };
}> {
  const prev = prevPeriod(filters.from, filters.to);
  // Span both windows; the per-window split happens in the FILTER clauses.
  const { conditions, needsCreativeJoin, needsAngleJoin } =
    await buildBaseConditions({ ...filters, from: prev.from, to: filters.to });

  const inCur = sql`${performanceRecords.date} BETWEEN ${filters.from} AND ${filters.to}`;
  const inPrev = sql`${performanceRecords.date} BETWEEN ${prev.from} AND ${prev.to}`;
  const split = (col: AnyPgColumn) => ({
    cur: sql<string>`COALESCE(SUM(${col}) FILTER (WHERE ${inCur}), 0)`,
    prev: sql<string>`COALESCE(SUM(${col}) FILTER (WHERE ${inPrev}), 0)`,
  });
  const spend = split(performanceRecords.spend);
  const impressions = split(performanceRecords.impressions);
  const clicks = split(performanceRecords.clicks);
  const conversions = split(performanceRecords.conversions);
  const conversionValue = split(performanceRecords.conversionValue);
  const landingPageViews = split(performanceRecords.landingPageViews);
  // CvR's numerator, scoped to the platforms that report LP views (both
  // sides of the ratio — lib/metrics `cvrComponents`).
  const cvrConversions = {
    cur: sql<string>`COALESCE(${cvrComponents(inCur).conversions}, 0)`,
    prev: sql<string>`COALESCE(${cvrComponents(inPrev).conversions}, 0)`,
  };

  const keyExpr: AnyPgColumn =
    dim === "platform"
      ? performanceRecords.platform
      : dim === "campaign"
        ? campaigns.name
        : dim === "parent_campaign"
          ? parentCampaigns.id
          : creatives.id;

  let q = db
    .select({
      key: keyExpr,
      label:
        dim === "creative"
          ? creatives.name
          : dim === "parent_campaign"
            ? parentCampaigns.name
            : keyExpr,
      sub: dim === "creative" ? products.name : sql<string | null>`NULL`,
      // The campaign dim's second line and page address: its ad network.
      network:
        dim === "parent_campaign" ? parentCampaigns.network : sql<AdNetwork | null>`NULL`,
      spendCur: spend.cur,
      spendPrev: spend.prev,
      imprCur: impressions.cur,
      imprPrev: impressions.prev,
      clicksCur: clicks.cur,
      clicksPrev: clicks.prev,
      convCur: conversions.cur,
      convPrev: conversions.prev,
      cvCur: conversionValue.cur,
      cvPrev: conversionValue.prev,
      lpvCur: landingPageViews.cur,
      lpvPrev: landingPageViews.prev,
      cvrConvCur: cvrConversions.cur,
      cvrConvPrev: cvrConversions.prev,
    })
    .from(performanceRecords)
    .$dynamic();

  const joinCreatives = dim === "creative" || needsCreativeJoin || needsAngleJoin;
  if (joinCreatives) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (dim === "campaign" || dim === "parent_campaign") {
    q = q.innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId));
  }
  // A CAMPAIGN is one group over every record of its ad sets — component
  // sums, never a roll-up of the ad sets' own ratios. An ad set without a
  // campaign yet is left out (the Campaigns list's rule).
  if (dim === "parent_campaign") {
    q = q.innerJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId));
  }
  if (dim === "creative") {
    q = q.innerJoin(products, eq(products.id, creatives.productId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }

  const grouped =
    dim === "creative"
      ? q.groupBy(creatives.id, creatives.name, products.name)
      : dim === "parent_campaign"
        ? q.groupBy(parentCampaigns.id, parentCampaigns.name, parentCampaigns.network)
        : q.groupBy(keyExpr);

  const rows = await grouped.where(and(...conditions));

  return {
    prevRange: prev,
    rows: rows.map((r) => ({
      key: String(r.key),
      label: String(r.label),
      sub:
        dim === "parent_campaign" && r.network
          ? AD_NETWORK_LABEL[r.network as AdNetwork]
          : r.sub === null
            ? null
            : String(r.sub),
      network: dim === "parent_campaign" ? ((r.network as AdNetwork | null) ?? null) : null,
      cur: {
        spend: num(r.spendCur) ?? 0,
        impressions: num(r.imprCur) ?? 0,
        clicks: num(r.clicksCur) ?? 0,
        conversions: num(r.convCur) ?? 0,
        conversionValue: num(r.cvCur) ?? 0,
        landingPageViews: num(r.lpvCur) ?? 0,
        cvrConversions: num(r.cvrConvCur) ?? 0,
      },
      prev: {
        spend: num(r.spendPrev) ?? 0,
        impressions: num(r.imprPrev) ?? 0,
        clicks: num(r.clicksPrev) ?? 0,
        conversions: num(r.convPrev) ?? 0,
        conversionValue: num(r.cvPrev) ?? 0,
        landingPageViews: num(r.lpvPrev) ?? 0,
        cvrConversions: num(r.cvrConvPrev) ?? 0,
      },
    })),
  };
}

// =====================================================================
// Launch fatigue — powers Trends → Launches
// =====================================================================

export interface LaunchFatigueFilters {
  /** Only these creatives (the creative page, 2026-12, list 4.16). */
  creativeIds?: string[];
  /** Cohort filter — keep creatives whose effective launch falls in [from, to]. */
  launchedFrom?: string;
  launchedTo?: string;
  platforms?: Platform[];
  productIds?: string[];
  types?: CreativeType[];
  angles?: string[];
  includeExcluded?: boolean;
}

export interface LaunchFatigueRow {
  creativeId: string;
  /** The row's platform — each row is one creative on one platform (2026-12,
   *  list 13.19a). */
  platform: Platform;
  name: string;
  productName: string;
  type: CreativeType;
  /** The launch ON THIS PLATFORM: the typed launch date, or this platform's
   *  first day with spend when there is none or it started later. */
  launchDate: string;
  /** True when launchDate is not the typed launch date (estimated). */
  derived: boolean;
  daysSinceLaunch: number;
  /** Manual priority (1..3), null = unrated — 1:1 per creative (eff CTE). */
  priority: number | null;
  /** Manual funnel stage(s), in funnel order; empty = unassigned. */
  stages: string[];
  w1: FatigueWindowSums; // days 1–7
  w2: FatigueWindowSums; // days 8–30
  w3: FatigueWindowSums; // days 31–90
  /** The last 7 days up to the platform's latest day with spend (list 13.6). */
  recent: FatigueWindowSums;
}

/**
 * Per-(creative, platform) component sums over three SEPARATE windows anchored
 * to the launch on that platform (0 = launch): days 1–7, 8–30, 31–90 — plus
 * the last 7 days up to that platform's latest spend day (2026-12, list 13.6).
 * The launch on a platform is the typed `launch_date`, or the platform's own
 * first spend day when there is no typed date or the platform started later
 * (then it is estimated): a creative that reached TikTok three weeks after
 * Instagram is judged from its first TikTok day, not from a launch week it
 * never had there. Ratios + the verdict are derived in lib/launch-fatigue.ts.
 * `launchedFrom`/`launchedTo` pick rows by that launch (the cohort). Rows with
 * no spend in the windows are dropped.
 */
export async function launchFatigue(
  f: LaunchFatigueFilters,
): Promise<LaunchFatigueRow[]> {
  const acct = await getActiveAccountId();
  const inList = (vals: string[]) =>
    sql.join(
      vals.map((v) => sql`${v}`),
      sql`, `,
    );

  // Creative-side filters live in the eff CTE so they bound the cohort.
  const creativeConds: SQL[] = [];
  if (f.creativeIds?.length) creativeConds.push(sql`c.id IN (${inList(f.creativeIds)})`);
  if (f.types?.length) creativeConds.push(sql`c.type IN (${inList(f.types)})`);
  if (f.productIds?.length)
    creativeConds.push(sql`c.product_id IN (${inList(f.productIds)})`);
  if (f.angles?.length)
    creativeConds.push(
      sql`EXISTS (SELECT 1 FROM creative_angles ct WHERE ct.creative_id = c.id AND ct.angle IN (${inList(f.angles)}))`,
    );
  const creativeWhere = creativeConds.length
    ? sql` AND ${sql.join(creativeConds, sql` AND `)}`
    : sql``;

  // No platform pick means the page's own platform set,
  // PLATFORMS_WITH_CREATIVES — never every platform: google's spend and
  // conversions, with no LP views behind them, moved the windows' ROAS, CvR
  // and the fatigue verdict (2026-10-31). Since 2026-12 the set decides which
  // (creative, platform) rows exist, in `fd` below.
  const excludedJoin = f.includeExcluded
    ? sql``
    : sql` AND pr.excluded_from_aggregates = false`;
  const cohortWhere =
    f.launchedFrom && f.launchedTo
      ? sql` AND eff.eff_launch BETWEEN ${f.launchedFrom} AND ${f.launchedTo}`
      : sql``;

  const winSum = (col: string, lo: number, hi: number) =>
    sql`COALESCE(SUM(pr.${sql.raw(col)}) FILTER (WHERE (pr.date - eff.eff_launch) BETWEEN ${lo} AND ${hi}), 0)`;
  // Derive the window bounds from the shared definition so the SQL and UI never
  // drift. `maxDay` also caps the join below to the last window's last day.
  const windows = FATIGUE_WINDOWS.map((w) => ({
    p: w.key,
    lo: w.startDay,
    hi: w.endDay,
  }));
  const maxDay = Math.max(...FATIGUE_WINDOWS.map((w) => w.endDay));
  const cols: Array<[alias: string, col: string]> = [
    ["spend", "spend"],
    ["cv", "conversion_value"],
    ["clicks", "clicks"],
    ["impr", "impressions"],
    ["conv", "conversions"],
    ["lpv", "landing_page_views"],
  ];
  const sumSelects = windows.flatMap((w) =>
    cols.map(
      ([alias, col]) =>
        sql`${winSum(col, w.lo, w.hi)} AS ${sql.raw(`${w.p}_${alias}`)}`,
    ),
  );

  // MATERIALIZED (W1-12, 2026-10-23): referenced once, the CTE is otherwise
  // INLINED by Postgres ≥ 12, and every one of the ~37 references to
  // `eff.eff_launch` below re-runs its correlated MIN(date) subquery per joined
  // row — 19,847 buffer hits and 25 ms on 547 local rows, roughly quadratic in
  // a brand's history. Materialized it runs once per creative: 139 buffers,
  // 0.6 ms, the same rows.
  // The derived launch day (a creative's first non-excluded record) is ONE
  // grouped scan, not a correlated MIN per creative (2026-11): the subquery
  // re-read each creative's every heap row through a bitmap scan (150
  // creatives × ~360 rows on the 54k-row synthetic brand: 57,309 buffers), and
  // its cost estimate (116k) crossed Postgres's JIT threshold, adding 35–200 ms
  // of compilation. Grouped: 3,496 buffers, 123–150 ms → ~50 ms, the same rows
  // byte for byte.
  const platformList = f.platforms?.length ? f.platforms : [...PLATFORMS_WITH_CREATIVES];
  const recentSelects = cols.map(
    ([alias]) => sql`COALESCE(MAX(rec.${sql.raw(alias)}), 0) AS ${sql.raw(`r_${alias}`)}`,
  );
  const recentSums = cols.map(
    ([alias, col]) => sql`SUM(pr1.${sql.raw(col)}) AS ${sql.raw(alias)}`,
  );
  const excludedRec = f.includeExcluded ? sql`` : sql` AND pr1.excluded_from_aggregates = false`;

  // ONE row per (creative, platform) since 2026-12 (list 13.19a). `fd` is the
  // grouped first-day scan (one pass, see the 2026-11 note below), now per
  // platform; `fresh` each platform's latest spend day and `rec` the last 7
  // days up to it — both grouped once, never per row.
  const rows = (await db.execute(sql`
    WITH fd AS MATERIALIZED (
      SELECT pr0.creative_id, pr0.platform, MIN(pr0.date) AS first_day
        FROM performance_records pr0
       WHERE pr0.account_id = ${acct} AND pr0.excluded_from_aggregates = false
         AND pr0.platform IN (${inList(platformList)})
       GROUP BY pr0.creative_id, pr0.platform
    ),
    eff AS MATERIALIZED (
      SELECT c.id, fd.platform, c.name, c.type, p.name AS product_name,
             c.priority, c.stages,
             (c.launch_date IS NULL OR fd.first_day > c.launch_date) AS derived,
             CASE WHEN c.launch_date IS NULL OR fd.first_day > c.launch_date
                  THEN fd.first_day ELSE c.launch_date END AS eff_launch
      FROM creatives c
      JOIN products p ON p.id = c.product_id
      JOIN fd ON fd.creative_id = c.id
      WHERE c.account_id = ${acct}${creativeWhere}
    ),
    fresh AS (
      SELECT pr2.platform, MAX(pr2.date) AS last_day
        FROM performance_records pr2
       WHERE pr2.account_id = ${acct} AND pr2.excluded_from_aggregates = false
         AND pr2.spend > 0
       GROUP BY pr2.platform
    ),
    rec AS (
      SELECT pr1.creative_id, pr1.platform, ${sql.join(recentSums, sql`, `)}
        FROM performance_records pr1
        JOIN fresh ON fresh.platform = pr1.platform
       WHERE pr1.account_id = ${acct}
         AND pr1.date > fresh.last_day - 7 AND pr1.date <= fresh.last_day
         AND pr1.platform IN (${inList(platformList)})${excludedRec}
       GROUP BY pr1.creative_id, pr1.platform
    )
    SELECT eff.id, eff.platform, eff.name, eff.type, eff.product_name, eff.derived,
           eff.priority, eff.stages,
           eff.eff_launch::text AS eff_launch,
           (CURRENT_DATE - eff.eff_launch)::int AS days_since,
           ${sql.join(sumSelects, sql`, `)},
           ${sql.join(recentSelects, sql`, `)}
    FROM eff
    LEFT JOIN performance_records pr
      ON pr.creative_id = eff.id
      AND pr.platform = eff.platform
      AND pr.date >= eff.eff_launch
      AND pr.date <= eff.eff_launch + ${maxDay}::int${excludedJoin}
    LEFT JOIN rec ON rec.creative_id = eff.id AND rec.platform = eff.platform
    WHERE eff.eff_launch IS NOT NULL${cohortWhere}
    GROUP BY eff.id, eff.platform, eff.name, eff.type, eff.product_name, eff.derived,
             eff.eff_launch, eff.priority, eff.stages
    ORDER BY eff.eff_launch DESC
  `)) as unknown as Array<Record<string, unknown>>;

  const winFor = (r: Record<string, unknown>, p: string): FatigueWindowSums => ({
    spend: Number(r[`${p}_spend`] ?? 0),
    conversionValue: Number(r[`${p}_cv`] ?? 0),
    clicks: Number(r[`${p}_clicks`] ?? 0),
    impressions: Number(r[`${p}_impr`] ?? 0),
    conversions: Number(r[`${p}_conv`] ?? 0),
    landingPageViews: Number(r[`${p}_lpv`] ?? 0),
  });

  return rows
    .map((r) => {
      const w1 = winFor(r, "w1");
      const w2 = winFor(r, "w2");
      const w3 = winFor(r, "w3");
      return {
        creativeId: String(r.id),
        platform: String(r.platform) as Platform,
        name: String(r.name),
        productName: String(r.product_name),
        type: String(r.type) as CreativeType,
        launchDate: String(r.eff_launch),
        derived: r.derived === true || r.derived === "t",
        daysSinceLaunch: Number(r.days_since ?? 0),
        priority: r.priority === null || r.priority === undefined ? null : Number(r.priority),
        stages: sortStages(Array.isArray(r.stages) ? r.stages.map(String) : []),
        w1,
        w2,
        w3,
        recent: winFor(r, "r"),
      };
    })
    .filter((r) => r.w1.spend + r.w2.spend + r.w3.spend > 0);
}

/** One row's replacement metric values for bulkUpdateMetricValues. Matches the
 * shape the commit route's metricValues() produces, plus the target row id. */
export interface PerformanceMetricUpdate {
  id: number;
  spend: string;
  impressions: number;
  clicks: number;
  conversions: number | null;
  conversionValue: string | null;
  landingPageViews: number | null;
  addToCart: number | null;
  addPayment: number | null;
  videoViews2s: number | null;
  videoViews25: number | null;
  videoViews50: number | null;
  videoViews75: number | null;
  videoViews100: number | null;
  rawPayload: unknown;
}

/** Runs on the shared db handle or inside a transaction. */
type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Bulk in-place overwrite of the metric columns on existing
 * performance_records rows — the upsert-commit path. One
 * `UPDATE ... FROM (VALUES ...)` statement per call instead of one UPDATE per
 * row (a TikTok attribution backfill updates thousands of rows per upload).
 * Identity columns, batch ownership, and exclusion flags are untouched; rows
 * whose account_id doesn't match are skipped and not counted.
 *
 * Raw SQL is sanctioned in this file only (CLAUDE.md), wrapped in a typed
 * helper — every value is a bind parameter, nothing is string-interpolated.
 * Returns the number of rows actually updated.
 */
export async function bulkUpdateMetricValues(
  executor: Executor,
  accountId: string,
  updates: PerformanceMetricUpdate[],
): Promise<number> {
  if (updates.length === 0) return 0;
  const tuples = updates.map(
    (u) =>
      sql`(${u.id}::bigint, ${u.spend}::numeric, ${u.impressions}::integer, ${u.clicks}::integer, ${u.conversions}::integer, ${u.conversionValue}::numeric, ${u.landingPageViews}::integer, ${u.addToCart}::integer, ${u.addPayment}::integer, ${u.videoViews2s}::integer, ${u.videoViews25}::integer, ${u.videoViews50}::integer, ${u.videoViews75}::integer, ${u.videoViews100}::integer, ${JSON.stringify(u.rawPayload)}::jsonb)`,
  );
  const rows = await executor.execute(sql`
    UPDATE performance_records AS p SET
      spend = v.spend,
      impressions = v.impressions,
      clicks = v.clicks,
      conversions = v.conversions,
      conversion_value = v.conversion_value,
      landing_page_views = v.landing_page_views,
      add_to_cart = v.add_to_cart,
      add_payment = v.add_payment,
      video_views_2s = v.video_views_2s,
      video_views_25 = v.video_views_25,
      video_views_50 = v.video_views_50,
      video_views_75 = v.video_views_75,
      video_views_100 = v.video_views_100,
      raw_payload = v.raw_payload,
      -- Marks the row as REVISED since its import. Rollback reads this to warn
      -- that deleting the batch also discards a later upload's values.
      updated_at = now()
    FROM (VALUES ${sql.join(tuples, sql`, `)}) AS v(
      id, spend, impressions, clicks, conversions, conversion_value,
      landing_page_views, add_to_cart, add_payment, video_views_2s,
      video_views_25, video_views_50, video_views_75, video_views_100,
      raw_payload
    )
    WHERE p.id = v.id AND p.account_id = ${accountId}
    RETURNING p.id
  `);
  return rows.length;
}

/**
 * How many of a batch's rows a LATER upload has revised since the batch landed
 * (`updated_at > uploaded_at`). Rolling the batch back deletes those rows
 * outright, discarding the newer values with them — the confirm dialog surfaces
 * this count so it's a decision, not a surprise. NULL `updated_at` means the row
 * was never overwritten, so it can't be one of these.
 */
export async function batchRowsUpdatedSince(
  accountId: string,
  batchId: string,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(performanceRecords)
    .where(
      and(
        eq(performanceRecords.accountId, accountId),
        eq(performanceRecords.uploadBatchId, batchId),
        isNotNull(performanceRecords.updatedAt),
        // Compared INSIDE SQL against the batch's stored timestamp: reading
        // uploaded_at into JS truncates Postgres microseconds to milliseconds,
        // which would make a freshly-imported row look "later" than its own
        // batch and report a phantom revision.
        sql`${performanceRecords.updatedAt} > (
          SELECT ${uploadBatches.uploadedAt} FROM ${uploadBatches}
          WHERE ${uploadBatches.id} = ${batchId}
        )`,
      ),
    );
  return Number(row?.n ?? 0);
}

// =====================================================================
// "Break down by" (2026-12, Ads list 18.17) — one ad-set row of the
// creative page's "Where it runs", per day, week or month.
// =====================================================================

export type MixPeriod = Omit<PlatformMixRow, "platform"> & {
  /** The period's first day (ISO). */
  key: string;
};

/**
 * The scope's records in ONE ad set per period, oldest first — the same
 * conditions as `campaignMix`, narrowed to the ad set, so the periods add up
 * to its row. A period with no record is left out.
 */
export async function campaignMixPeriods(
  filters: KpiFilters,
  campaignId: string,
  by: "day" | "week" | "month",
): Promise<MixPeriod[]> {
  const { conditions, needsCreativeJoin, needsAngleJoin } =
    await buildBaseConditions(filters);
  const key = periodStart(by);
  let q = db
    .select({
      key,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      landingPageViews: sumLandingPageViews,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      cpm,
      ctr,
      voc,
      cvr,
      cpa,
      roas,
    })
    .from(performanceRecords)
    .$dynamic();
  if (needsCreativeJoin || needsAngleJoin) {
    q = q.innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId));
  }
  if (needsAngleJoin) {
    q = q.innerJoin(
      creativeAngles,
      eq(creativeAngles.creativeId, performanceRecords.creativeId),
    );
  }
  const rows = await q
    .where(and(...conditions, eq(performanceRecords.campaignId, campaignId)))
    .groupBy(key)
    .orderBy(asc(key));
  return rows.map((r) => ({
    key: String(r.key),
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    clicks: Number(r.clicks ?? 0),
    landingPageViews: num(r.landingPageViews),
    conversions: num(r.conversions),
    conversionValue: Number(r.conversionValue ?? 0),
    cpm: num(r.cpm),
    ctr: num(r.ctr),
    voc: num(r.voc),
    cvr: num(r.cvr),
    cpa: num(r.cpa),
    roas: num(r.roas),
  }));
}
