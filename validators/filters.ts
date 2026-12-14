import { z } from "zod";
import { platformEnum, creativeTypeEnum } from "@/lib/enums";
import { defaultDateRange } from "@/lib/date-presets";
import { csvEnum } from "@/validators/shared";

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

/**
 * Breakdown dimension for Trends → Changes. `campaign` is the AD SET (the
 * stored word — lib/campaign.ts "TWO LEVELS"); `parent_campaign` is the
 * CAMPAIGN, the default since 2026-11 (user decision) and so the clean URL.
 * Unknown values → the default.
 */
export const CHANGE_DIM_DEFAULT = "parent_campaign" as const;
export const changeDimSchema = z
  .enum(["platform", "parent_campaign", "campaign", "creative"])
  .catch(CHANGE_DIM_DEFAULT);
