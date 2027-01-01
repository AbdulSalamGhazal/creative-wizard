/**
 * Campaigns ("All Campaigns") query layer — powers the single campaigns table.
 *
 * Everything is range-bounded (the page always supplies from/to). Additive
 * metrics are summed; ratio metrics (CPA/ROAS/AOV/CTR/CPM/CvR) are weighted
 * from the sums, never averaged.
 *
 * Data note: this brand's "orders/revenue" are the platform-reported
 * `conversions` / `conversion_value` summed across platforms (the chosen
 * source of truth — there is no GA4 blended feed).
 */

import { and, asc, between, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  campaignObjectiveEnum,
  campaigns,
  parentCampaigns,
  performanceRecords,
  platformEnum,
} from "@/db/schema";
import { networkPlatforms, type AdNetwork } from "@/lib/campaign";
import {
  aov as aovSql,
  cpm as cpmSql,
  ctr as ctrSql,
  cvr as cvrSql,
  cpa as cpaSql,
  cpc as cpcSql,
  roas as roasSql,
  voc as vocSql,
  sumAddPayment,
  sumAddToCart,
  sumClicks,
  sumConversionValue,
  sumConversions,
  sumImpressions,
  sumLandingPageViews,
  sumSpend,
  periodStart,
} from "@/lib/metrics";
import { getActiveAccountId } from "@/lib/tenant";
import { campaignStatusFor, campaignStatusMap } from "@/db/queries/campaign-status";
import type { CampaignStatus } from "@/lib/campaign-status";
import { numOrNull } from "@/db/queries/values";
import {
  isBudgetSetUp,
  matchesBudgetFilter,
  type BudgetFilter,
  type BudgetLevel,
  type BudgetType,
  type UtilizationBand,
} from "@/lib/campaign-budget";

type Platform = (typeof platformEnum)[number];
type CampaignObjective = (typeof campaignObjectiveEnum)[number];

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

export interface PortfolioFilters {
  /** Required — the page defaults to the last 30 days when no range is set. */
  from: string;
  to: string;
  platforms?: Platform[];
  /** Campaign objective(s) — registry attribute, multi-select. */
  objectives?: CampaignObjective[];
  /** Dynamic status (active/inactive) — derived, filtered in JS post-query. */
  statuses?: CampaignStatus[];
  /** Campaign-name search (case-insensitive substring). */
  q?: string;
  includeExcluded?: boolean;
  /**
   * The campaign's budget setup, at both levels: `campaign` (CBO), `adset`
   * (ABO), `needed` = no setup yet — on the Campaigns list those are listed
   * whatever the range, since an upload of ANY date refuses them (E070);
   * `set` = any setup.
   */
  budget?: BudgetFilter;
}

/**
 * `search` says what `q` SELECTS (2026-11). On the Ad sets list it narrows to
 * the matching ad sets. On the Campaigns list it only decides WHICH campaigns
 * are listed — a campaign whose name, any ad set's name or any creative it
 * ran matches — and every listed campaign keeps its WHOLE total (user
 * decision: a found campaign must not show a slice of itself under its own
 * name). Platform and objective still narrow the records at both levels.
 */
function baseConds(
  f: PortfolioFilters,
  range: { from: string; to: string },
  acct: string,
  search: "adset" | "campaign" = "adset",
): SQL[] {
  const c: SQL[] = [
    eq(performanceRecords.accountId, acct),
    between(performanceRecords.date, range.from, range.to),
  ];
  if (!f.includeExcluded) {
    c.push(eq(performanceRecords.excludedFromAggregates, false));
  }
  if (f.platforms && f.platforms.length > 0) {
    c.push(inArray(performanceRecords.platform, f.platforms));
  }
  if (f.objectives && f.objectives.length > 0) {
    // campaigns is joined in portfolioCampaigns, so this filters on the
    // registry's objective for each row's campaign.
    c.push(inArray(campaigns.objective, f.objectives));
  }
  if (f.q && f.q.trim()) {
    const like = `%${f.q.trim()}%`;
    // Match on the campaign name OR on a creative name — and when a creative
    // matches, keep the WHOLE campaign (every campaign that runs that creative),
    // not just that creative's rows. So the second arm is a campaign-level IN.
    if (search === "campaign") {
      // A stored ad-set name carries its campaign's name, so one ILIKE covers
      // both; the creative arm is the same ad-set-level IN as below.
      c.push(
        sql`${campaigns.parentId} IN (
          SELECT c2.parent_id
          FROM campaigns c2
          WHERE c2.account_id = ${acct}
            AND (
              c2.name ILIKE ${like}
              OR c2.id IN (
                SELECT DISTINCT pr2.campaign_id
                FROM performance_records pr2
                JOIN creatives cr2 ON cr2.id = pr2.creative_id
                WHERE pr2.account_id = ${acct} AND cr2.name ILIKE ${like}
              )
            )
        )`,
      );
      return c;
    }
    c.push(
      or(
        ilike(campaigns.name, like),
        sql`${performanceRecords.campaignId} IN (
          SELECT DISTINCT pr2.campaign_id
          FROM performance_records pr2
          JOIN creatives cr2 ON cr2.id = pr2.creative_id
          WHERE pr2.account_id = ${acct} AND cr2.name ILIKE ${like}
        )`,
      )!,
    );
  }
  return c;
}

/**
 * The metric columns every Campaigns-table row carries — one projection for
 * the ad-set list, the campaign list and a row's period split (2026-12), so
 * the three can never disagree on a formula.
 */
const metricSelect = {
  creativeIds: sql<string[] | null>`array_agg(DISTINCT ${performanceRecords.creativeId})`,
  platforms: sql<Platform[]>`array_agg(DISTINCT ${performanceRecords.platform})`,
  creatives: sql<number>`COUNT(DISTINCT ${performanceRecords.creativeId})::int`,
  spend: sumSpend,
  impressions: sumImpressions,
  clicks: sumClicks,
  lpv: sumLandingPageViews,
  orders: sumConversions,
  revenue: sumConversionValue,
  cpa: cpaSql,
  roas: roasSql,
  aov: aovSql,
  ctr: ctrSql,
  cpm: cpmSql,
  cvr: cvrSql,
  lastDate: sql<string | null>`MAX(${performanceRecords.date})`,
  voc: vocSql,
  cpc: cpcSql,
  addToCart: sumAddToCart,
  addPayment: sumAddPayment,
  firstDate: sql<string | null>`MIN(${performanceRecords.date})`,
};

type MetricRaw = { [K in keyof typeof metricSelect]: unknown };

/** The metric half of a row, read back from `metricSelect`'s columns. */
export type PortfolioMetrics = Pick<
  PortfolioCampaignRow,
  | "platforms" | "creatives" | "spend" | "impressions" | "clicks" | "lpv" | "orders"
  | "revenue" | "cpa" | "roas" | "aov" | "ctr" | "cpm" | "cvr" | "lastDate" | "voc"
  | "cpc" | "addToCart" | "addPayment" | "firstDate"
>;

function readMetrics(row: MetricRaw): PortfolioMetrics {
  return {
    platforms: (row.platforms as Platform[] | null) ?? [],
    creatives: num(row.creatives),
    spend: num(row.spend),
    impressions: num(row.impressions),
    clicks: num(row.clicks),
    lpv: numOrNull(row.lpv),
    orders: num(row.orders),
    revenue: num(row.revenue),
    cpa: numOrNull(row.cpa),
    roas: numOrNull(row.roas),
    aov: numOrNull(row.aov),
    ctr: numOrNull(row.ctr),
    cpm: numOrNull(row.cpm),
    cvr: numOrNull(row.cvr),
    lastDate: (row.lastDate as string | null) ?? null,
    voc: numOrNull(row.voc),
    cpc: numOrNull(row.cpc),
    addToCart: numOrNull(row.addToCart),
    addPayment: numOrNull(row.addPayment),
    firstDate: (row.firstDate as string | null) ?? null,
  };
}

/** A row with no record in the range: nothing to show but "—" (NULL ≠ 0). */
const EMPTY_METRICS: PortfolioMetrics = {
  platforms: [],
  creatives: 0,
  spend: 0,
  impressions: 0,
  clicks: 0,
  lpv: null,
  orders: 0,
  revenue: 0,
  cpa: null,
  roas: null,
  aov: null,
  ctr: null,
  cpm: null,
  cvr: null,
  lastDate: null,
  voc: null,
  cpc: null,
  addToCart: null,
  addPayment: null,
  firstDate: null,
};

/**
 * A list's rows plus the ONE figure its total row cannot add up from them:
 * the creatives that ran, each counted ONCE. A creative in three ad sets (or
 * three campaigns) is three rows' worth of `creatives`, so summing the column
 * over-counts it — the total is the size of the union instead.
 */
export interface PortfolioList<Row> {
  rows: Row[];
  creativesTotal: number;
}

const unionSize = (sets: ReadonlyArray<readonly string[] | null>): number => {
  const all = new Set<string>();
  for (const ids of sets) for (const id of ids ?? []) all.add(id);
  return all.size;
};

// =====================================================================
// Per-campaign rows — power the campaigns table
// =====================================================================

/** The campaign's budget setup on a list row; all null until it is complete. */
export interface RowBudgetSetup {
  budgetLevel: BudgetLevel | null;
  budgetType: BudgetType | null;
  /** A lifetime budget's last day. */
  budgetEndDate: string | null;
}

/** Columns of the `parent_campaigns` row both lists already read. */
const budgetSetupSelect = {
  budgetLevel: parentCampaigns.budgetLevel,
  budgetType: parentCampaigns.budgetType,
  budgetEndDate: parentCampaigns.budgetEndDate,
};

function readBudgetSetup(row: RowBudgetSetup): RowBudgetSetup {
  const done = isBudgetSetUp({
    level: row.budgetLevel,
    type: row.budgetType,
    endDate: row.budgetEndDate,
  });
  if (!done) return { budgetLevel: null, budgetType: null, budgetEndDate: null };
  return {
    budgetLevel: row.budgetLevel,
    budgetType: row.budgetType,
    budgetEndDate: row.budgetType === "lifetime" ? row.budgetEndDate : null,
  };
}

export interface PortfolioCampaignRow extends RowBudgetSetup {
  campaignId: string;
  campaign: string;
  /** The CAMPAIGN this ad set sits under, and its network — the way up. */
  parentCampaign: string;
  network: AdNetwork;
  objective: CampaignObjective;
  /** Dynamic liveness (spend-derived), computed over all data — not the range. */
  status: CampaignStatus;
  platforms: Platform[];
  creatives: number;
  spend: number;
  impressions: number;
  clicks: number;
  /** NULL when the platform never reports LP views (google) — NULL ≠ 0. */
  lpv: number | null;
  orders: number;
  revenue: number;
  cpa: number | null;
  roas: number | null;
  aov: number | null;
  ctr: number | null;
  cpm: number | null;
  cvr: number | null;
  lastDate: string | null;
  // ── Offered, hidden by default (2026-11): free at this grain ──
  /** Views over clicks — google's rows sit out of both sides (lib/metrics). */
  voc: number | null;
  cpc: number | null;
  /** NULL when the campaign's platform never reports the step (NULL ≠ 0). */
  addToCart: number | null;
  addPayment: number | null;
  /** The first day in the range with a record (MIN(date)). */
  firstDate: string | null;
  /** When the campaign was registered — a PK-join column. */
  createdAt: string;
  /** The CAMPAIGN's id (a campaign row: its own) and the ad set's own name ("" on a campaign row). */
  parentId: string;
  adsetName: string;
  /**
   * Budget (2026-12) — attached by the page ONLY while a budget column is
   * shown (`attachBudgets`); absent otherwise. `budgetShared` = the ad set
   * spends its campaign's budget (CBO), so the figures are the campaign's.
   */
  budget?: number | null;
  budgetUsed?: number | null;
  budgetBand?: UtilizationBand | null;
  budgetSpend?: number;
  budgetBase?: number;
  budgetShared?: boolean;
  /**
   * False for an ad set listed with no record in the range — under its
   * campaign in the "With ad sets" view (2026-12, list 5.13): "—", never 0.
   * Absent = it has data (the ad-set list only lists rows that ran).
   */
  hasData?: boolean;
  /**
   * Set on a "Break down by" row (2026-12): the id of the row it splits.
   * Its `campaign` is the period's label and its numbers are that period's.
   */
  breakdownOf?: string;
}

export async function portfolioCampaigns(
  f: PortfolioFilters,
  range?: { from: string; to: string },
): Promise<PortfolioCampaignRow[]> {
  return (await portfolioCampaignList(f, range)).rows;
}

/** The Ad sets list: its rows, and its creatives counted once. */
export async function portfolioCampaignList(
  f: PortfolioFilters,
  range?: { from: string; to: string },
): Promise<PortfolioList<PortfolioCampaignRow>> {
  const acct = await getActiveAccountId();
  const r = range ?? { from: f.from, to: f.to };
  const rows = await db
    .select({
      campaignId: campaigns.id,
      campaign: campaigns.name,
      parentCampaign: parentCampaigns.name,
      network: parentCampaigns.network,
      objective: campaigns.objective,
      ...metricSelect,
      createdAt: campaigns.createdAt,
      parentId: parentCampaigns.id,
      adsetName: campaigns.adsetName,
      ...budgetSetupSelect,
    })
    .from(performanceRecords)
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    // Every ad set has its campaign (`parent_id` is NOT NULL since the
    // contract migration) — a PK join, grouped with the ad set.
    .innerJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId))
    .where(and(...baseConds(f, r, acct)))
    .groupBy(campaigns.id, parentCampaigns.id)
    .orderBy(desc(sumSpend));
  const creativeIdsOf = new Map(rows.map((row) => [row.campaignId, row.creativeIds]));
  const base = rows.map((row) => ({
    campaignId: row.campaignId,
    campaign: row.campaign,
    parentCampaign: row.parentCampaign,
    network: row.network,
    objective: row.objective,
    ...readMetrics(row),
    createdAt: row.createdAt.toISOString(),
    parentId: row.parentId,
    adsetName: row.adsetName,
    ...readBudgetSetup(row),
  }));

  // Attach dynamic status (computed over ALL data — current liveness, not the
  // range) and apply the status filter here: a derived value can't be a SQL
  // WHERE, so it's filtered in the query layer (like Library/Summary status).
  const statusMap = await campaignStatusMap();
  const rowsWithStatus: PortfolioCampaignRow[] = base.map((b) => ({
    ...b,
    status: campaignStatusFor(statusMap, b.campaignId),
  }));
  const want = f.statuses && f.statuses.length > 0 ? new Set(f.statuses) : null;
  const kept = rowsWithStatus.filter(
    (row) => (!want || want.has(row.status)) && matchesBudgetFilter(row.budgetLevel, f.budget),
  );
  return {
    rows: kept,
    creativesTotal: unionSize(kept.map((row) => creativeIdsOf.get(row.campaignId) ?? null)),
  };
}

// =====================================================================
// Per-CAMPAIGN rows (2026-11) — the Campaigns list. A campaign is a
// `parent_campaigns` row; its numbers are the component sums of every record
// of its ad sets (never a roll-up of per-ad-set ratios).
// =====================================================================

export interface PortfolioParentRow extends PortfolioCampaignRow {
  /** `campaignId` is the CAMPAIGN's id and `campaign` its own name here. */
  network: AdNetwork;
  /** Registered ad sets — the registry count, whatever the filters say. */
  adSets: number;
  /** The objectives its ad sets carry, in vocabulary order (`objective` = the first). */
  objectives: CampaignObjective[];
  /** False for a campaign with no record in the range (a never-run one is listed too). */
  hasData: boolean;
}

/**
 * The Campaigns list. Same filters and the same narrowing as the ad-set list
 * (`baseConds`): a platform or objective filter narrows the RECORDS, so a
 * campaign's row totals what matches. Status = active when ANY ad set is
 * (rolled up from the one cached `campaignStatusMap()` — no new scan).
 *
 * REGISTRY-AWARE: a campaign that has NEVER had a record is listed too, with
 * no numbers — a just-registered campaign must be findable. One that has
 * records, but none in this range, is left out exactly like an ad set.
 */
export async function portfolioParentCampaigns(
  f: PortfolioFilters,
  range?: { from: string; to: string },
): Promise<PortfolioParentRow[]> {
  return (await portfolioParentCampaignList(f, range)).rows;
}

/** The Campaigns list: its rows, and its creatives counted once. */
export async function portfolioParentCampaignList(
  f: PortfolioFilters,
  range?: { from: string; to: string },
): Promise<PortfolioList<PortfolioParentRow>> {
  const acct = await getActiveAccountId();
  const r = range ?? { from: f.from, to: f.to };
  const [metricRows, registry, statusMap] = await Promise.all([
    db
      .select({
        parentId: campaigns.parentId,
        ...metricSelect,
      })
      .from(performanceRecords)
      .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
      .where(and(...baseConds(f, r, acct, "campaign")))
      .groupBy(campaigns.parentId),
    // The registry: every campaign with its ad sets, and whether each ad set
    // has ever had a record (an index probe per ad set, never a scan).
    db
      .select({
        parentId: parentCampaigns.id,
        name: parentCampaigns.name,
        network: parentCampaigns.network,
        createdAt: parentCampaigns.createdAt,
        ...budgetSetupSelect,
        adSetId: campaigns.id,
        adSetName: campaigns.name,
        objective: campaigns.objective,
        platform: campaigns.platform,
        everRan: sql<boolean>`EXISTS (
          SELECT 1 FROM performance_records pr3
          WHERE pr3.account_id = ${acct} AND pr3.campaign_id = ${campaigns.id}
        )`,
      })
      .from(parentCampaigns)
      .leftJoin(
        campaigns,
        and(eq(campaigns.parentId, parentCampaigns.id), eq(campaigns.accountId, acct)),
      )
      .where(eq(parentCampaigns.accountId, acct)),
    campaignStatusMap(),
  ]);

  interface Reg {
    name: string;
    network: AdNetwork;
    createdAt: Date;
    adSets: Array<{ id: string; name: string; objective: CampaignObjective; platform: Platform }>;
    everRan: boolean;
    budget: RowBudgetSetup;
  }
  const reg = new Map<string, Reg>();
  for (const row of registry) {
    const entry: Reg = reg.get(row.parentId) ?? {
      name: row.name,
      network: row.network,
      createdAt: row.createdAt,
      adSets: [],
      everRan: false,
      budget: readBudgetSetup(row),
    };
    if (
      row.adSetId !== null &&
      row.adSetName !== null &&
      row.objective !== null &&
      row.platform !== null
    ) {
      entry.adSets.push({
        id: row.adSetId,
        name: row.adSetName,
        objective: row.objective,
        platform: row.platform,
      });
      if (row.everRan) entry.everRan = true;
    }
    reg.set(row.parentId, entry);
  }

  const facts = (parentId: string, entry: Reg) => {
    const objectives = campaignObjectiveEnum.filter((o) =>
      entry.adSets.some((a) => a.objective === o),
    );
    const status: CampaignStatus = entry.adSets.some(
      (a) => campaignStatusFor(statusMap, a.id) === "active",
    )
      ? "active"
      : "inactive";
    return {
      campaignId: parentId,
      campaign: entry.name,
      // A campaign row IS the campaign — the ad-set rows' "way up" field.
      parentCampaign: entry.name,
      network: entry.network,
      adSets: entry.adSets.length,
      objectives,
      objective: objectives[0] ?? campaignObjectiveEnum[0],
      status,
      createdAt: entry.createdAt.toISOString(),
      parentId,
      adsetName: "",
      ...entry.budget,
    };
  };

  const out: PortfolioParentRow[] = [];
  const seen = new Set<string>();
  const creativeIdsOf = new Map<string, string[] | null>();
  for (const row of metricRows) {
    const entry = reg.get(row.parentId);
    if (!entry) continue;
    seen.add(row.parentId);
    creativeIdsOf.set(row.parentId, row.creativeIds);
    out.push({
      ...facts(row.parentId, entry),
      hasData: true,
      ...readMetrics(row),
    });
  }
  out.sort((a, b) => b.spend - a.spend);

  // The never-run campaigns, after the ones with data — held to the SAME
  // filters, read off the registry (there are no records to narrow).
  const q = f.q?.trim().toLowerCase();
  const wantPlatforms = f.platforms ?? [];
  const wantObjectives = f.objectives ?? [];
  const never: PortfolioParentRow[] = [];
  for (const [parentId, entry] of reg) {
    // "Budget setup needed" lists a campaign that ran outside the range too.
    if (seen.has(parentId) || (entry.everRan && f.budget !== "needed")) continue;
    const platforms = [...new Set(entry.adSets.map((a) => a.platform))];
    if (wantPlatforms.length > 0) {
      const where = platforms.length > 0 ? platforms : networkPlatforms(entry.network);
      if (!where.some((p) => wantPlatforms.includes(p))) continue;
    }
    if (
      wantObjectives.length > 0 &&
      !entry.adSets.some((a) => wantObjectives.includes(a.objective))
    ) {
      continue;
    }
    if (q) {
      const hit =
        entry.name.toLowerCase().includes(q) ||
        entry.adSets.some((a) => a.name.toLowerCase().includes(q));
      if (!hit) continue;
    }
    never.push({
      ...facts(parentId, entry),
      hasData: false,
      ...EMPTY_METRICS,
      platforms,
    });
  }
  never.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const all = [...out, ...never];
  const want = f.statuses && f.statuses.length > 0 ? new Set(f.statuses) : null;
  const rows = all.filter(
    (row) =>
      (!want || want.has(row.status)) && matchesBudgetFilter(row.budgetLevel, f.budget),
  );
  return {
    rows,
    creativesTotal: unionSize(rows.map((row) => creativeIdsOf.get(row.campaignId) ?? null)),
  };
}

// =====================================================================
// "With ad sets" (2026-12, Ads list 5.4–5.6, 5.13) — every registered ad set
// of the listed campaigns, under its campaign. One with no record in the
// range is listed too, with no numbers.
// =====================================================================

/**
 * The ad sets under `parentIds`, each campaign's ad sets in full. The same
 * record filters as the campaign rows above them (dates, platform, objective,
 * Excluded) narrow the NUMBERS; the search and the status filter chose the
 * campaigns, so they never drop one of a listed campaign's ad sets.
 */
export async function portfolioAdSetsUnder(
  f: PortfolioFilters,
  parentIds: readonly string[],
): Promise<PortfolioCampaignRow[]> {
  if (parentIds.length === 0) return [];
  const acct = await getActiveAccountId();
  const wanted = new Set(parentIds);
  const [{ rows: ran }, registry, statusMap] = await Promise.all([
    portfolioCampaignList({ ...f, q: undefined, statuses: undefined, budget: undefined }),
    db
      .select({
        campaignId: campaigns.id,
        campaign: campaigns.name,
        parentCampaign: parentCampaigns.name,
        network: parentCampaigns.network,
        objective: campaigns.objective,
        platform: campaigns.platform,
        createdAt: campaigns.createdAt,
        parentId: parentCampaigns.id,
        adsetName: campaigns.adsetName,
        ...budgetSetupSelect,
      })
      .from(campaigns)
      .innerJoin(parentCampaigns, eq(parentCampaigns.id, campaigns.parentId))
      .where(and(eq(campaigns.accountId, acct), inArray(campaigns.parentId, [...parentIds]))),
    campaignStatusMap(),
  ]);
  const out = ran.filter((r) => wanted.has(r.parentId));
  const seen = new Set(out.map((r) => r.campaignId));
  for (const a of registry) {
    if (seen.has(a.campaignId)) continue;
    out.push({
      campaignId: a.campaignId,
      campaign: a.campaign,
      parentCampaign: a.parentCampaign,
      network: a.network,
      objective: a.objective,
      status: campaignStatusFor(statusMap, a.campaignId),
      ...EMPTY_METRICS,
      platforms: [a.platform],
      createdAt: a.createdAt.toISOString(),
      parentId: a.parentId,
      adsetName: a.adsetName,
      ...readBudgetSetup(a),
      hasData: false,
    });
  }
  return out;
}

// =====================================================================
// "Break down by" (2026-12, Ads list 18.16) — ONE row's numbers per day,
// week or month, from the same records and the same projection as the row.
// =====================================================================

export interface PortfolioPeriod extends PortfolioMetrics {
  /** The period's first day (ISO) — the day, its Sunday, or the 1st. */
  key: string;
}

/**
 * A campaign's (every ad set's records) or an ad set's numbers per period,
 * oldest first. The row's own filters narrow the records — dates, platform,
 * objective, Excluded — so the periods add up to the row (the search chose
 * the row and narrows nothing here). A period with no record is left out.
 */
export async function portfolioRowBreakdown(
  f: PortfolioFilters,
  target: { level: "campaign" | "adset"; id: string },
  by: "day" | "week" | "month",
): Promise<PortfolioPeriod[]> {
  const acct = await getActiveAccountId();
  const key = periodStart(by);
  const rows = await db
    .select({ key, ...metricSelect })
    .from(performanceRecords)
    .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
    .where(
      and(
        ...baseConds({ ...f, q: undefined }, { from: f.from, to: f.to }, acct),
        target.level === "campaign"
          ? eq(campaigns.parentId, target.id)
          : eq(campaigns.id, target.id),
      ),
    )
    .groupBy(key)
    .orderBy(asc(key));
  return rows.map((row) => ({ key: row.key, ...readMetrics(row) }));
}
