import type { creativeTypeEnum, platformEnum } from "@/lib/enums";
import type { CompareMetric } from "@/db/queries/performance";

/**
 * Compare's vocabulary — the metrics, the side's shape and its two readers.
 * Zod-free, because the picker and the chart import it in the browser; the
 * URL schema that produces a `CompareSide` is in `validators/compare.ts`.
 */

type Platform = (typeof platformEnum)[number];
type CreativeType = (typeof creativeTypeEnum)[number];

/** Metrics offered in the Compare view. Order drives the picker menus. */
export const COMPARE_METRICS = [
  "spend",
  "impressions",
  "clicks",
  "conversions",
  "ctr",
  "cvr",
  "cpm",
  "cpc",
  "cpa",
  "roas",
  "hookRate",
] as const;

export const COMPARE_METRIC_LABEL: Record<CompareMetric, string> = {
  spend: "Spend",
  impressions: "Impressions",
  clicks: "Clicks",
  conversions: "Conversions",
  ctr: "Click-through rate",
  cvr: "Conversion rate (CvR)",
  cpm: "CPM",
  cpc: "CPC",
  cpa: "CPA",
  roas: "ROAS",
  hookRate: "Hook rate",
};

export const MAX_COMPARE_BLOCKS = 6;

/**
 * The Landing page picker's "Product page" option — records whose ad name
 * carried no ` @code`. Not a uuid, so it never collides with a registered
 * page's id in the same CSV param.
 */
export const OWN_LANDING_PAGE = "own";

/** Side slots. A and B are always shown; C appears via "Add side". */
export const SIDE_KEYS = ["a", "b", "c"] as const;
export type SideKey = (typeof SIDE_KEYS)[number];

export interface CompareSide {
  key: SideKey;
  /** Display label ("Side A"). */
  label: string;
  platforms: Platform[];
  /**
   * CAMPAIGN ids (`parent_campaigns` rows, 2026-11) — a whole campaign, every
   * ad set under it. Ids, not names: a name is unique only per network.
   */
  parents: string[];
  /** AD SETS, by stored name (the combined "Campaign ➤ Adset" value). */
  campaigns: string[];
  /** Creative ids. */
  creatives: string[];
  /** Registered landing page ids, and/or `OWN_LANDING_PAGE`. */
  landingPages: string[];
  /**
   * The folded picks (Ads list 14.9): a side can also be a product, a
   * creative type or an angle. They narrow the creatives the five levels
   * offer and AND with them. Product ids; type keys; angle names.
   */
  products: string[];
  types: CreativeType[];
  angles: string[];
  /** Side-specific window — null means "follow the shared range". */
  from: string | null;
  to: string | null;
}

/** True when a side has no selection at any level (i.e. "all data"). */
export function sideIsEmpty(
  s: Pick<
    CompareSide,
    "platforms" | "parents" | "campaigns" | "creatives" | "landingPages" | "products" | "types" | "angles"
  >,
): boolean {
  return (
    s.products.length === 0 &&
    s.types.length === 0 &&
    s.angles.length === 0 &&
    s.platforms.length === 0 &&
    s.parents.length === 0 &&
    s.campaigns.length === 0 &&
    s.creatives.length === 0 &&
    s.landingPages.length === 0
  );
}

/** A side's landing-page selection as `KpiFilters` reads it. */
export function sideLandingFilter(landingPages: readonly string[]): {
  landingPageIds?: string[];
  ownLandingPage?: boolean;
} {
  const ids = landingPages.filter((v) => v !== OWN_LANDING_PAGE);
  return {
    landingPageIds: ids.length ? ids : undefined,
    ownLandingPage: landingPages.includes(OWN_LANDING_PAGE) || undefined,
  };
}
