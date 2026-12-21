/**
 * Creative rating shown on /summary.
 *
 * A rating is derived live from the ROAS of a creative's FAIR TEST — its
 * first FAIR_TEST_DAYS days of spend — gated by a minimum spend in those days
 * so a barely-tested creative reads N/A rather than being judged on noise.
 * The same global cutoffs apply to each platform's own values and to the
 * blended total.
 *
 *   no data / block missing          → "na"
 *   spend < minSpend                 → "na"   (no fair test yet)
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
 * THE FAIR TEST (2026-12, user rule): a creative is judged on its FIRST
 * `FAIR_TEST_DAYS` days of spend — from the first day it spent, in that scope
 * (a platform, the combined total, an ad set, a campaign) — and only once it
 * spent at least `minSpend` there. The verdict is therefore the same whatever
 * dates a page shows; the block a Rate is computed from comes from
 * `db/queries/fair-test.ts`, never from the page's range sums.
 */
export const FAIR_TEST_DAYS = 5;

/** The minimal shape needed to rate a block. */
export interface RatableBlock {
  spend: number;
  roas: number | null;
}

export function rateBlock(
  block: RatableBlock | undefined | null,
  rules: RatingRules,
): Rating {
  if (!block) return "na";
  if (block.spend < rules.minSpend) return "na";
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
