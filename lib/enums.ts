import { ALL_PLATFORMS } from "@/lib/palette";
import { AD_NETWORKS, CAMPAIGN_OBJECTIVES } from "@/lib/campaign";
import { BUDGET_LEVELS, BUDGET_TYPES } from "@/lib/campaign-budget";

/**
 * The vocabularies the database stores, in a module the BROWSER can import
 * (W2-6, 2026-10). They used to live only in `db/schema.ts`, and `db/schema`
 * runs `pgTable(…)` at module scope — it can't be tree-shaken — so every
 * client component or validator that read `platformEnum` shipped all 42
 * tables, every table and column name and drizzle's SQL builder to the
 * browser (13 KB gz on 11 routes, and a public map of the schema).
 *
 * `db/schema.ts` re-exports these, so the DB and the UI still share ONE list
 * each — DERIVE, don't re-list. Client-reachable code imports them from HERE;
 * `app/client-bundle.test.ts` fails if a client module reaches `@/db/schema`.
 */

/** Platforms — `ALL_PLATFORMS` (lib/palette) is the root. */
export const platformEnum = ALL_PLATFORMS;

/** Creative types. Display order and labels: `TYPE_ORDER` / `TYPE_LABEL`
 *  (lib/palette), keyed by `CreativeType` so a new type fails to compile there. */
export const creativeTypeEnum = ["video", "slides", "image"] as const;
export type CreativeType = (typeof creativeTypeEnum)[number];

/** The coarse role tier on `users.role` (granular permissions sit on top). */
export const roleEnum = ["admin", "editor", "viewer"] as const;
export type RoleTier = (typeof roleEnum)[number];

/** What an exclusion rule targets. */
export const exclusionRuleKindEnum = [
  "campaign_objective",
  // A whole CAMPAIGN (a `parent_campaigns` row, 2026-11): every ad set under
  // it, the ones added later included. `campaign` is ONE ad set — the stored
  // word, never renamed (lib/campaign.ts "TWO LEVELS").
  "parent_campaign",
  "campaign",
  "creative",
] as const;
export type ExclusionRuleKind = (typeof exclusionRuleKindEnum)[number];

/** A Store order field's value type. */
export const storeFieldTypeEnum = ["text", "number", "date"] as const;
export type StoreFieldType = (typeof storeFieldTypeEnum)[number];

/** Campaign objectives — `CAMPAIGN_OBJECTIVES` (lib/campaign) is the root. */
export const campaignObjectiveEnum = CAMPAIGN_OBJECTIVES;

/** Ad networks (a Campaign's level) — `AD_NETWORKS` (lib/campaign) is the root. */
export const adNetworkEnum = AD_NETWORKS;

/** Where a Campaign's budget lives, and its kind — lib/campaign-budget is the root. */
export const budgetLevelEnum = BUDGET_LEVELS;
export const budgetTypeEnum = BUDGET_TYPES;

/**
 * What an audit event can be LINKED to (`audit_event_entities.entity_type`,
 * 2026-11): the things that carry a per-entity Activity history. A creative,
 * ad set, campaign or landing page is named by its uuid, a budget month by
 * `YYYY-MM`.
 * `campaign` is the UI's AD SET; `parent_campaign` is the UI's CAMPAIGN
 * (lib/campaign.ts, "TWO LEVELS").
 */
export const auditTouchEntityEnum = [
  "creative",
  "campaign",
  "parent_campaign",
  "budget_month",
  "ps_version",
  "landing_page",
  "report",
] as const;
export type AuditTouchEntity = (typeof auditTouchEntityEnum)[number];

/**
 * A brand's identity colour (`accounts.color`, 2026-11): a fixed set of
 * swatches, each a chart-series token so it re-tunes per theme. Chosen clear
 * of the pacing verdict hues (ahead blue, behind amber) and of red. NULL in
 * the column = not chosen yet → `brandColorKey()` derives one from the id.
 * Labels and tokens: `BRAND_COLORS` in lib/brand-style.ts.
 */
export const brandColorEnum = [
  "pink",
  "violet",
  "green",
  "teal",
  "cyan",
  "indigo",
  "fuchsia",
  "orange",
  "lime",
  "purple",
] as const;
export type BrandColorKey = (typeof brandColorEnum)[number];

/**
 * How Pricing · Results shares ad spend over the products sold
 * (`accounts.ad_share_mode`, 2026-12-25): by each one's net revenue (the
 * default), or as Advertising has it — the creative's product, through
 * Store → Products → Ad costs. The brand's total never moves with it.
 */
export const adShareModeEnum = ["revenue", "ads"] as const;
export type AdShareMode = (typeof adShareModeEnum)[number];
