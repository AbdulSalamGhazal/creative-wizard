// Type-only: lib/enums imports ALL_PLATFORMS from here, so a value import
// would be a cycle; a type import is erased.
import type { CreativeType } from "@/lib/enums";
import type { Rating } from "@/lib/rating";

/**
 * Platform colors, as references to the CSS vars in app/globals.css so they
 * follow the active theme. Recharts and inline `style` both resolve `var(…)`
 * at paint time (SVG fill/stroke and DOM background alike), so a single source
 * drives every swatch in both themes.
 *
 * Meta was split into Instagram + Facebook — they are now two distinct
 * platforms everywhere in the system. Google was re-added in 2026-09 (see the
 * CLAUDE.md google bullet): it is a first-class platform whose EXPORTS are
 * thinner than the social ones — several metrics simply don't exist there
 * (`FIELD_META.unavailableOn` in csv/platforms/types.ts is the one declaration
 * of that, and lib/metrics.ts derives its ratio guard from it).
 */

/**
 * The CANONICAL platform list. Client-safe single source of truth —
 * db/schema.ts derives `platformEnum` from THIS (mirroring how
 * `campaignObjectiveEnum` derives from lib/campaign's CAMPAIGN_OBJECTIVES),
 * so the two can never drift and client bundles never pull in the schema.
 * Everything platform-shaped in the app derives from it: never re-list these.
 */
export const ALL_PLATFORMS = [
  "instagram",
  "facebook",
  "tiktok",
  "snapchat",
  "google",
] as const;

/**
 * Does a platform selection mean "every platform"? Empty (the default) or
 * every one of `options` ticked — the Platforms pill reads "All" for both
 * (D21), so a surface that locks something behind a platform FILTER must not
 * treat the full list as one.
 */
export function coversAllPlatforms(
  selected: readonly string[],
  options: readonly string[] = ALL_PLATFORMS,
): boolean {
  return selected.length === 0 || options.every((p) => selected.includes(p));
}

export type PlatformKey = (typeof ALL_PLATFORMS)[number];

/**
 * The platform set for surfaces that compare platforms on metrics GOOGLE
 * DOESN'T REPORT (funnel steps, video, creative-level comparisons). A PLATFORM
 * rule, not a creative one: google uploads are standard and carry real
 * creatives (the old system-creative design was removed — see the Google
 * bullets in CLAUDE.md); its rows just can't be compared on those metrics.
 *
 * Every creative-level surface (Ads, Compare, by-angle, by-type, Video,
 * Launches) derives its platform set from THIS, and the funnel surfaces reuse
 * it too — google reports no funnel steps, so /funnel excludes it wholesale
 * (all-or-nothing, a user decision). Brand/campaign surfaces — Dashboard,
 * Trends over-time, Campaigns, Budget, Reconciliation — keep using
 * `ALL_PLATFORMS`. Never write a bare "google" literal at a consumer: derive
 * from here. (`creatives.is_system` is a DEAD column — never a source.)
 */
export const PLATFORMS_WITH_CREATIVES: readonly PlatformKey[] =
  ALL_PLATFORMS.filter((p) => p !== "google");

export const PLATFORM_COLOR: Record<PlatformKey, string> = {
  instagram: "var(--instagram)",
  facebook: "var(--facebook)",
  tiktok: "var(--tiktok)",
  snapchat: "var(--snapchat)",
  google: "var(--google)",
};

/**
 * Pacing DIRECTION colours (Budget verdicts): ahead is a dedicated blue,
 * behind the warn amber — see docs/decisions/budget.md. The
 * CSS tokens, for Recharts fills and inline styles; class consumers use the
 * `text-/bg-ahead|behind` utilities mapped from the same vars.
 */
export const PACING_COLOR = {
  ahead: "var(--ahead)",
  behind: "var(--behind)",
} as const;

/**
 * RATE colours as CSS tokens — the same pos / warn / neg / ink-3 the Rate
 * badges fill with (`RATING_META` in lib/rating.ts), for SVG strokes and
 * inline styles (the Canvas's Rate lens).
 */
export const RATE_COLOR: Record<Rating, string> = {
  good: "var(--pos)",
  decent: "var(--warn)",
  bad: "var(--neg)",
  na: "var(--ink-3)",
};

export const PLATFORM_LABEL: Record<PlatformKey, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  snapchat: "Snapchat",
  google: "Google",
};

/** Two letters under a column too narrow for the name — which stays beside it
 *  as a title and in sr-only text. */
export const PLATFORM_SHORT: Record<PlatformKey, string> = {
  instagram: "IG",
  facebook: "FB",
  tiktok: "TT",
  snapchat: "SC",
  google: "GG",
};

/**
 * Deterministic gradient picker for creative thumbnails without an uploaded
 * image. Same `name` always returns the same pair so cards stay stable
 * across re-renders.
 */
const CARD_GRADIENTS: Array<{ from: string; to: string }> = [
  { from: "#3a1f47", to: "#7a1f54" }, // plum
  { from: "#1f2a47", to: "#2a4a7a" }, // indigo
  { from: "#2a1f47", to: "#5a2a7a" }, // violet
  { from: "#473a1f", to: "#7a5a1f" }, // amber
  { from: "#1f4737", to: "#1f7a5a" }, // emerald
  { from: "#47291f", to: "#7a4a1f" }, // copper
];

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function gradientFor(name: string): { from: string; to: string } {
  const idx = hashString(name) % CARD_GRADIENTS.length;
  return CARD_GRADIENTS[idx]!;
}

/**
 * Distinct palette for product slices in the product-mix donut. Same hash
 * trick as gradients, but flat colors that legibly contrast with the
 * platform palette (no blue/pink) so the two donuts read differently.
 * CSS-var references (theme-aware).
 */
const PRODUCT_COLORS = [
  "var(--product-1)",
  "var(--product-2)",
  "var(--product-3)",
  "var(--product-4)",
  "var(--product-5)",
  "var(--product-6)",
  "var(--product-7)",
  "var(--product-8)",
];

export function productColor(name: string): string {
  return PRODUCT_COLORS[hashString(name) % PRODUCT_COLORS.length]!;
}

/**
 * `productColor` for a SET shown side by side: each name keeps its own colour
 * unless an earlier one in the list already took it — then it moves to the next
 * free slot, so two slices of one donut never share a colour (up to 8).
 */
export function productColors(names: readonly string[]): string[] {
  const used = new Set<number>();
  return names.map((name) => {
    const n = PRODUCT_COLORS.length;
    let slot = hashString(name) % n;
    if (used.size < n) while (used.has(slot)) slot = (slot + 1) % n;
    used.add(slot);
    return PRODUCT_COLORS[slot]!;
  });
}

/** Deterministic flat color for an arbitrary label (e.g. angles). */
export function swatchColor(name: string): string {
  return PRODUCT_COLORS[hashString(name) % PRODUCT_COLORS.length]!;
}

/**
 * A 16-hue series palette, ordered so adjacent entries are far apart on the
 * wheel. Assign by RANK (not by name-hash) so the items in one set never
 * collide — the first ~12 are strongly distinct, the rest fill in for large
 * sets. Used for per-creative chart lines + KPI breakdown bars.
 */
const SERIES_COLORS = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--series-5)",
  "var(--series-6)",
  "var(--series-7)",
  "var(--series-8)",
  "var(--series-9)",
  "var(--series-10)",
  "var(--series-11)",
  "var(--series-12)",
  "var(--series-13)",
  "var(--series-14)",
  "var(--series-15)",
  "var(--series-16)",
];

/** Color for the index-th item in an ordered set (cycles past 16). */
export function seriesColor(index: number): string {
  return SERIES_COLORS[((index % SERIES_COLORS.length) + SERIES_COLORS.length) % SERIES_COLORS.length]!;
}

/** The palette's dark fills in the light theme: white reads on these, black on
 *  every other. On the dark theme every fill is light and takes dark text. */
const DARK_FILLS: ReadonlySet<string> = new Set([
  "var(--series-1)",
  "var(--series-11)",
  "var(--series-12)",
  "var(--series-13)",
  "var(--series-14)",
  "var(--series-15)",
  "var(--series-16)",
  "var(--product-1)",
  "var(--type-video)",
  "var(--tiktok)",
  "var(--ink-3)",
]);

/**
 * The text colour for something written ON a palette fill: white or near-black,
 * whichever reads. `fill` is a token from this file (`var(--series-4)`).
 * `app/contrast.test.ts` checks every one at 4.5:1 in both themes, so a changed
 * hue that belongs on the other side fails there.
 */
export function onFill(fill: string): string {
  return DARK_FILLS.has(fill) ? "var(--on-fill)" : "var(--on-fill-strong)";
}

/**
 * One canonical color per funnel efficiency metric, shared by every funnel
 * surface (dashboard "Funnel rates" card, the /funnel rate tiles + trend chart)
 * so a metric reads the same everywhere. Theme-aware (series vars) and deliberately NONE of these is a platform hue — the old
 * overview map used the Facebook blue for CPM and disagreed with /funnel on
 * CTR (violet vs blue) and VOC (amber vs emerald). No two share a colour: the
 * trend chart draws them as lines on one plot (palette.test.ts).
 */
export type FunnelMetric =
  | "cpm"
  | "ctr"
  | "voc"
  | "atcRate"
  | "apRate"
  | "purchaseRate"
  | "cvr";
export const FUNNEL_METRIC_COLOR: Record<FunnelMetric, string> = {
  cpm: "var(--series-8)",
  ctr: "var(--series-1)",
  voc: "var(--series-3)",
  atcRate: "var(--series-7)",
  apRate: "var(--series-2)",
  purchaseRate: "var(--series-4)",
  cvr: "var(--series-11)",
};

/** Fixed colors + labels for the creative types — keyed by `CreativeType`
 *  (lib/enums), so a new type fails to compile here until it has both. */
export const TYPE_COLOR: Record<CreativeType, string> = {
  video: "var(--type-video)", // violet
  image: "var(--type-image)", // amber
  slides: "var(--type-slides)", // green
};
export const TYPE_LABEL: Record<CreativeType, string> = {
  video: "Video",
  image: "Image",
  slides: "Slides",
};
/** The display order of the types (Video · Image · Slides) — TYPE_LABEL's
 *  key order, so the order is listed ONCE and is complete by construction. */
export const TYPE_ORDER = Object.keys(TYPE_LABEL) as CreativeType[];
/** `{ value, label }` options for a type picker or filter, in display order. */
export const TYPE_OPTIONS = TYPE_ORDER.map((value) => ({ value, label: TYPE_LABEL[value] }));
