/**
 * Shared platform-adapter interface. Each `csv/platforms/<name>.ts` exports a
 * `PlatformAdapter` so the pipeline can be platform-agnostic.
 */
import { ALL_PLATFORMS } from "@/lib/palette";

/** Derived from the canonical list — never re-list the platforms here. */
export type Platform = (typeof ALL_PLATFORMS)[number];

/**
 * Every internal field the CSV pipeline understands — the single source of
 * truth. The `InternalField` type and all runtime validation (Zod enums in
 * server actions, UI field pickers) derive from this array, so adding or
 * removing a field is a one-line change here that can never drift out of sync.
 */
export const INTERNAL_FIELDS = [
  "creative_name",
  "campaign_name",
  "adset_name",
  "date",
  "spend",
  "impressions",
  "clicks",
  "conversions",
  "conversion_value",
  "landing_page_views",
  "add_to_cart",
  "add_payment",
  "video_views_2s",
  "video_views_25",
  "video_views_50",
  "video_views_75",
  "video_views_100",
  // Budgets (2026-12): NOT stored on performance_records — an upload records
  // them as campaign_budget_observations. Which one a row needs depends on
  // its campaign's budget level, so neither is a header-level requirement;
  // the pipeline refuses a file that lacks the one its campaigns need (E072).
  "adset_budget",
  "campaign_budget",
  // Currency (2026-12): optional; blank or absent = USD, SAR converts every
  // money field at normalization (csv/currency.ts). Not stored as a column.
  "currency",
] as const;

export type InternalField = (typeof INTERNAL_FIELDS)[number];

/**
 * Display metadata for each internal field: its human label and whether a
 * header mapping is required for an upload to validate.
 *
 * This is the ONLY place field labels / required-ness are declared. Because
 * it's a `Record<InternalField, …>`, the compiler forces an entry for every
 * field in INTERNAL_FIELDS — add a field above without describing it here and
 * the build fails. The CSV-mapping admin rows, the add-header dropdown, and
 * the platforms-readiness card all derive from this (via FIELD_LIST), so they
 * can never silently drift out of sync again.
 */
export interface FieldMeta {
  label: string;
  required: boolean;
  /**
   * How the field is STORED, and the one fact the pipeline needs from it: a
   * `count` lands in an **INTEGER** column of `performance_records`, so a
   * fractional cell must be rounded before the commit — Google's data-driven
   * attribution reports `11.5` conversions, and Postgres rejects the whole
   * transaction (22P02) rather than truncating. `money` is `numeric(14,4)` and
   * KEEPS its decimals. Declared here because this file is the one place that
   * knows what a field is; the pipeline derives its rounding set from it, so a
   * new metric cannot be added without saying which kind it is.
   */
  kind: "text" | "date" | "money" | "count";
  /**
   * Platforms whose exports simply DO NOT CARRY this metric. This is the ONE
   * declaration of that fact, and three separate behaviours derive from it:
   *   1. the E010 required-column check SKIPS the field for those platforms
   *      (an absent column is expected, not a broken file);
   *   2. the pipeline writes **NULL, not 0** for it — the platform never
   *      measured this, which is not the same as measuring zero;
   *   3. `lib/metrics.ts` excludes those platforms from BOTH SIDES of any
   *      blended ratio that touches the field, so a platform that reports the
   *      numerator but not the denominator (or vice versa) can't poison it.
   * Never hand-list these platforms at a consumer — derive from here.
   */
  unavailableOn?: readonly Platform[];
}

/**
 * Google Ads exports carry spend/impressions/clicks/conversions/value and
 * nothing else this app models: no landing-page views, no cart or payment
 * events, and no video-view funnel at all.
 */
const GOOGLE_ONLY: readonly Platform[] = ["google"];

export const FIELD_META: Record<InternalField, FieldMeta> = {
  creative_name: { kind: "text", label: "Creative name", required: true },
  campaign_name: { kind: "text", label: "Campaign name", required: true },
  adset_name: { kind: "text", label: "Ad set name", required: true },
  date: { kind: "date", label: "Date", required: true },
  spend: { kind: "money", label: "Spend", required: true },
  impressions: { kind: "count", label: "Impressions", required: true },
  clicks: { kind: "count", label: "Clicks", required: true },
  conversions: { kind: "count", label: "Conversions", required: true },
  conversion_value: { kind: "money", label: "Conversion value", required: true },
  landing_page_views: { kind: "count", label: "Landing page views", required: true, unavailableOn: GOOGLE_ONLY },
  add_to_cart: { kind: "count", label: "Add to cart (ATC)", required: false, unavailableOn: GOOGLE_ONLY },
  add_payment: { kind: "count", label: "Add payment (AP)", required: false, unavailableOn: GOOGLE_ONLY },
  video_views_2s: { kind: "count", label: "Video views 2s", required: true, unavailableOn: GOOGLE_ONLY },
  video_views_25: { kind: "count", label: "Video views 25%", required: true, unavailableOn: GOOGLE_ONLY },
  video_views_50: { kind: "count", label: "Video views 50%", required: true, unavailableOn: GOOGLE_ONLY },
  video_views_75: { kind: "count", label: "Video views 75%", required: true, unavailableOn: GOOGLE_ONLY },
  video_views_100: { kind: "count", label: "Video views 100%", required: true, unavailableOn: GOOGLE_ONLY },
  // A Google budget is the campaign's; there is no ad-group budget.
  adset_budget: { kind: "money", label: "Ad set budget", required: false, unavailableOn: GOOGLE_ONLY },
  campaign_budget: { kind: "money", label: "Campaign budget", required: false },
  currency: { kind: "text", label: "Currency", required: false },
};

/**
 * Ordered `[{ key, label, required }]` for UI iteration — display order follows
 * INTERNAL_FIELDS. Always derive UI field lists from this; never hand-copy.
 */
export const FIELD_LIST: ReadonlyArray<{
  key: InternalField;
  label: string;
  required: boolean;
}> = INTERNAL_FIELDS.map((key) => ({ key, ...FIELD_META[key] }));

/**
 * The fields stored as INTEGER counts, derived from `FIELD_META` — the set the
 * pipeline rounds. Never hand-list it at a consumer.
 */
export const COUNT_FIELDS: readonly InternalField[] = INTERNAL_FIELDS.filter(
  (f) => FIELD_META[f].kind === "count",
);

/** True when `platform` cannot report `field` at all (see `unavailableOn`). */
export function isFieldUnavailableOn(
  field: InternalField,
  platform: Platform,
): boolean {
  return FIELD_META[field].unavailableOn?.includes(platform) ?? false;
}

/** Every field this platform's exports cannot carry, in INTERNAL_FIELDS order. */
export function unavailableFieldsFor(
  platform: Platform,
): readonly InternalField[] {
  return INTERNAL_FIELDS.filter((f) => isFieldUnavailableOn(f, platform));
}

/**
 * The platforms that cannot report ANY of `fields` — the set a blended ratio
 * over those fields has to exclude. Empty when every platform reports them all.
 */
export function platformsMissingAnyOf(
  fields: readonly InternalField[],
): readonly Platform[] {
  return ALL_PLATFORMS.filter((p) => fields.some((f) => isFieldUnavailableOn(f, p)));
}

export type DateFormat = "YYYY-MM-DD" | "MM/DD/YYYY" | "D Mon YYYY" | "DD/MM/YYYY";

export interface PlatformAdapter {
  platform: Platform;
  /**
   * Map internal field names → candidate header strings (case-insensitive,
   * whitespace-trimmed match). The pipeline picks the first candidate that
   * appears in the CSV header row.
   */
  headerMap: Record<InternalField, string[]>;
  /**
   * Internal fields that must be present in the header row. ONE thing excuses
   * an absent column: the field is `unavailableOn` this platform (the
   * platform cannot report it at all). Everything else is E010.
   */
  requiredFields: InternalField[];
  /** Accepted date formats; the pipeline tries each in order. */
  acceptedDateFormats: DateFormat[];
  /** Return true to silently skip a row (e.g. subtotal/grand-total rows). */
  skipRow?: (row: Partial<Record<InternalField, string>>) => boolean;
}
