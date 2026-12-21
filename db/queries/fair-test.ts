import { cache } from "react";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { getActiveAccountId } from "@/lib/tenant";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import type { RatableBlock } from "@/lib/rating";

/**
 * THE FAIR TEST (2026-12, user rule) — the block every Rate is judged on.
 *
 * A creative is rated over THE DATES THE PAGE SHOWS, and only once, in those
 * dates and in the scope being rated, it spent at least the rule's minimum AND
 * spent on at least `MIN_SPEND_DAYS` separate days (`rateBlock`). This module
 * supplies the three numbers per scope:
 *  - a platform           → the creative's records on that platform;
 *  - the combined total   → its records on every creative platform
 *                           (`PLATFORMS_WITH_CREATIVES`, the Ads Total's scope);
 *  - an ad set            → its records in that ad set;
 *  - a campaign           → its records in any of the campaign's ad sets.
 *
 * Spend and ROAS are component sums (Σrevenue ÷ Σspend, never an average of
 * daily ratios); `spendDays` counts distinct days with spend > 0 — a day the
 * creative spent in two ad sets is ONE day for the platform and the total.
 * Excluded records follow the page's Excluded switch, like every aggregate.
 *
 * ONE grouped scan per (range, Excluded), cached per request: Ads, the
 * Dashboard, the ad set page and Canvas each ask once.
 */

export interface FairTestIndex {
  /** `${creativeId}|${platform}` */
  byPlatform: Map<string, RatableBlock>;
  /** creativeId */
  total: Map<string, RatableBlock>;
  /** `${creativeId}|${adSetId}` (a `campaigns` row) */
  byAdSet: Map<string, RatableBlock>;
  /** `${creativeId}|${campaignId}` (a `parent_campaigns` row) */
  byCampaign: Map<string, RatableBlock>;
}

const toBlock = (spend: unknown, value: unknown, days: unknown): RatableBlock | null => {
  const s = Number(spend ?? 0);
  const v = value === null || value === undefined ? null : Number(value);
  const d = Number(days ?? 0);
  if (s === 0 && v === null && d === 0) return null;
  return { spend: s, roas: v === null || s <= 0 ? null : v / s, spendDays: d };
};

async function loadFairTests(
  from: string | undefined,
  to: string | undefined,
  includeExcluded: boolean,
): Promise<FairTestIndex> {
  const acct = await getActiveAccountId();
  const creativePlatforms = sql.join(
    PLATFORMS_WITH_CREATIVES.map((pf) => sql`${pf}`),
    sql`, `,
  );
  const excluded = includeExcluded ? sql`` : sql` AND pr.excluded_from_aggregates = false`;
  const range = from && to ? sql` AND pr.date BETWEEN ${from} AND ${to}` : sql``;
  const isCreative = sql`pr.platform IN (${creativePlatforms})`;

  // GROUPING SETS: one pass yields the four scopes. `g` tells them apart —
  // GROUPING(platform, campaign_id, parent_id) is a bitmask of the columns
  // rolled up (4 = platform, 2 = ad set, 1 = campaign).
  const rows = (await db.execute(sql`
    SELECT pr.creative_id::text AS creative_id,
           pr.platform,
           pr.campaign_id::text AS campaign_id,
           c.parent_id::text AS parent_id,
           GROUPING(pr.platform, pr.campaign_id, c.parent_id) AS g,
           SUM(pr.spend) AS spend,
           SUM(pr.conversion_value) AS value,
           COUNT(DISTINCT pr.date) FILTER (WHERE pr.spend > 0) AS days,
           SUM(pr.spend) FILTER (WHERE ${isCreative}) AS t_spend,
           SUM(pr.conversion_value) FILTER (WHERE ${isCreative}) AS t_value,
           COUNT(DISTINCT pr.date) FILTER (WHERE pr.spend > 0 AND ${isCreative}) AS t_days
      FROM performance_records pr
      JOIN campaigns c ON c.id = pr.campaign_id
     WHERE pr.account_id = ${acct}${excluded}${range}
     GROUP BY GROUPING SETS (
       (pr.creative_id),
       (pr.creative_id, pr.platform),
       (pr.creative_id, pr.campaign_id),
       (pr.creative_id, c.parent_id)
     )
  `)) as unknown as Array<Record<string, unknown>>;

  const index: FairTestIndex = {
    byPlatform: new Map(),
    total: new Map(),
    byAdSet: new Map(),
    byCampaign: new Map(),
  };
  for (const r of rows) {
    const c = String(r.creative_id);
    const g = Number(r.g);
    if (g === 7) {
      const b = toBlock(r.t_spend, r.t_value, r.t_days);
      if (b) index.total.set(c, b);
      continue;
    }
    const b = toBlock(r.spend, r.value, r.days);
    if (!b) continue;
    if (g === 3) index.byPlatform.set(`${c}|${String(r.platform)}`, b);
    else if (g === 5) index.byAdSet.set(`${c}|${String(r.campaign_id)}`, b);
    else if (g === 6) index.byCampaign.set(`${c}|${String(r.parent_id)}`, b);
  }
  return index;
}

/** The brand's Rate blocks for a range, once per request per (range, Excluded).
 *  No range = every record (lifetime). */
export const getFairTests = cache(
  (
    from: string | undefined,
    to: string | undefined,
    includeExcluded: boolean = false,
  ): Promise<FairTestIndex> => loadFairTests(from, to, includeExcluded),
);

/** A creative's Rate block for a scope: a platform, or "total". */
export function fairTestFor(
  index: FairTestIndex,
  creativeId: string,
  scope: string,
): RatableBlock | undefined {
  return scope === "total"
    ? index.total.get(creativeId)
    : index.byPlatform.get(`${creativeId}|${scope}`);
}
