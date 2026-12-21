import { cache } from "react";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { getActiveAccountId } from "@/lib/tenant";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { FAIR_TEST_DAYS, type RatableBlock } from "@/lib/rating";

/**
 * THE FAIR TEST (2026-12, user rule) — the block every Rate is judged on.
 *
 * A creative is judged on its FIRST `FAIR_TEST_DAYS` days of spend, counted
 * from the first day it spent IN THE SCOPE being rated:
 *  - a platform           → its first days on that platform;
 *  - the combined total   → its first days on any creative platform
 *                           (`PLATFORMS_WITH_CREATIVES`, the Ads Total's scope);
 *  - an ad set            → its first days in that ad set;
 *  - a campaign           → its first days in any of the campaign's ad sets.
 *
 * So the verdict is the same whatever dates a page shows — the page's range
 * never enters it. ROAS is Σrevenue ÷ Σspend over those days (component sums,
 * never an average of daily ratios). Excluded records follow the page's
 * Excluded switch, like every aggregate.
 *
 * ONE scan of the brand's records with four window MINs (one per scope),
 * cached per request: Ads, the Dashboard and Canvas each ask once.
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

interface Parts {
  spend: number;
  value: number | null;
}

const add = (into: Map<string, Parts>, key: string, spend: unknown, value: unknown) => {
  const s = Number(spend ?? 0);
  const v = value === null || value === undefined ? null : Number(value);
  if (s === 0 && v === null) return;
  const cur = into.get(key) ?? { spend: 0, value: null };
  cur.spend += s;
  if (v !== null) cur.value = (cur.value ?? 0) + v;
  into.set(key, cur);
};

const toBlocks = (parts: Map<string, Parts>): Map<string, RatableBlock> => {
  const out = new Map<string, RatableBlock>();
  for (const [k, p] of parts) {
    out.set(k, {
      spend: p.spend,
      roas: p.value === null || p.spend <= 0 ? null : p.value / p.spend,
    });
  }
  return out;
};

async function loadFairTests(includeExcluded: boolean): Promise<FairTestIndex> {
  const acct = await getActiveAccountId();
  const creativePlatforms = sql.join(
    PLATFORMS_WITH_CREATIVES.map((pf) => sql`${pf}`),
    sql`, `,
  );
  const excluded = includeExcluded
    ? sql``
    : sql` AND pr.excluded_from_aggregates = false`;
  const inWindow = (first: string) =>
    sql.raw(`date >= ${first} AND date < ${first} + ${FAIR_TEST_DAYS}`);

  const rows = (await db.execute(sql`
    WITH r AS (
      SELECT pr.creative_id, pr.platform, pr.campaign_id, c.parent_id,
             pr.date, pr.spend, pr.conversion_value AS value,
             MIN(pr.date) FILTER (WHERE pr.spend > 0)
               OVER (PARTITION BY pr.creative_id, pr.platform) AS f_platform,
             MIN(pr.date) FILTER (WHERE pr.spend > 0 AND pr.platform IN (${creativePlatforms}))
               OVER (PARTITION BY pr.creative_id) AS f_total,
             MIN(pr.date) FILTER (WHERE pr.spend > 0)
               OVER (PARTITION BY pr.creative_id, pr.campaign_id) AS f_adset,
             MIN(pr.date) FILTER (WHERE pr.spend > 0)
               OVER (PARTITION BY pr.creative_id, c.parent_id) AS f_campaign
        FROM performance_records pr
        JOIN campaigns c ON c.id = pr.campaign_id
       WHERE pr.account_id = ${acct}${excluded}
    )
    SELECT creative_id::text AS creative_id, platform,
           campaign_id::text AS campaign_id, parent_id::text AS parent_id,
           SUM(spend) FILTER (WHERE ${inWindow("f_platform")}) AS p_spend,
           SUM(value) FILTER (WHERE ${inWindow("f_platform")}) AS p_value,
           SUM(spend) FILTER (WHERE platform IN (${creativePlatforms}) AND ${inWindow("f_total")}) AS t_spend,
           SUM(value) FILTER (WHERE platform IN (${creativePlatforms}) AND ${inWindow("f_total")}) AS t_value,
           SUM(spend) FILTER (WHERE ${inWindow("f_adset")}) AS a_spend,
           SUM(value) FILTER (WHERE ${inWindow("f_adset")}) AS a_value,
           SUM(spend) FILTER (WHERE ${inWindow("f_campaign")}) AS c_spend,
           SUM(value) FILTER (WHERE ${inWindow("f_campaign")}) AS c_value
      FROM r
     GROUP BY creative_id, platform, campaign_id, parent_id
  `)) as unknown as Array<Record<string, unknown>>;

  const byPlatform = new Map<string, Parts>();
  const total = new Map<string, Parts>();
  const byAdSet = new Map<string, Parts>();
  const byCampaign = new Map<string, Parts>();
  for (const r of rows) {
    const c = String(r.creative_id);
    add(byPlatform, `${c}|${String(r.platform)}`, r.p_spend, r.p_value);
    add(total, c, r.t_spend, r.t_value);
    add(byAdSet, `${c}|${String(r.campaign_id)}`, r.a_spend, r.a_value);
    add(byCampaign, `${c}|${String(r.parent_id)}`, r.c_spend, r.c_value);
  }
  return {
    byPlatform: toBlocks(byPlatform),
    total: toBlocks(total),
    byAdSet: toBlocks(byAdSet),
    byCampaign: toBlocks(byCampaign),
  };
}

/** The brand's fair-test blocks, once per request per Excluded setting. */
export const getFairTests = cache(
  (includeExcluded: boolean = false): Promise<FairTestIndex> => loadFairTests(includeExcluded),
);

/** A creative's fair-test block for a Rate scope: a platform, or "total". */
export function fairTestFor(
  index: FairTestIndex,
  creativeId: string,
  scope: string,
): RatableBlock | undefined {
  return scope === "total"
    ? index.total.get(creativeId)
    : index.byPlatform.get(`${creativeId}|${scope}`);
}
