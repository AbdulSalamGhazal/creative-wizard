import { z } from "zod";
import { platformEnum, creativeTypeEnum } from "@/lib/enums";
import { PRIORITY_FILTER_VALUES } from "@/lib/priority";
import { STAGE_FILTER_VALUES } from "@/lib/funnel-stages";
import { defaultDateRange } from "@/lib/date-presets";
import { SORT_DIRS, csvEnum, csvList as csv } from "@/validators/shared";
import { ROW_BREAKDOWNS } from "@/lib/row-breakdown";
import {
  IDENTITY_COLUMN_KEYS,
  IDENTITY_OPT_IN_KEYS,
  MAX_PLATFORMS,
  METRIC_COLUMN_KEYS,
  METRIC_OPT_IN_KEYS,
  parseMetricFilters,
  parseRateFilter,
  parseStatusFilter,
  type IdentityColumnKey,
  type IdentityOptInKey,
  type MetricColumnKey,
  type MetricOptInKey,
} from "@/lib/ads-params";

// The zod-free half (names, types, URL codecs) — a CLIENT module imports it
// from `lib/ads-params` directly, never through this file.
export * from "@/lib/ads-params";
export { SORT_DIRS, type SortDir } from "@/lib/csv-params";

/**
 * URL-state validator for the Summary view.
 *
 * Extends the dashboard filter shape with:
 *  - `q` — free-text search on creative name (case-insensitive contains)
 *  - `creatorIds` — narrow to creatives authored by specific team members
 *  - `sort` / `dir` — column + direction
 *
 * The platform filter accepts any number of platforms (there are 5). The
 * table renders one group per selected platform plus the optional Blended
 * Total; horizontal scroll handles the width.
 */

/** `!key` — the opt-in marker (`SHOW_MARKER` in lib/table-columns). */
const optIns = <T extends string>(keys: readonly T[]): Array<`!${T}`> =>
  keys.map((k) => `!${k}` as const);

/** Free-form sort key. Validated against allowed shapes in the page; we
 *  accept any reasonable identifier here and let the page fall back if it
 *  references a hidden platform. */
const sortKeySchema = z
  .string()
  .regex(/^[a-z_]+(\.[a-z_]+)?$/i, "Invalid sort key")
  .max(48);

export const summaryFiltersSchema = z.object({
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
  q: z
    .string()
    .max(255)
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  productIds: csv(),
  // Cap platforms at MAX_PLATFORMS — silently truncate so a copy-pasted
  // URL with four platforms still renders something coherent.
  platforms: csvEnum(platformEnum).transform((arr) =>
    arr.slice(0, MAX_PLATFORMS),
  ),
  types: csvEnum(creativeTypeEnum),
  angles: csv(),
  creatorIds: csv(),
  // Manual Priority filter: 3 · 2 · 1 · Unrated. ADDITIVE — absent means no
  // filter, so every saved view (whose config predates this) keeps parsing.
  priorities: csvEnum(PRIORITY_FILTER_VALUES),
  // Manual Stage, OVERLAP semantics ("unassigned" matches an empty set).
  // ADDITIVE — absent means no filter, so saved views keep parsing.
  stages: csvEnum(STAGE_FILTER_VALUES),
  includeExcluded: z
    .string()
    .optional()
    .transform((s) => s === "1" || s === "true"),
  sort: sortKeySchema.optional(),
  dir: z.enum(SORT_DIRS).optional(),
  // Opt-out column visibility — URL only carries hidden columns, so the
  // default ("show everything") needs no URL params.
  // Plus the `!key` opt-ins of the default-hidden columns (2026-11).
  hideIdentity: csvEnum<IdentityColumnKey | `!${IdentityOptInKey}`>([
    ...IDENTITY_COLUMN_KEYS,
    ...optIns(IDENTITY_OPT_IN_KEYS),
  ]),
  hideMetrics: csvEnum<MetricColumnKey | `!${MetricOptInKey}`>([
    ...METRIC_COLUMN_KEYS,
    ...optIns(METRIC_OPT_IN_KEYS),
  ]),
  // The Rate column is shown by default; `hideRate=1` opts out (boolean, so
  // it stays out of the per-metric hide list which is numeric-only).
  hideRate: z
    .string()
    .optional()
    .transform((s) => s === "1" || s === "true"),
  // Blended Total column group is shown by default; `hideBlended=1` opts out.
  hideBlended: z
    .string()
    .optional()
    .transform((s) => s === "1" || s === "true"),
  // Numeric metric filters applied to the blended total.
  metricFilters: z
    .string()
    .optional()
    .transform((s) => parseMetricFilters(s)),
  // Categorical Rate filter (scope + selected ratings).
  rate: z
    .string()
    .optional()
    .transform((s) => parseRateFilter(s)),
  // Dynamic Status filter (scope + selected statuses). Scope "total" matches the
  // general roll-up; a platform scope matches that platform's per-platform status.
  status: z
    .string()
    .optional()
    .transform((s) => parseStatusFilter(s)),
  // "Break down by" (2026-12, list 3.19/3.20): the split, and the ONE
  // creative opened to show it. Off when absent.
  by: z.enum(ROW_BREAKDOWNS).optional().catch(undefined),
  open: z.string().uuid().optional().catch(undefined),
});
