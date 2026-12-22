import { cache } from "react";
import {
  and,
  asc,
  between,
  desc,
  eq,
  inArray,
  ne,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/lib/db";
import {
  campaigns,
  parentCampaigns,
  creatives,
  creativeTypeEnum,
  performanceRecords,
  platformEnum,
  products,
  exclusionRules,
  landingPages,
  uploadBatches,
} from "@/db/schema";
import { creativeStatusMap, statusFor } from "@/db/queries/creative-status";
import type { CreativeStatus } from "@/lib/creative-status";
import type { ExclusionRuleKind } from "@/lib/enums";
import {
  completeRate,
  cpa,
  cpc,
  cpm,
  ctr,
  cvr,
  hookRate,
  holdRate,
  periodStart,
  roas,
  sumAddToCart,
  sumAddPayment,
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
import { computeDelta, prevPeriod, type Delta } from "@/lib/period";
import { fillDailyGaps } from "@/lib/time-series";
import { getActiveAccountId } from "@/lib/tenant";
import { numOrNull } from "@/db/queries/values";
import { sortStages } from "@/lib/funnel-stages";

type Platform = (typeof platformEnum)[number];
type CreativeType = (typeof creativeTypeEnum)[number];

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

/** One campaign as the ⌘K palette lists it (R-027). */
export interface PaletteCampaign {
  name: string;
  platform: (typeof platformEnum)[number];
}

/**
 * The active brand's campaigns by name — the palette's "Campaigns" group
 * (R-027). Reads the registry (`campaigns_account_name_idx` covers the filter
 * and the sort), never the performance table.
 */
export async function listPaletteCampaigns(limit = 500): Promise<PaletteCampaign[]> {
  const acct = await getActiveAccountId();
  return db
    .select({ name: campaigns.name, platform: campaigns.platform })
    .from(campaigns)
    .where(eq(campaigns.accountId, acct))
    .orderBy(asc(campaigns.name))
    .limit(limit);
}

export interface Range {
  from?: string;
  to?: string;
}

// =====================================================================
// Detail: meta (all-time) + analytics (range) for one campaign
// =====================================================================

export interface CampaignMeta {
  /** The ad set's registry id. */
  id: string;
  /** The full stored name (`Campaign ➤ Ad set (IG)`). */
  campaign: string;
  /** The ad set's own name; null only on a row the reconcile hasn't reached. */
  adsetName: string | null;
  /** The platform it is registered on. */
  platform: Platform;
  objective: string;
  /** The CAMPAIGN it belongs to; null only on a row the reconcile hasn't reached. */
  parent: { id: string; name: string; network: string } | null;
  /** False until its first record — every fact below is then empty. */
  hasRecords: boolean;
  platforms: Platform[];
  productNames: string[];
  creativeCount: number;
  firstDate: string | null;
  lastDate: string | null;
}

export interface CampaignRegistry {
  id: string;
  platform: Platform;
  objective: string;
}

/** Every registered campaign of the active brand as a picker option, by name
 *  (the exclusion rules' campaign picker; W3-8 moved it out of the page). */
export async function listCampaignOptions(): Promise<Array<{ id: string; name: string }>> {
  const acct = await getActiveAccountId();
  return db
    .select({ id: campaigns.id, name: campaigns.name })
    .from(campaigns)
    .where(eq(campaigns.accountId, acct))
    .orderBy(asc(campaigns.name));
}

/**
 * The registry row (id + platform + objective) behind a stored campaign name,
 * account-scoped. Powers the edit dialog (campaignMeta exposes the name +
 * objective for display, but not the id/platform the edit form needs to rebuild
 * the name). Null when the name isn't registered for the active account.
 */
export async function campaignRegistry(
  name: string,
): Promise<CampaignRegistry | null> {
  const acct = await getActiveAccountId();
  const [r] = await db
    .select({
      id: campaigns.id,
      platform: campaigns.platform,
      objective: campaigns.objective,
    })
    .from(campaigns)
    .where(and(eq(campaigns.accountId, acct), eq(campaigns.name, name)))
    .limit(1);
  return r ? { id: r.id, platform: r.platform as Platform, objective: r.objective } : null;
}

/**
 * E060's facts: which of these stored AD-SET names already live on a platform
 * OTHER than `platform` — the upload validate route's cross-platform guard
 * (csv/cross-platform.ts turns the pairs into errors). Two sources, and both
 * matter:
 *
 *  - RECORDS (active batches only): the platforms the name has stored rows on.
 *  - the REGISTRY (2026-11-24): the platform the ad set is registered on. Only
 *    Instagram and Facebook names carry a tag, so a TikTok ad set's stored
 *    name is exactly what a Snapchat or Google file builds from the same
 *    cells — and the records check sees nothing while that ad set has no
 *    active records (just registered, or rolled back). Without it the file
 *    would attach Snapchat records to a TikTok ad set, in a TikTok campaign.
 *
 * `acct` is a parameter: the route has already resolved the active account.
 */
export async function adSetNamesOnOtherPlatforms(
  acct: string,
  names: string[],
  platform: Platform,
): Promise<Array<{ campaignName: string; platform: Platform }>> {
  if (names.length === 0) return [];
  const [withRecords, registered] = await Promise.all([
    db
      .selectDistinct({
        campaignName: campaigns.name,
        platform: performanceRecords.platform,
      })
      .from(performanceRecords)
      .innerJoin(uploadBatches, eq(uploadBatches.id, performanceRecords.uploadBatchId))
      .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
      .where(
        and(
          eq(performanceRecords.accountId, acct),
          inArray(campaigns.name, names),
          ne(performanceRecords.platform, platform),
          eq(uploadBatches.status, "active"),
        ),
      ),
    db
      .select({ campaignName: campaigns.name, platform: campaigns.platform })
      .from(campaigns)
      .where(
        and(
          eq(campaigns.accountId, acct),
          inArray(campaigns.name, names),
          ne(campaigns.platform, platform),
        ),
      ),
  ]);
  return [...withRecords, ...registered];
}

/**
 * One AD SET: its registry row, the campaign it sits under, and its all-time
 * facts. REGISTRY-FIRST (2026-11): null only when the name isn't registered —
 * an ad set with no records yet still has a page (it must be reachable to fix
 * a typo before its first upload); its facts are then empty.
 *
 * `cache()`-wrapped so the detail page and its `generateMetadata` (which needs
 * the name for the tab title) share ONE fetch per request instead of querying
 * twice. Mirrors the dedupe pattern in lib/tenant.ts / lib/auth.ts.
 */
export const campaignMeta = cache(async (
  name: string,
): Promise<CampaignMeta | null> => {
  const acct = await getActiveAccountId();
  const [reg] = await db
    .select({
      id: campaigns.id,
      platform: campaigns.platform,
      objective: campaigns.objective,
      adsetName: campaigns.adsetName,
      parentId: parentCampaigns.id,
      parentName: parentCampaigns.name,
      parentNetwork: parentCampaigns.network,
    })
    .from(campaigns)
    // `parent_id` is NOT NULL since the contract migration; LEFT only keeps
    // `CampaignMeta`'s nullable parent fields as its callers were written.
    .leftJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId))
    .where(and(eq(campaigns.accountId, acct), eq(campaigns.name, name)))
    .limit(1);
  if (!reg) return null;

  const [r] = await db
    .select({
      platforms: sql<Platform[] | null>`array_agg(DISTINCT ${performanceRecords.platform})`,
      productNames: sql<string[] | null>`array_agg(DISTINCT ${products.name})`,
      creativeCount: sql<number>`COUNT(DISTINCT ${performanceRecords.creativeId})::int`,
      firstDate: sql<string | null>`MIN(${performanceRecords.date})`,
      lastDate: sql<string | null>`MAX(${performanceRecords.date})`,
      rows: sql<number>`COUNT(*)::int`,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(products, eq(products.id, creatives.productId))
    .where(
      and(
        eq(performanceRecords.accountId, acct),
        eq(performanceRecords.campaignId, reg.id),
      ),
    );

  const hasRecords = num(r?.rows) > 0;
  return {
    id: reg.id,
    campaign: name,
    adsetName: reg.adsetName,
    platform: reg.platform as Platform,
    objective: reg.objective,
    parent:
      reg.parentId && reg.parentName !== null && reg.parentNetwork !== null
        ? { id: reg.parentId, name: reg.parentName, network: reg.parentNetwork }
        : null,
    hasRecords,
    // Before its first record an ad set is still ON its registered platform.
    platforms: hasRecords ? (r?.platforms ?? []) : [reg.platform as Platform],
    productNames: r?.productNames ?? [],
    creativeCount: num(r?.creativeCount),
    firstDate: r?.firstDate ?? null,
    lastDate: r?.lastDate ?? null,
  };
});

export interface CampaignDeletionSummary {
  /** Total performance_records that would be hard-deleted with the campaign. */
  records: number;
  /** Per-platform record counts, busiest first (usually one — a campaign is single-platform). */
  platforms: { platform: Platform; records: number }[];
  /** Distinct creatives that ran in this campaign (they are NOT deleted). */
  creatives: number;
  /** Earliest / latest record date (YYYY-MM-DD), or null when no records. */
  firstDate: string | null;
  lastDate: string | null;
}

/**
 * Everything hard-deleted alongside a campaign. `performance_records` is FK'd to
 * exactly one campaign with NO `ON DELETE CASCADE`, so the delete action removes
 * these rows explicitly (inside a transaction) before dropping the campaign row.
 * Unlike deleting a creative, the CREATIVES that ran in this campaign are kept —
 * only their records tied to THIS campaign go, so the `creatives` count is
 * surfaced to make that consequence explicit in the confirm dialog.
 * Account-scoped for defence in depth (campaign_id is already account-unique).
 */
export async function campaignDeletionSummary(
  campaignId: string,
): Promise<CampaignDeletionSummary> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      platform: performanceRecords.platform,
      records: sql<number>`COUNT(*)::int`,
      firstDate: sql<string | null>`MIN(${performanceRecords.date})`,
      lastDate: sql<string | null>`MAX(${performanceRecords.date})`,
    })
    .from(performanceRecords)
    .where(
      and(
        eq(performanceRecords.accountId, acct),
        eq(performanceRecords.campaignId, campaignId),
      ),
    )
    .groupBy(performanceRecords.platform);

  let records = 0;
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  const platforms = rows.map((r) => {
    records += r.records;
    if (r.firstDate && (!firstDate || r.firstDate < firstDate)) firstDate = r.firstDate;
    if (r.lastDate && (!lastDate || r.lastDate > lastDate)) lastDate = r.lastDate;
    return { platform: r.platform as Platform, records: r.records };
  });
  platforms.sort((a, b) => b.records - a.records);

  const [agg] = await db
    .select({
      creatives: sql<number>`COUNT(DISTINCT ${performanceRecords.creativeId})::int`,
    })
    .from(performanceRecords)
    .where(
      and(
        eq(performanceRecords.accountId, acct),
        eq(performanceRecords.campaignId, campaignId),
      ),
    );

  return { records, platforms, creatives: num(agg?.creatives), firstDate, lastDate };
}

export interface CampaignTotals {
  // Additive metrics are null (not 0) on an EMPTY window — SUM over no rows is
  // NULL, so an empty range renders "—" rather than a misleading "$0.00" / "0"
  // (a real zero, i.e. rows that sum to 0, still renders as 0).
  spend: number | null;
  impressions: number | null;
  clicks: number | null;
  landingPageViews: number | null;
  conversions: number | null;
  conversionValue: number | null;
  videoViews2s: number | null;
  cpm: number | null;
  cpc: number | null;
  cpa: number | null;
  ctr: number | null;
  voc: number | null;
  cvr: number | null;
  roas: number | null;
  hookRate: number | null;
  holdRate: number | null;
  completeRate: number | null;
}

export type CampaignDeltaKey =
  | "spend"
  | "impressions"
  | "clicks"
  | "conversions"
  | "conversionValue"
  | "cpm"
  | "cpc"
  | "cpa"
  | "ctr"
  | "voc"
  | "cvr"
  | "roas";

export interface CampaignAnalytics {
  totals: CampaignTotals;
  /** Period-over-period deltas vs the immediately-prior equal window. Null
   *  when no bounded range is set (all-time view has nothing to compare to). */
  deltas: Record<CampaignDeltaKey, Delta> | null;
}

/**
 * WHAT a detail query is about (2026-11): ONE AD SET, by its stored name — or
 * a whole CAMPAIGN, every ad set under one `parent_campaigns` row. Every
 * query below joins `campaigns`, so a campaign scope is just a different
 * predicate on that join; sums stay component sums over the records, never a
 * roll-up of per-ad-set ratios.
 */
export type CampaignScope = string | { parentId: string };

function detailCond(
  scope: CampaignScope,
  range: Range,
  acct: string,
  includeExcluded?: boolean,
): SQL {
  const c: SQL[] = [
    eq(performanceRecords.accountId, acct),
    typeof scope === "string"
      ? eq(campaigns.name, scope)
      : eq(campaigns.parentId, scope.parentId),
  ];
  if (range.from && range.to) {
    c.push(between(performanceRecords.date, range.from, range.to));
  }
  if (!includeExcluded) {
    c.push(eq(performanceRecords.excludedFromAggregates, false));
  }
  return and(...c)!;
}

async function totalsFor(cond: SQL): Promise<CampaignTotals> {
  const [r] = await db
    .select({
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      landingPageViews: sumLandingPageViews,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      videoViews2s: sumVideoViews2s,
      cpm,
      cpc,
      cpa,
      ctr,
      voc,
      cvr,
      roas,
      hookRate,
      holdRate,
      completeRate,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    .where(cond);
  return {
    // numOrNull so an empty window (SUM → NULL) yields null → "—" in the UI,
    // while a real zero stays 0.
    spend: numOrNull(r?.spend),
    impressions: numOrNull(r?.impressions),
    clicks: numOrNull(r?.clicks),
    landingPageViews: numOrNull(r?.landingPageViews),
    conversions: numOrNull(r?.conversions),
    conversionValue: numOrNull(r?.conversionValue),
    videoViews2s: numOrNull(r?.videoViews2s),
    cpm: numOrNull(r?.cpm),
    cpc: numOrNull(r?.cpc),
    cpa: numOrNull(r?.cpa),
    ctr: numOrNull(r?.ctr),
    voc: numOrNull(r?.voc),
    cvr: numOrNull(r?.cvr),
    roas: numOrNull(r?.roas),
    hookRate: numOrNull(r?.hookRate),
    holdRate: numOrNull(r?.holdRate),
    completeRate: numOrNull(r?.completeRate),
  };
}

export async function campaignAnalytics(
  scope: CampaignScope,
  range: Range,
  includeExcluded?: boolean,
): Promise<CampaignAnalytics> {
  const acct = await getActiveAccountId();
  const bounded = Boolean(range.from && range.to);
  if (!bounded) {
    const totals = await totalsFor(detailCond(scope, range, acct, includeExcluded));
    return { totals, deltas: null };
  }
  const prev = prevPeriod(range.from!, range.to!);
  const [totals, prior] = await Promise.all([
    totalsFor(detailCond(scope, range, acct, includeExcluded)),
    totalsFor(
      detailCond(scope, { from: prev.from, to: prev.to }, acct, includeExcluded),
    ),
  ]);
  const d = (k: CampaignDeltaKey): Delta =>
    computeDelta(totals[k], prior[k]);
  return {
    totals,
    deltas: {
      spend: d("spend"),
      impressions: d("impressions"),
      clicks: d("clicks"),
      conversions: d("conversions"),
      conversionValue: d("conversionValue"),
      cpm: d("cpm"),
      cpc: d("cpc"),
      cpa: d("cpa"),
      ctr: d("ctr"),
      voc: d("voc"),
      cvr: d("cvr"),
      roas: d("roas"),
    },
  };
}

// =====================================================================
// Detail: daily series
// =====================================================================

export interface CampaignDailyPoint {
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  cpm: number | null;
  ctr: number | null;
  voc: number | null;
  cvr: number | null;
  roas: number | null;
}

export async function campaignDaily(
  scope: CampaignScope,
  range: Range,
  includeExcluded?: boolean,
): Promise<CampaignDailyPoint[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      date: performanceRecords.date,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      cpm,
      ctr,
      voc,
      cvr,
      roas,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    .where(detailCond(scope, range, acct, includeExcluded))
    .groupBy(performanceRecords.date)
    .orderBy(asc(performanceRecords.date));
  // Insert interior no-data days (0 for sums, null for ratios) so the chart
  // shows a real zero dip instead of skipping the day.
  return fillDailyGaps(
    rows.map((r) => ({
      date: r.date,
      spend: num(r.spend),
      impressions: num(r.impressions),
      clicks: num(r.clicks),
      conversions: num(r.conversions),
      conversionValue: num(r.conversionValue),
      cpm: numOrNull(r.cpm),
      ctr: numOrNull(r.ctr),
      voc: numOrNull(r.voc),
      cvr: numOrNull(r.cvr),
      roas: numOrNull(r.roas),
    })),
    {
      dateKey: "date",
      additiveKeys: ["spend", "impressions", "clicks", "conversions", "conversionValue"],
      ratioKeys: ["cpm", "ctr", "voc", "cvr", "roas"],
    },
  );
}

// =====================================================================
// Detail: creatives running in this campaign
// =====================================================================

export interface CampaignCreativeRow {
  creativeId: string;
  name: string;
  type: CreativeType;
  status: CreativeStatus;
  thumbnailUrl: string | null;
  /** Creative-identity fields the table OFFERS as opt-in columns (2026-10).
   *  They ride the join this query already makes — no extra scan. */
  productName: string;
  stages: string[];
  priority: number | null;
  launchDate: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  ctr: number | null;
  cvr: number | null;
  cpa: number | null;
  roas: number | null;
  lastDate: string | null;
  /** Free offers (defaultHidden, 2026-11): more sums and lib/metrics rates
   *  from the SAME grouped scan, and the creative row's own columns. NULL ≠ 0:
   *  a step no platform in scope reported stays NULL ("—"). */
  landingPageViews: number | null;
  addToCart: number | null;
  addPayment: number | null;
  voc: number | null;
  cpm: number | null;
  cpc: number | null;
  hookRate: number | null;
  holdRate: number | null;
  firstDate: string | null;
  notes: string | null;
  sourceLink: string | null;
  createdAt: Date;
}

export async function campaignCreatives(
  scope: CampaignScope,
  range: Range,
  includeExcluded?: boolean,
): Promise<CampaignCreativeRow[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      creativeId: creatives.id,
      name: creatives.name,
      type: creatives.type,
      thumbnailUrl: creatives.thumbnailUrl,
      // Identity fields for the table's opt-in columns. `products` is a PK
      // join off a column this query already reads — one more join, no scan.
      productName: products.name,
      stages: creatives.stages,
      priority: creatives.priority,
      launchDate: creatives.launchDate,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      ctr,
      cvr,
      cpa,
      roas,
      lastDate: sql<string | null>`MAX(${performanceRecords.date})`,
      // Free offers: the same scan, more sums / rates.
      landingPageViews: sumLandingPageViews,
      addToCart: sumAddToCart,
      addPayment: sumAddPayment,
      voc,
      cpm,
      cpc,
      hookRate,
      holdRate,
      firstDate: sql<string | null>`MIN(${performanceRecords.date})`,
      notes: creatives.notes,
      sourceLink: creatives.sourceLink,
      createdAt: creatives.createdAt,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(products, eq(products.id, creatives.productId))
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    .where(detailCond(scope, range, acct, includeExcluded))
    .groupBy(
      creatives.id,
      creatives.name,
      creatives.type,
      creatives.thumbnailUrl,
      products.name,
      creatives.stages,
      creatives.priority,
      creatives.launchDate,
      creatives.notes,
      creatives.sourceLink,
      creatives.createdAt,
    )
    .orderBy(desc(sumSpend));

  // Attach the dynamic general status for each creative in this campaign.
  const sMap = await creativeStatusMap(rows.map((r) => r.creativeId));

  return rows.map((r) => ({
    creativeId: r.creativeId,
    name: r.name,
    type: r.type as CreativeType,
    status: statusFor(sMap, r.creativeId).general,
    thumbnailUrl: r.thumbnailUrl,
    productName: r.productName,
    stages: r.stages,
    priority: r.priority,
    launchDate: r.launchDate,
    spend: num(r.spend),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    conversions: num(r.conversions),
    conversionValue: num(r.conversionValue),
    ctr: numOrNull(r.ctr),
    cvr: numOrNull(r.cvr),
    cpa: numOrNull(r.cpa),
    roas: numOrNull(r.roas),
    lastDate: r.lastDate,
    landingPageViews: numOrNull(r.landingPageViews),
    addToCart: numOrNull(r.addToCart),
    addPayment: numOrNull(r.addPayment),
    voc: numOrNull(r.voc),
    cpm: numOrNull(r.cpm),
    cpc: numOrNull(r.cpc),
    hookRate: numOrNull(r.hookRate),
    holdRate: numOrNull(r.holdRate),
    firstDate: r.firstDate,
    notes: r.notes,
    sourceLink: r.sourceLink,
    createdAt: r.createdAt,
  }));
}

// =====================================================================
// Detail: day-level records
// =====================================================================

/** Every uploaded metric field, plus the row's identity. `null` = the platform
 *  didn't report that field for this row. */
export interface CampaignRecordRow {
  id: number;
  date: string;
  creativeName: string;
  platform: Platform;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number | null;
  conversionValue: number | null;
  landingPageViews: number | null;
  addToCart: number | null;
  addPayment: number | null;
  videoViews2s: number | null;
  videoViews25: number | null;
  videoViews50: number | null;
  videoViews75: number | null;
  videoViews100: number | null;
  excludedFromAggregates: boolean;
  excludedSource: "manual" | "rule" | null;
  /** The rule that excluded the row (`excludedSource='rule'`), to name it. */
  excludedRuleKind: ExclusionRuleKind | null;
  excludedRuleObjective: string | null;
  /** A whole-campaign rule's CAMPAIGN name (its own target); null otherwise. */
  excludedRuleCampaign: string | null;
  /** Free offers (defaultHidden, 2026-11): the inner-joined creative's own
   *  columns, the row's exclusion provenance, and two PK joins off columns
   *  the row already carries (its product, its ` @code` landing page). */
  creativeType: CreativeType;
  creativeStages: string[];
  creativePriority: number | null;
  creativeLaunchDate: string | null;
  productName: string;
  excludedReason: string | null;
  excludedAt: Date | null;
  /** The ` @code` landing page (code without `@`); null = the product's page. */
  landingPageCode: string | null;
  landingPageName: string | null;
}

export async function campaignRecords(
  scope: CampaignScope,
  range: Range,
  includeExcluded?: boolean,
): Promise<CampaignRecordRow[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      id: performanceRecords.id,
      date: performanceRecords.date,
      creativeName: creatives.name,
      platform: performanceRecords.platform,
      spend: performanceRecords.spend,
      impressions: performanceRecords.impressions,
      clicks: performanceRecords.clicks,
      conversions: performanceRecords.conversions,
      conversionValue: performanceRecords.conversionValue,
      landingPageViews: performanceRecords.landingPageViews,
      addToCart: performanceRecords.addToCart,
      addPayment: performanceRecords.addPayment,
      videoViews2s: performanceRecords.videoViews2s,
      videoViews25: performanceRecords.videoViews25,
      videoViews50: performanceRecords.videoViews50,
      videoViews75: performanceRecords.videoViews75,
      videoViews100: performanceRecords.videoViews100,
      excludedFromAggregates: performanceRecords.excludedFromAggregates,
      excludedSource: performanceRecords.excludedSource,
      excludedRuleKind: exclusionRules.kind,
      excludedRuleObjective: exclusionRules.objective,
      excludedRuleCampaign: parentCampaigns.name,
      creativeType: creatives.type,
      creativeStages: creatives.stages,
      creativePriority: creatives.priority,
      creativeLaunchDate: creatives.launchDate,
      productName: products.name,
      excludedReason: performanceRecords.excludedReason,
      excludedAt: performanceRecords.excludedAt,
      landingPageCode: landingPages.code,
      landingPageName: landingPages.name,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    // PK join: names the rule behind a rule-excluded row (R-007).
    .leftJoin(exclusionRules, eq(exclusionRules.id, performanceRecords.excludedRuleId))
    // …and, for a WHOLE-CAMPAIGN rule, the campaign it targets (PK join).
    .leftJoin(parentCampaigns, eq(parentCampaigns.id, exclusionRules.parentCampaignId))
    // PK joins off columns the row already carries — the admission price for
    // a defaultHidden column (docs/decisions/tables-columns.md). Every
    // creative has a product, so the inner join drops nothing.
    .innerJoin(products, eq(products.id, creatives.productId))
    .leftJoin(landingPages, eq(landingPages.id, performanceRecords.landingPageId))
    .where(detailCond(scope, range, acct, includeExcluded))
    .orderBy(desc(performanceRecords.date), desc(performanceRecords.spend))
    .limit(2000);
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    creativeName: r.creativeName,
    platform: r.platform as Platform,
    spend: num(r.spend),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    conversions: numOrNull(r.conversions),
    conversionValue: numOrNull(r.conversionValue),
    landingPageViews: numOrNull(r.landingPageViews),
    addToCart: numOrNull(r.addToCart),
    addPayment: numOrNull(r.addPayment),
    videoViews2s: numOrNull(r.videoViews2s),
    videoViews25: numOrNull(r.videoViews25),
    videoViews50: numOrNull(r.videoViews50),
    videoViews75: numOrNull(r.videoViews75),
    videoViews100: numOrNull(r.videoViews100),
    excludedFromAggregates: r.excludedFromAggregates,
    excludedSource: (r.excludedSource ?? null) as "manual" | "rule" | null,
    excludedRuleKind: r.excludedRuleKind ?? null,
    excludedRuleObjective: r.excludedRuleObjective ?? null,
    excludedRuleCampaign: r.excludedRuleCampaign ?? null,
    creativeType: r.creativeType as CreativeType,
    // Stored unordered; presented in funnel order like every other surface.
    creativeStages: sortStages(r.creativeStages ?? []),
    creativePriority: r.creativePriority,
    creativeLaunchDate: r.creativeLaunchDate,
    productName: r.productName,
    excludedReason: r.excludedReason,
    excludedAt: r.excludedAt,
    landingPageCode: r.landingPageCode,
    landingPageName: r.landingPageName,
  }));
}

// =====================================================================
// Detail: day-level rollup (all creatives merged) — for the records table's
// "group by day" toggle. One row per date, every metric field SUMmed.
// =====================================================================

export interface CampaignDayRow {
  date: string;
  records: number;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  /**
   * NULL when no row that day measured it — a google campaign's funnel, an
   * image campaign's video — rendered "—" like the raw view, never a measured
   * 0 (NULL ≠ 0). A filled GAP day is all zeros, as before.
   */
  landingPageViews: number | null;
  addToCart: number | null;
  addPayment: number | null;
  videoViews2s: number | null;
  videoViews25: number | null;
  videoViews50: number | null;
  videoViews75: number | null;
  videoViews100: number | null;
}

export async function campaignRecordsByDay(
  scope: CampaignScope,
  range: Range,
  includeExcluded?: boolean,
): Promise<CampaignDayRow[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      date: performanceRecords.date,
      records: sql<number>`COUNT(*)::int`,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      landingPageViews: sumLandingPageViews,
      addToCart: sumAddToCart,
      addPayment: sumAddPayment,
      videoViews2s: sumVideoViews2s,
      videoViews25: sumVideoViews25,
      videoViews50: sumVideoViews50,
      videoViews75: sumVideoViews75,
      videoViews100: sumVideoViews100,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    .where(detailCond(scope, range, acct, includeExcluded))
    .groupBy(performanceRecords.date)
    .orderBy(desc(performanceRecords.date));
  // Fill interior no-data days with all-zero rows (everything here is a SUM /
  // COUNT), then restore this function's newest-first ordering.
  return fillDailyGaps(
    rows.map((r) => ({
      date: r.date,
      records: num(r.records),
      spend: num(r.spend),
      impressions: num(r.impressions),
      clicks: num(r.clicks),
      conversions: num(r.conversions),
      conversionValue: num(r.conversionValue),
      landingPageViews: numOrNull(r.landingPageViews),
      addToCart: numOrNull(r.addToCart),
      addPayment: numOrNull(r.addPayment),
      videoViews2s: numOrNull(r.videoViews2s),
      videoViews25: numOrNull(r.videoViews25),
      videoViews50: numOrNull(r.videoViews50),
      videoViews75: numOrNull(r.videoViews75),
      videoViews100: numOrNull(r.videoViews100),
    })),
    {
      dateKey: "date",
      additiveKeys: [
        "records",
        "spend",
        "impressions",
        "clicks",
        "conversions",
        "conversionValue",
        "landingPageViews",
        "addToCart",
        "addPayment",
        "videoViews2s",
        "videoViews25",
        "videoViews50",
        "videoViews75",
        "videoViews100",
      ],
    },
  ).reverse();
}

// =====================================================================
// Detail: per-creative daily series — one line per creative in the chart.
// =====================================================================

export interface CampaignCreativeDailyPoint {
  date: string;
  creativeId: string;
  creativeName: string;
  spend: number;
  impressions: number;
  clicks: number;
  landingPageViews: number;
  conversions: number;
  conversionValue: number;
  cpm: number | null;
  cpc: number | null;
  cpa: number | null;
  ctr: number | null;
  voc: number | null;
  cvr: number | null;
  roas: number | null;
}

export async function campaignDailyByCreative(
  scope: CampaignScope,
  range: Range,
  includeExcluded?: boolean,
): Promise<CampaignCreativeDailyPoint[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      date: performanceRecords.date,
      creativeId: creatives.id,
      creativeName: creatives.name,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      landingPageViews: sumLandingPageViews,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      cpm,
      cpc,
      cpa,
      ctr,
      voc,
      cvr,
      roas,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    .where(detailCond(scope, range, acct, includeExcluded))
    .groupBy(performanceRecords.date, creatives.id, creatives.name)
    .orderBy(asc(performanceRecords.date));
  // Fill interior no-data days PER CREATIVE (each line over its own
  // first→last span): 0 for sums, null for ratios so the line breaks.
  return fillDailyGaps(
    rows.map((r) => ({
      date: r.date,
      creativeId: r.creativeId,
      creativeName: r.creativeName,
      spend: num(r.spend),
      impressions: num(r.impressions),
      clicks: num(r.clicks),
      landingPageViews: num(r.landingPageViews),
      conversions: num(r.conversions),
      conversionValue: num(r.conversionValue),
      cpm: numOrNull(r.cpm),
      cpc: numOrNull(r.cpc),
      cpa: numOrNull(r.cpa),
      ctr: numOrNull(r.ctr),
      voc: numOrNull(r.voc),
      cvr: numOrNull(r.cvr),
      roas: numOrNull(r.roas),
    })),
    {
      dateKey: "date",
      groupKey: "creativeId",
      additiveKeys: [
        "spend",
        "impressions",
        "clicks",
        "landingPageViews",
        "conversions",
        "conversionValue",
      ],
      ratioKeys: ["cpm", "cpc", "cpa", "ctr", "voc", "cvr", "roas"],
    },
  );
}

// =====================================================================
// "Break down by" (2026-12, Ads list 18.17) — one creative's row of an ad
// set's (or a campaign's) creatives table, per day, week or month.
// =====================================================================

export type CampaignCreativePeriod = Pick<
  CampaignCreativeRow,
  | "spend"
  | "impressions"
  | "clicks"
  | "conversions"
  | "conversionValue"
  | "ctr"
  | "cvr"
  | "cpa"
  | "roas"
  | "landingPageViews"
  | "addToCart"
  | "addPayment"
  | "voc"
  | "cpm"
  | "cpc"
  | "hookRate"
  | "holdRate"
> & {
  /** The period's first day (ISO). */
  key: string;
};

/**
 * The creative's records in this scope per period, oldest first — the same
 * WHERE as `campaignCreatives`, narrowed to the one creative, so the periods
 * add up to its row. A period with no record is left out.
 */
export async function campaignCreativePeriods(
  scope: CampaignScope,
  range: Range,
  includeExcluded: boolean | undefined,
  creativeId: string,
  by: "day" | "week" | "month",
): Promise<CampaignCreativePeriod[]> {
  const acct = await getActiveAccountId();
  const key = periodStart(by);
  const rows = await db
    .select({
      key,
      spend: sumSpend,
      impressions: sumImpressions,
      clicks: sumClicks,
      conversions: sumConversions,
      conversionValue: sumConversionValue,
      ctr,
      cvr,
      cpa,
      roas,
      landingPageViews: sumLandingPageViews,
      addToCart: sumAddToCart,
      addPayment: sumAddPayment,
      voc,
      cpm,
      cpc,
      hookRate,
      holdRate,
    })
    .from(performanceRecords)
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    .where(
      and(
        detailCond(scope, range, acct, includeExcluded),
        eq(performanceRecords.creativeId, creativeId),
      ),
    )
    .groupBy(key)
    .orderBy(asc(key));
  return rows.map((r) => ({
    key: String(r.key),
    spend: num(r.spend),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    conversions: num(r.conversions),
    conversionValue: num(r.conversionValue),
    ctr: numOrNull(r.ctr),
    cvr: numOrNull(r.cvr),
    cpa: numOrNull(r.cpa),
    roas: numOrNull(r.roas),
    landingPageViews: numOrNull(r.landingPageViews),
    addToCart: numOrNull(r.addToCart),
    addPayment: numOrNull(r.addPayment),
    voc: numOrNull(r.voc),
    cpm: numOrNull(r.cpm),
    cpc: numOrNull(r.cpc),
    hookRate: numOrNull(r.hookRate),
    holdRate: numOrNull(r.holdRate),
  }));
}
