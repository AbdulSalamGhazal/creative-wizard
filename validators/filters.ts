import { z } from "zod";
import { platformEnum, creativeTypeEnum } from "@/lib/enums";
import { defaultDateRange } from "@/lib/date-presets";
import { csvEnum } from "@/validators/shared";
import { PERIOD_BREAKDOWNS } from "@/lib/row-breakdown";
import { FUNNEL_COMPARE_DEFAULT, parseCompare, parseDates } from "@/lib/funnel-days";

// The strip's key lists — a CLIENT module imports them from `lib/filter-keys`.
export { STRIP_FILTER_KEYS, STRIP_TIER2_KEYS, type StripFilterKey } from "@/lib/filter-keys";

// Global dashboard filters encoded in URL searchParams.
// See docs/prd.md §5.4 and docs/tech-spec.md §8.1.

export const dashboardFiltersSchema = z.object({
  // Default to the last 7 days when no range is in the URL. Lifetime arrives
  // as a concrete floor→today range, so it isn't overridden.
  from: z
    .string()
    .date()
    .optional()
    .catch(undefined)
    .transform((v) => v ?? defaultDateRange().from),
  to: z
    .string()
    .date()
    .optional()
    .catch(undefined)
    .transform((v) => v ?? defaultDateRange().to),
  productIds: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : [])),
  platforms: csvEnum(platformEnum),
  types: csvEnum(creativeTypeEnum),
  // The OLD manual `statuses` filter was retired — status is DERIVED now and
  // can't be a SQL WHERE on the aggregate views. The Library/Summary status
  // filters live in their own validators and are unaffected.
  angles: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : [])),
  includeExcluded: z
    .string()
    .optional()
    .transform((s) => s === "1" || s === "true"),
});

/** What the Funnel page's dates are compared with (`?against=`): a named
 *  choice or `from..to`. Anything else is the previous period. */
export const funnelCompareSchema = z
  .string()
  .catch(FUNNEL_COMPARE_DEFAULT)
  .transform((v) => parseCompare(v) ?? FUNNEL_COMPARE_DEFAULT);

/** The day list a short range was picked from (`?days=from..to`). */
export const funnelDaysSchema = z
  .string()
  .optional()
  .catch(undefined)
  .transform(parseDates);

/**
 * "Break down by" on a results table that splits by period only (2026-12,
 * Ads list 18.16/18.17): the creative page's ad sets, the ad set page's
 * creatives, the Landing pages table. `open` is the ONE open row's key — an
 * id or a composite of ids and words (`lib/landing-row-key.ts`), never free
 * text. Anything else reads as off / nothing open.
 */
export const rowSplitSchema = z.object({
  by: z.enum(PERIOD_BREAKDOWNS).optional().catch(undefined),
  open: z
    .string()
    .max(160)
    .regex(/^[A-Za-z0-9:_-]+$/)
    .optional()
    .catch(undefined),
});

/**
 * Breakdown dimension for the Overview's What changed (ex-Changes page). `campaign` is the AD SET (the
 * stored word — lib/campaign.ts "TWO LEVELS"); `parent_campaign` is the
 * CAMPAIGN, the default since 2026-11 (user decision) and so the clean URL.
 * Unknown values → the default.
 */
export const CHANGE_DIM_DEFAULT = "parent_campaign" as const;
export const changeDimSchema = z
  .enum(["platform", "parent_campaign", "campaign", "creative"])
  .catch(CHANGE_DIM_DEFAULT);

/**
 * How the Overview's What changed list is ordered (2026-12, list 1.25):
 * `worst` — the loudest warning first (the clean URL); `moved` — the biggest
 * spend move either way first, which is what Top movers used to show.
 */
export const CHANGE_SORT_DEFAULT = "worst" as const;
export const changeSortSchema = z.enum(["worst", "moved"]).catch(CHANGE_SORT_DEFAULT);

/**
 * Fatigue (2026-12). `verdict` — the count the user clicked (list 13.11);
 * anything else is no filter. `show` — only ACTIVE rows (the clean URL) or
 * paused ones too (list 13.19); a stopped (terminated) row never shows.
 */
export const fatigueVerdictSchema = z
  .enum(["fatigued", "holding", "improving", "new", "low"])
  .nullable()
  .catch(null);
export const FATIGUE_SHOW_DEFAULT = "active" as const;
export const fatigueShowSchema = z.enum(["active", "all"]).catch(FATIGUE_SHOW_DEFAULT);

/**
 * Breakdown (2026-12, list 12.3): which view the page shows — angles (the
 * clean URL), creative types, or products. Anything else is the default.
 */
export const BREAKDOWN_VIEW_DEFAULT = "angles" as const;
export const breakdownViewSchema = z
  .enum(["angles", "types", "products"])
  .catch(BREAKDOWN_VIEW_DEFAULT);
