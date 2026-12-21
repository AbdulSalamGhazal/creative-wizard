/**
 * Creative rating shown on /summary.
 *
 * A rating is derived live from a creative's ROAS over the dates shown,
 * gated by its FAIR TEST: at least the minimum spend AND spend on at least
 * MIN_SPEND_DAYS separate days in those dates, so a barely-tested creative
 * reads N/A rather than being judged on noise. The same global cutoffs apply
 * to each platform's own values and to the blended total.
 *
 *   no data / block missing          → "na"
 *   spend < minSpend                 → "na"   (no fair test yet)
 *   spendDays < MIN_SPEND_DAYS       → "na"   (no fair test yet)
 *   ROAS unknown (null)              → "na"
 *   ROAS >= goodRoas                 → "good"
 *   ROAS >= decentRoas               → "decent"
 *   otherwise (has spend, low ROAS)  → "bad"
 *
 * The rules live in the rating_rules singleton (admin-editable at
 * /admin/catalog?tab=rating). DEFAULT_RATING_RULES is the fallback when the
 * row hasn't been seeded yet.
 */

export type Rating = "good" | "decent" | "bad" | "na";

/** All ratings, best → worst. The order doubles as the sort rank. */
export const RATING_VALUES = ["good", "decent", "bad", "na"] as const;

/** Sort rank: higher = better. Used to order the Rate column. */
export const RATING_RANK: Record<Rating, number> = {
  good: 4,
  decent: 3,
  bad: 2,
  na: 1,
};

export interface RatingRules {
  /** Minimum spend (USD) for a block to be rated at all. */
  minSpend: number;
  /** ROAS at or above this → Good. */
  goodRoas: number;
  /** ROAS at or above this (and below good) → Decent. */
  decentRoas: number;
}

export const DEFAULT_RATING_RULES: RatingRules = {
  minSpend: 300,
  goodRoas: 4,
  decentRoas: 2,
};

/**
 * The full rating config: a default (blended total + any platform without an
 * override) plus optional per-platform overrides keyed by platform name.
 */
export interface RatingConfig {
  default: RatingRules;
  byPlatform: Record<string, RatingRules>;
}

export const DEFAULT_RATING_CONFIG: RatingConfig = {
  default: DEFAULT_RATING_RULES,
  byPlatform: {},
};

/**
 * Resolve the rules that apply to a rating scope. The blended total ("total")
 * always uses the default; a platform uses its override when present, else the
 * default.
 */
export function rulesForScope(config: RatingConfig, scope: string): RatingRules {
  if (scope === "total") return config.default;
  return config.byPlatform[scope] ?? config.default;
}

/**
 * THE FAIR TEST (2026-12, user rule): a creative is rated only once, in the
 * dates shown and in the scope being rated (a platform, the combined total,
 * an ad set, a campaign), it spent at least `minSpend` AND spent on at least
 * `MIN_SPEND_DAYS` separate days. Its Rate is then its ROAS over those dates.
 * The block comes from `db/queries/fair-test.ts`.
 */
export const MIN_SPEND_DAYS = 5;

/** The minimal shape needed to rate a block. */
export interface RatableBlock {
  spend: number;
  roas: number | null;
  /** Distinct days with spend > 0 in the dates shown. */
  spendDays: number;
}

/** The block has its fair test: enough spend, on enough days. */
export function hasFairTest(block: RatableBlock, rules: RatingRules): boolean {
  return block.spend >= rules.minSpend && block.spendDays >= MIN_SPEND_DAYS;
}

export function rateBlock(
  block: RatableBlock | undefined | null,
  rules: RatingRules,
): Rating {
  if (!block) return "na";
  if (!hasFairTest(block, rules)) return "na";
  if (block.roas === null || block.roas === undefined) return "na";
  if (block.roas >= rules.goodRoas) return "good";
  if (block.roas >= rules.decentRoas) return "decent";
  return "bad";
}

/** Display label + Tailwind classes per rating. SOLID-filled (vs the outlined
 *  status chips) so Rate is instantly distinguishable: green = Good ▸ amber =
 *  Decent ▸ red = Bad ▸ gray = N/A, white label on the fill. */
export const RATING_META: Record<
  Rating,
  { label: string; badgeClass: string }
> = {
  // Dark label on the light fills (green/amber), white on the dark ones
  // (red/gray) — keeps every chip a high-contrast solid block.
  good: { label: "Good", badgeClass: "bg-pos text-on-fill-strong border-transparent font-semibold" },
  decent: { label: "Decent", badgeClass: "bg-warn text-on-fill-strong border-transparent font-semibold" },
  bad: { label: "Bad", badgeClass: "bg-neg text-on-fill border-transparent font-semibold" },
  na: { label: "N/A", badgeClass: "bg-ink-3 text-on-fill-muted border-transparent font-semibold" },
};
