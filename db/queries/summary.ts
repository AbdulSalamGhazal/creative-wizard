import {
  and,
  asc,
  between,
  eq,
  ilike,
  inArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  creatives,
  creativeAngles,
  campaigns,
  creativeTypeEnum,
  performanceRecords,
  platformEnum,
  products,
  users,
} from "@/db/schema";
import {
  aov,
  ctr,
  cpa,
  cpc,
  cpm,
  completeRate,
  cvr,
  hookRate,
  holdRate,
  periodStart,
  platformMetrics,
  ratioParts,
  roas,
  sumClicks,
  sumConversionValue,
  sumConversions,
  sumImpressions,
  sumLandingPageViews,
  sumSpend,
  voc,
} from "@/lib/metrics";
import {
  METRIC_META,
  type MetricColumnKey,
  type MetricFilterCondition,
  type RateFilterCondition,
  type SortDir,
} from "@/validators/summary";
import {
  DEFAULT_RATING_CONFIG,
  rateBlock,
  rulesForScope,
  type RatableBlock,
  type RatingConfig,
} from "@/lib/rating";
import { getActiveAccountId } from "@/lib/tenant";
import { fairTestFor, getFairTests } from "@/db/queries/fair-test";
import { resolveSummarySort, sortSummaryRows } from "@/lib/summary-sort";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { splitPriorityFilter } from "@/lib/priority";
import { sortStages, splitStageFilter } from "@/lib/funnel-stages";
import { creativeStatusMap, statusFor } from "@/db/queries/creative-status";
import {
  type CreativeStatus as DynamicCreativeStatus,
  type PlatformStatus,
} from "@/lib/creative-status";
import { numOrNull } from "@/db/queries/values";

type Platform = (typeof platformEnum)[number];
type CreativeType = (typeof creativeTypeEnum)[number];

/** Status-filter input — keep rows whose dynamic status on the chosen scope is
 *  in `statuses`. Scope "total" → general roll-up; a platform → that platform's
 *  per-platform status. Mirrors the rate filter's scope handling. */
export interface StatusFilterInput {
  scope: "total" | Platform;
  statuses: DynamicCreativeStatus[];
}

export interface SummaryFilterInput {
  from?: string;
  to?: string;
  q?: string;
  productIds?: string[];
  /** Platforms to render columns for. Capped to ≤3 by the validator. */
  platforms?: Platform[];
  types?: CreativeType[];
  angles?: string[];
  creatorIds?: string[];
  /** Priority filter tokens: "3" | "2" | "1" | "unrated". */
  priorities?: string[];
  /** Stage filter tokens: a FUNNEL_STAGES value, or "unassigned". OVERLAP. */
  stages?: string[];
  includeExcluded?: boolean;
  sort?: string;
  dir?: SortDir;
  /** Numeric predicates applied to each creative's blended total (ANDed). */
  metricFilters?: MetricFilterCondition[];
  /** Categorical rating filter (scope + selected ratings). */
  rateFilter?: RateFilterCondition | null;
  /** Dynamic status filter (scope + selected statuses). */
  statusFilter?: StatusFilterInput | null;
  /** Rules driving the rating (default + per-platform) — for rate sort/filter. */
  ratingConfig?: RatingConfig;
}

export interface PlatformMetricBlock {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number | null;
  conversionValue: number | null;
  ctr: number | null;
  cpm: number | null;
  cpc: number | null;
  cpa: number | null;
  roas: number | null;
  hookRate: number | null;
  holdRate: number | null;
  completeRate: number | null;
  landingPageViews: number;
  voc: number | null;
  cvr: number | null;
  /**
   * Average order value = revenue / orders (2026-11, offered hidden). The
   * blended total reads `lib/metrics`' `aov`; a platform block recombines its
   * OWN component sums (Σ value / Σ conversions) — never an average of ratios.
   */
  aov: number | null;
  /**
   * The component sums behind the guarded ratios (VOC, CvR, hook, hold,
   * complete) — `lib/metrics`' `ratioParts` — so a Total row over several
   * blocks recombines Σnum / Σden instead of showing "—" (2026-12).
   * Optional: a block built without them (a test fixture) totals to "—".
   */
  parts?: RatioParts;
}

export const RATIO_PART_KEYS = [
  "vocNum",
  "vocDen",
  "cvrNum",
  "cvrDen",
  "hookNum",
  "hookDen",
  "holdNum",
  "holdDen",
  "completeNum",
  "completeDen",
] as const;
export type RatioParts = Record<(typeof RATIO_PART_KEYS)[number], number>;

export interface SummaryRow {
  creativeId: string;
  name: string;
  productName: string;
  productId: string;
  type: CreativeType;
  /** Dynamic general status — derived roll-up across platforms (new/active/pause/terminated). */
  generalStatus: DynamicCreativeStatus;
  /** Dynamic per-platform status for platforms this creative has presence on. */
  perPlatformStatus: Partial<Record<Platform, PlatformStatus>>;
  creatorName: string | null;
  creatorEmail: string | null;
  /** Manual Priority (1..3, 3 = highest); null = unrated. */
  priority: number | null;
  /** Manual funnel stage(s), in funnel order; empty = unassigned. */
  stages: string[];
  /** Manual launch date (`creatives.launch_date`), null when not set. */
  launchDate: string | null;
  angles: string[];
  // ── Offered, hidden by default (2026-11) — columns of the creative row the
  //    query already reads (grouped by creatives.id, the PK) ──
  thumbnailUrl: string | null;
  notes: string | null;
  /** ISO timestamp of when the creative was created. */
  createdAt: string;
  /** One entry per selected platform; key is the platform string. */
  perPlatform: Partial<Record<Platform, PlatformMetricBlock>>;
  /**
   * Cross-platform blended total. Same shape as a platform block but each
   * value is the weighted aggregate across EVERY creative platform
   * (`PLATFORMS_WITH_CREATIVES`), whichever platform columns are shown.
   */
  total: PlatformMetricBlock;
  /**
   * The blocks the Rate is judged on (2026-12): per shown platform and
   * "total", the same range sums as above plus the days with spend — the fair
   * test (`db/queries/fair-test.ts`). Absent = no spend there in the range.
   */
  fairTest: Partial<Record<Platform | "total", RatableBlock>>;
}

export interface SummaryResult {
  rows: SummaryRow[];
  /** The platforms actually used to build the columns (post-validation). */
  platforms: Platform[];
  /** Echo of the effective sort applied (after validation + fallback). */
  effectiveSort: { key: string; dir: SortDir };
}

// The sort keys, their validation and the ORDER itself live in
// lib/summary-sort.ts (D12, 2026-10): the client re-sorts the rows it holds
// with the same function, so a sort click is not a server render.

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

/** A platform block's AOV from its own component sums — `aov`'s formula
 *  (Σ value / NULLIF(Σ conversions, 0)), applied to sums already selected. */
function blockAov(value: unknown, conversions: unknown): number | null {
  const v = numOrNull(value);
  const c = numOrNull(conversions);
  return v === null || c === null || c === 0 ? null : v / c;
}

/** One block's ratio parts, read from its `<scope>_<part>` columns. A NULL
 *  sum (no rows in that scope) reads 0 — it adds nothing to a Total. */
function readParts(r: Record<string, unknown>, scope: string): RatioParts {
  const out = {} as RatioParts;
  for (const k of RATIO_PART_KEYS) out[k] = num(r[`${scope}_${k}`]);
  return out;
}

const toIso = (v: unknown): string =>
  v instanceof Date ? v.toISOString() : String(v);

/**
 * Read a metric off a metric block in the SAME units the user sees and
 * filters in. Percentage metrics are stored as ratios (0.0275) but
 * displayed as percentage points (2.75), so we ×100 before comparing —
 * that way "CTR ≥ 2" means 2%, matching the table.
 */
function comparable(
  block: PlatformMetricBlock,
  metric: MetricColumnKey,
): number | null {
  let raw: number | null;
  switch (metric) {
    case "spend":
      raw = block.spend;
      break;
    case "impressions":
      raw = block.impressions;
      break;
    case "clicks":
      raw = block.clicks;
      break;
    case "conversions":
      raw = block.conversions;
      break;
    case "ctr":
      raw = block.ctr;
      break;
    case "cpm":
      raw = block.cpm;
      break;
    case "cpc":
      raw = block.cpc;
      break;
    case "cpa":
      raw = block.cpa;
      break;
    case "roas":
      raw = block.roas;
      break;
    case "hook_rate":
      raw = block.hookRate;
      break;
    case "hold_rate":
      raw = block.holdRate;
      break;
    case "complete_rate":
      raw = block.completeRate;
      break;
    case "landing_page_views":
      raw = block.landingPageViews;
      break;
    case "voc":
      raw = block.voc;
      break;
    case "cvr":
      raw = block.cvr;
      break;
    default:
      raw = null;
  }
  if (raw === null || raw === undefined) return null;
  return METRIC_META[metric].unit === "pct" ? raw * 100 : raw;
}

/**
 * Does a creative satisfy every metric filter? Each filter targets either
 * the blended total or one platform's block (per the rule's scope). A null
 * value — or a scope referencing a platform that isn't in this result —
 * never passes a numeric comparison.
 */
function passesMetricFilters(
  row: SummaryRow,
  filters: MetricFilterCondition[],
): boolean {
  return filters.every((f) => {
    const block =
      f.scope === "total"
        ? row.total
        : row.perPlatform[f.scope as Platform];
    if (!block) return false;
    const v = comparable(block, f.metric);
    if (v === null) return false;
    switch (f.op) {
      case "gte":
        return v >= f.value;
      case "lte":
        return v <= f.value;
      case "eq":
        // Exact float equality essentially never matches a weighted ratio
        // (CTR = 2.7491…), so compare at the 2-dp display precision: "= 2"
        // matches a value rendered as 2.00.
        return Math.round(v * 100) === Math.round(f.value * 100);
    }
  });
}


/**
 * The Summary view's single query. Returns one row per creative with every
 * selected platform's metric block pivoted into columns plus a blended
 * total across EVERY creative platform, whichever ones are shown.
 *
 * Aggregation rules (all enforced by lib/metrics.ts fragments):
 *   - Per-platform sums use `SUM(col) FILTER (WHERE platform = X)`.
 *   - Per-platform ratios divide that platform's own sums (NOT averages
 *     of per-row ratios).
 *   - The blended `total` block uses the canonical `lib/metrics.ts`
 *     fragments which apply the same weighted formula across all the rows
 *     that survived the JOIN — and the JOIN is scoped to
 *     PLATFORMS_WITH_CREATIVES, not to the selection, so the Total is the
 *     combined figure across every platform (user decision, 2026-12).
 *
 * Filtering:
 *   - `from`/`to` date range and platform filter are applied to
 *     performance_records via the LEFT JOIN's ON clause. This preserves
 *     creatives that have NO matching records in the window (they render
 *     with zero/null metrics rather than disappearing).
 *   - `excluded_from_aggregates = false` (default) likewise lives on the
 *     JOIN so excluded rows fall out of the sums without dropping the
 *     creative entirely.
 *   - Creative-side filters (product, type, status, creator, angles,
 *     search-q) go in the WHERE clause where they should.
 *
 * Angles are loaded in a separate small query and merged in JS to avoid the
 * row-explosion from joining `creative_angles` (which would multiply rows
 * by the number of angles per creative and inflate every SUM).
 */
/**
 * The metric projection every Ads-table row carries (2026-12, shared with
 * "Break down by"): the blended Total over every CREATIVE platform, then one
 * FILTERed block per shown platform, each with its ratio parts. Spread into a
 * select whose join holds the records to sum.
 */
export function metricBlockSelect(
  selectedPlatforms: readonly Platform[],
): Record<string, SQL<unknown>> {
  const select: Record<string, SQL<unknown>> = {
    // Blended totals — canonical lib/metrics fragments over every CREATIVE
    // platform (the JOIN is scoped to PLATFORMS_WITH_CREATIVES, not to the
    // selection), so the Total is the combined figure regardless of which
    // per-platform columns are shown.
    totalSpend: sumSpend,
    totalImpressions: sumImpressions,
    totalClicks: sumClicks,
    totalConversions: sumConversions,
    totalConversionValue: sumConversionValue,
    totalCtr: ctr,
    totalCpm: cpm,
    totalCpc: cpc,
    totalCpa: cpa,
    totalRoas: roas,
    totalHookRate: hookRate,
    totalHoldRate: holdRate,
    totalCompleteRate: completeRate,
    totalLandingPageViews: sumLandingPageViews,
    totalVoc: voc,
    totalCvr: cvr,
    totalAov: aov,
  };
  // Total's ratio parts (2026-12): the same unscoped-by-platform sums the
  // total ratios above divide, so a Total row can recombine them.
  const totalParts = ratioParts();
  for (const k of RATIO_PART_KEYS) select[`total_${k}`] = totalParts[k];
  for (const pf of selectedPlatforms) {
    const m = platformMetrics(pf);
    select[`${pf}_spend`] = m.spend;
    select[`${pf}_impressions`] = m.impressions;
    select[`${pf}_clicks`] = m.clicks;
    select[`${pf}_conversions`] = m.conversions;
    select[`${pf}_conversionValue`] = m.conversionValue;
    select[`${pf}_ctr`] = m.ctr;
    select[`${pf}_cpm`] = m.cpm;
    select[`${pf}_cpc`] = m.cpc;
    select[`${pf}_cpa`] = m.cpa;
    select[`${pf}_roas`] = m.roas;
    select[`${pf}_hookRate`] = m.hookRate;
    select[`${pf}_holdRate`] = m.holdRate;
    select[`${pf}_completeRate`] = m.completeRate;
    select[`${pf}_landingPageViews`] = m.landingPageViews;
    select[`${pf}_voc`] = m.voc;
    select[`${pf}_cvr`] = m.cvr;
    const parts = ratioParts(sql`${performanceRecords.platform} = ${pf}`);
    for (const k of RATIO_PART_KEYS) select[`${pf}_${k}`] = parts[k];
  }
  return select;
}

/** `metricBlockSelect`'s columns read back into the row's blocks. */
export function readMetricBlocks(
  r: Record<string, unknown>,
  selectedPlatforms: readonly Platform[],
): { perPlatform: Partial<Record<Platform, PlatformMetricBlock>>; total: PlatformMetricBlock } {
  const perPlatform: Partial<Record<Platform, PlatformMetricBlock>> = {};
  for (const pf of selectedPlatforms) {
    perPlatform[pf] = {
      spend: num(r[`${pf}_spend`]),
      impressions: num(r[`${pf}_impressions`]),
      clicks: num(r[`${pf}_clicks`]),
      conversions: numOrNull(r[`${pf}_conversions`]),
      conversionValue: numOrNull(r[`${pf}_conversionValue`]),
      ctr: numOrNull(r[`${pf}_ctr`]),
      cpm: numOrNull(r[`${pf}_cpm`]),
      cpc: numOrNull(r[`${pf}_cpc`]),
      cpa: numOrNull(r[`${pf}_cpa`]),
      roas: numOrNull(r[`${pf}_roas`]),
      hookRate: numOrNull(r[`${pf}_hookRate`]),
      holdRate: numOrNull(r[`${pf}_holdRate`]),
      completeRate: numOrNull(r[`${pf}_completeRate`]),
      landingPageViews: num(r[`${pf}_landingPageViews`]),
      voc: numOrNull(r[`${pf}_voc`]),
      cvr: numOrNull(r[`${pf}_cvr`]),
      aov: blockAov(r[`${pf}_conversionValue`], r[`${pf}_conversions`]),
      parts: readParts(r, pf),
    };
  }
  return {
    perPlatform,
    total: {
      spend: num(r.totalSpend),
      impressions: num(r.totalImpressions),
      clicks: num(r.totalClicks),
      conversions: numOrNull(r.totalConversions),
      conversionValue: numOrNull(r.totalConversionValue),
      ctr: numOrNull(r.totalCtr),
      cpm: numOrNull(r.totalCpm),
      cpc: numOrNull(r.totalCpc),
      cpa: numOrNull(r.totalCpa),
      roas: numOrNull(r.totalRoas),
      hookRate: numOrNull(r.totalHookRate),
      holdRate: numOrNull(r.totalHoldRate),
      completeRate: numOrNull(r.totalCompleteRate),
      landingPageViews: num(r.totalLandingPageViews),
      voc: numOrNull(r.totalVoc),
      cvr: numOrNull(r.totalCvr),
      aov: numOrNull(r.totalAov),
      parts: readParts(r, "total"),
    },
  };
}

export async function listCreativeSummary(
  filters: SummaryFilterInput,
): Promise<SummaryResult> {
  // CREATIVE-LEVEL SCOPE (google, phase 2): the Ads table is one row per
  // CREATIVE with a column group per platform, and google has no creative
  // concept — so its group can never be requested, even from a forged URL.
  // Derived from PLATFORMS_WITH_CREATIVES, never a "google" literal.
  const creativePlatforms = new Set<string>(PLATFORMS_WITH_CREATIVES);
  const selectedPlatforms: Platform[] =
    filters.platforms && filters.platforms.length > 0
      ? filters.platforms.filter((p) => creativePlatforms.has(p)).slice(0, 5)
      : [];

  const resolved = resolveSummarySort(filters.sort, filters.dir, selectedPlatforms);

  // -------- JOIN clauses on performance_records --------
  // NB: NOT filtered by the user's platform SELECTION. The blended Total is
  // every creative platform's combined figure regardless of which per-platform
  // columns are shown, and each per-platform block isolates its own platform via
  // a FILTER aggregate (scopedMetrics). So a creative that ran on a hidden
  // platform still contributes to its Total. Platform selection only controls
  // which per-platform *columns* are emitted (the SELECT loop below).
  // It IS scoped to PLATFORMS_WITH_CREATIVES: Ads has no Google column group,
  // so Google's records stay out of the Total too, and a google-only creative is
  // an all-dash row (user decision, 2026-12-06; the Total counted google before).
  const joinConds: SQL[] = [
    eq(performanceRecords.creativeId, creatives.id),
    inArray(performanceRecords.platform, [...PLATFORMS_WITH_CREATIVES]),
  ];
  if (filters.from && filters.to) {
    joinConds.push(between(performanceRecords.date, filters.from, filters.to));
  }
  if (!filters.includeExcluded) {
    joinConds.push(eq(performanceRecords.excludedFromAggregates, false));
  }

  // -------- WHERE clauses on creatives --------
  const acct = await getActiveAccountId();
  const whereConds: SQL[] = [eq(creatives.accountId, acct)];
  if (filters.q) {
    whereConds.push(ilike(creatives.name, `%${filters.q}%`));
  }
  if (filters.productIds && filters.productIds.length > 0) {
    whereConds.push(inArray(creatives.productId, filters.productIds));
  }
  if (filters.types && filters.types.length > 0) {
    whereConds.push(inArray(creatives.type, filters.types));
  }
  if (filters.creatorIds && filters.creatorIds.length > 0) {
    whereConds.push(inArray(creatives.createdByUserId, filters.creatorIds));
  }
  if (filters.stages && filters.stages.length > 0) {
    const { stages, unassigned } = splitStageFilter(filters.stages);
    const wanted: SQL[] = [];
    // OVERLAP — any selected stage on the creative matches.
    if (stages.length > 0) {
      wanted.push(sql`${creatives.stages} && ${sql.param(stages)}::text[]`);
    }
    if (unassigned) wanted.push(sql`cardinality(${creatives.stages}) = 0`);
    if (wanted.length > 0) {
      whereConds.push(wanted.length === 1 ? wanted[0]! : or(...wanted)!);
    }
  }
  if (filters.priorities && filters.priorities.length > 0) {
    const { numbers, unrated } = splitPriorityFilter(filters.priorities);
    const wanted: SQL[] = [];
    if (numbers.length > 0) wanted.push(inArray(creatives.priority, numbers));
    // "Unrated" is a selectable value — `IN (…)` never matches a NULL.
    if (unrated) wanted.push(sql`${creatives.priority} IS NULL`);
    if (wanted.length > 0) {
      whereConds.push(wanted.length === 1 ? wanted[0]! : or(...wanted)!);
    }
  }
  if (filters.angles && filters.angles.length > 0) {
    // Restrict to creatives that have at least one of the named angles.
    // EXISTS keeps it as a row-level predicate so we don't fan-out on the
    // join (which would inflate aggregates).
    //
    // `IN ${array}`, not `= ANY(${array})`: drizzle expands an array in a raw
    // sql template into individual params, so ANY() received `ANY(($1,$2))` —
    // a row expression, not an array — and Postgres rejected the whole query
    // ("malformed array literal" / "op ANY/ALL requires array on right side").
    // The filter therefore never worked; it errored. (Pre-existing bug, found
    // while renaming tag → angle — the Library's filter already used IN.)
    whereConds.push(
      sql`EXISTS (
        SELECT 1 FROM ${creativeAngles} ca
        WHERE ca.creative_id = ${creatives.id}
          AND ca.angle IN ${filters.angles}
      )`,
    );
  }

  // -------- Build the SELECT projection dynamically --------
  // Identity + total (blended) columns are constant. Per-platform columns
  // are emitted only for the selected platforms.
  const select: Record<string, PgColumn | SQL<unknown>> = {
    creativeId: creatives.id,
    name: creatives.name,
    priority: creatives.priority,
    stages: creatives.stages,
    productId: products.id,
    productName: products.name,
    type: creatives.type,
    launchDate: creatives.launchDate,
    thumbnailUrl: creatives.thumbnailUrl,
    notes: creatives.notes,
    createdAt: creatives.createdAt,
    creatorName: users.name,
    creatorEmail: users.email,
    ...metricBlockSelect(selectedPlatforms),
  };

  const rawRows = await db
    .select(select)
    .from(creatives)
    .innerJoin(products, eq(products.id, creatives.productId))
    .leftJoin(users, eq(users.id, creatives.createdByUserId))
    .leftJoin(performanceRecords, and(...joinConds))
    .where(whereConds.length > 0 ? and(...whereConds) : undefined)
    .groupBy(
      creatives.id,
      creatives.name,
      products.id,
      products.name,
      creatives.type,
      creatives.priority,
      creatives.stages,
      users.name,
      users.email,
    )
    // No ORDER BY: the order is `sortSummaryRows` below (lib/summary-sort.ts),
    // the same function the table re-sorts with on a sort click (D12).
    ;

  if (rawRows.length === 0) {
    return { rows: [], platforms: selectedPlatforms, effectiveSort: resolved };
  }

  // Angles — second query, merged in JS.
  const ids = rawRows.map((r) => (r as unknown as { creativeId: string }).creativeId);
  const angleRows = await db
    .select({
      creativeId: creativeAngles.creativeId,
      angle: creativeAngles.angle,
    })
    .from(creativeAngles)
    .where(inArray(creativeAngles.creativeId, ids))
    .orderBy(asc(creativeAngles.angle));
  const anglesByCreative = new Map<string, string[]>();
  for (const t of angleRows) {
    const list = anglesByCreative.get(t.creativeId) ?? [];
    list.push(t.angle);
    anglesByCreative.set(t.creativeId, list);
  }

  // Dynamic status (general + per-platform), keyed by creativeId. Account-scoped
  // internally, from the request's shared status inputs. The map covers the
  // whole brand and every read is a keyed lookup, so it needs no id list.
  // A creative absent from the map = "new" (see statusFor).
  const [sMap, fairTests] = await Promise.all([
    creativeStatusMap(),
    getFairTests(filters.from, filters.to, Boolean(filters.includeExcluded)),
  ]);

  // Reshape — pull each row's per-platform fields into a nested block.
  const rows: SummaryRow[] = rawRows.map((row) => {
    const r = row as unknown as Record<string, unknown>;
    const { perPlatform, total } = readMetricBlocks(r, selectedPlatforms);
    const dyn = statusFor(sMap, r.creativeId as string);
    const fairTest: SummaryRow["fairTest"] = {};
    for (const scope of [...selectedPlatforms, "total" as const]) {
      const b = fairTestFor(fairTests, r.creativeId as string, scope);
      if (b) fairTest[scope] = b;
    }
    return {
      creativeId: r.creativeId as string,
      name: r.name as string,
      productId: r.productId as string,
      productName: r.productName as string,
      type: r.type as CreativeType,
      generalStatus: dyn.general,
      perPlatformStatus: dyn.perPlatform,
      creatorName: (r.creatorName as string | null) ?? null,
      priority: (r.priority as number | null) ?? null,
      stages: sortStages((r.stages as string[] | null) ?? []),
      creatorEmail: (r.creatorEmail as string | null) ?? null,
      launchDate: (r.launchDate as string | null) ?? null,
      thumbnailUrl: (r.thumbnailUrl as string | null) ?? null,
      notes: (r.notes as string | null) ?? null,
      createdAt: toIso(r.createdAt),
      angles: anglesByCreative.get(r.creativeId as string) ?? [],
      perPlatform,
      fairTest,
      total,
    };
  });

  // A filter (metric / rate / status) can carry a platform scope that's no
  // longer in the current platform selection — e.g. a saved view or edited URL
  // pinned `snapchat:roas` while the view now shows only IG/TikTok. That platform
  // has no metric block, so the filter would silently drop EVERY row and the
  // table looks broken. Ignore any filter whose scope isn't "total" or a
  // currently-selected platform rather than zeroing the result set.
  const scopeOk = (scope: string) =>
    scope === "total" || selectedPlatforms.includes(scope as Platform);

  // Numeric metric filters — applied in-memory against each creative's
  // blended total. There's no LIMIT on this query, so post-aggregation
  // filtering is exactly equivalent to a HAVING clause but far simpler to
  // express against the dynamic per-selection total expressions. Sort order
  // from SQL is preserved because we only drop rows.
  const activeMetricFilters = (filters.metricFilters ?? []).filter((f) =>
    scopeOk(f.scope),
  );
  let filteredRows =
    activeMetricFilters.length > 0
      ? rows.filter((r) => passesMetricFilters(r, activeMetricFilters))
      : rows;

  // Rating-based filter + sort (both derived from spend/ROAS in JS). Each
  // scope resolves to its own rules — a platform's override, else the default.
  const config = filters.ratingConfig ?? DEFAULT_RATING_CONFIG;
  const rate = filters.rateFilter;
  if (rate && rate.ratings.length > 0 && scopeOk(rate.scope)) {
    const want = new Set(rate.ratings);
    filteredRows = filteredRows.filter((r) =>
      want.has(
        rateBlock(r.fairTest[rate.scope as Platform | "total"], rulesForScope(config, rate.scope)),
      ),
    );
  }

  // Dynamic-status filter — same row-dropping shape as the rate filter. Scope
  // "total" tests the general roll-up; a platform scope tests that platform's
  // per-platform status. Per-platform "new" is NEVER a stored status — it's the
  // ABSENCE of presence on that platform — so an undefined platform status maps
  // to "new", matching what the cell shows and how the column sorts. (Without
  // this, filtering "new" on a platform could never match anything.)
  const status = filters.statusFilter;
  if (status && status.statuses.length > 0 && scopeOk(status.scope)) {
    const want = new Set<DynamicCreativeStatus>(status.statuses);
    filteredRows = filteredRows.filter((r) => {
      const s: DynamicCreativeStatus =
        status.scope === "total"
          ? r.generalStatus
          : (r.perPlatformStatus[status.scope as Platform] ?? "new");
      return want.has(s);
    });
  }

  // THE order — one pure function, shared with the client (D12, 2026-10).
  filteredRows = sortSummaryRows(filteredRows, resolved, config);

  return {
    rows: filteredRows,
    platforms: selectedPlatforms,
    effectiveSort: resolved,
  };
}

// =====================================================================
// "Break down by" (2026-12, Ads list 3.19/3.20) — ONE creative's row split
// by day, week, month or ad set, from the same records and the same blocks.
// =====================================================================

export interface CreativeBreakdownRow {
  /** A period's first day (ISO), or the ad set's id. */
  key: string;
  /** The ad set's name (a period's label is made from its key). */
  name: string | null;
  perPlatform: Partial<Record<Platform, PlatformMetricBlock>>;
  total: PlatformMetricBlock;
}

/**
 * The opened creative's numbers per period (oldest first) or per ad set (by
 * spend, then name). Same scope as its row: every CREATIVE platform in the Total, a
 * block per shown platform, the range, the Excluded switch — so the split
 * adds up to the row. A period or ad set with no record is left out.
 */
export async function creativeRowBreakdown(input: {
  creativeId: string;
  by: "day" | "week" | "month" | "adset";
  from?: string;
  to?: string;
  includeExcluded?: boolean;
  platforms: readonly Platform[];
}): Promise<CreativeBreakdownRow[]> {
  const acct = await getActiveAccountId();
  const conds: SQL[] = [
    eq(performanceRecords.accountId, acct),
    eq(performanceRecords.creativeId, input.creativeId),
    inArray(performanceRecords.platform, [...PLATFORMS_WITH_CREATIVES]),
  ];
  if (input.from && input.to) {
    conds.push(between(performanceRecords.date, input.from, input.to));
  }
  if (!input.includeExcluded) conds.push(eq(performanceRecords.excludedFromAggregates, false));
  const blocks = metricBlockSelect(input.platforms);

  if (input.by === "adset") {
    const rows = await db
      .select({ key: campaigns.id, name: campaigns.name, ...blocks })
      .from(performanceRecords)
      .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
      .where(and(...conds))
      .groupBy(campaigns.id, campaigns.name);
    return rows
      .map((row) => {
        const r = row as unknown as Record<string, unknown>;
        return { key: String(r.key), name: String(r.name), ...readMetricBlocks(r, input.platforms) };
      })
      .sort((a, b) => b.total.spend - a.total.spend || (a.name ?? "").localeCompare(b.name ?? ""));
  }

  const key = periodStart(input.by);
  const rows = await db
    .select({ key, ...blocks })
    .from(performanceRecords)
    .where(and(...conds))
    .groupBy(key)
    .orderBy(asc(key));
  return rows.map((row) => {
    const r = row as unknown as Record<string, unknown>;
    return { key: String(r.key), name: null, ...readMetricBlocks(r, input.platforms) };
  });
}
