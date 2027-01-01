import { z } from "zod";
import { campaignObjectiveEnum, platformEnum } from "@/lib/enums";
import { BUDGET_FILTERS } from "@/lib/campaign-budget";
import { CAMPAIGN_STATUSES } from "@/lib/campaign-status";
import { defaultDateRange } from "@/lib/date-presets";
import { SORT_DIRS, csvEnum } from "@/validators/shared";
import { PERIOD_BREAKDOWNS } from "@/lib/row-breakdown";

/**
 * URL-state filters for the "All Campaigns" portfolio page.
 *
 * Distinct from the global dashboard filters — this surface is portfolio
 * altitude: date range, platform + objective multi-select, and a campaign-name
 * search. No product/type/angle (those live on the creative surfaces). A bad
 * token is dropped and its valid siblings kept (`csvEnum`), never thrown.
 */

export const portfolioFiltersSchema = z.object({
  // Default to the last 7 days when no range is set (Lifetime is concrete).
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
  platforms: csvEnum(platformEnum),
  objectives: csvEnum(campaignObjectiveEnum),
  statuses: csvEnum(CAMPAIGN_STATUSES),
  q: z.string().trim().min(1).max(120).optional().catch(undefined),
  // Where the campaign's budget lives (CBO / ABO), or its setup still needed.
  budget: z.enum(BUDGET_FILTERS).optional().catch(undefined),
  includeExcluded: z
    .string()
    .optional()
    .transform((s) => s === "1" || s === "true"),
  // Rich-table state (the campaigns table reads these from the URL so saved
  // views capture sort + hidden columns). Unknown values fall back in the table.
  sort: z.string().max(24).optional().catch(undefined),
  dir: z.enum(SORT_DIRS).optional().catch(undefined),
  hide: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : []))
    .catch([]),
  order: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : []))
    .catch([]),
  // Campaigns list only (2026-12, list 5.4–5.6): `grouped` puts every ad set
  // under its campaign. The flat ad-set ranking is the /ad-sets route.
  show: z.enum(["grouped"]).optional().catch(undefined),
  // "Break down by" (2026-12, list 18.16): a period split, and the ONE row
  // (a campaign's or an ad set's id) opened to show it. Off when absent.
  by: z.enum(PERIOD_BREAKDOWNS).optional().catch(undefined),
  open: z.string().uuid().optional().catch(undefined),
});

