import { platformEnum } from "@/lib/enums";
import { RATING_VALUES, type Rating } from "@/lib/rating";
import { CREATIVE_STATUSES, type CreativeStatus } from "@/lib/creative-status";

/**
 * The Ads page's URL vocabulary and its hand-written codecs — everything the
 * BROWSER needs from `validators/summary.ts`, kept free of zod so the page
 * doesn't ship a validation library for a list of column names
 * (`app/client-bundle.test.ts`). The schema that reads them is still there.
 */

// All five platforms may be selected (no cap; there are only 5).
export const MAX_PLATFORMS = 5;

/**
 * Hideable identity columns (the Creative-name column is mandatory — it's
 * the row identity, hiding it would leave anonymous rows of numbers).
 */
export const IDENTITY_COLUMN_KEYS = [
  "product",
  "type",
  "priority",
  "stage",
  "creator",
  "launch",
] as const;
export type IdentityColumnKey = (typeof IDENTITY_COLUMN_KEYS)[number];

/**
 * Hideable metric columns. Toggling a metric hides it across every
 * platform group and the Blended Total group — per-platform granularity
 * isn't useful (you wouldn't want CTR for Meta but not for TikTok), and
 * 33 individual toggles would be unusable.
 */
export const METRIC_COLUMN_KEYS = [
  "spend",
  "impressions",
  "clicks",
  "conversions",
  "ctr",
  "cpm",
  "cpc",
  "cpa",
  "roas",
  "hook_rate",
  "hold_rate",
  "complete_rate",
  "landing_page_views",
  "voc",
  "cvr",
] as const;
export type MetricColumnKey = (typeof METRIC_COLUMN_KEYS)[number];

/**
 * OFFERED, HIDDEN BY DEFAULT (2026-11) — fields the Ads query already carries
 * (the catalog rule: an existing SELECT, or a PK join off a column already
 * read). They are NOT `IDENTITY_COLUMN_KEYS` / `METRIC_COLUMN_KEYS`: those
 * lists mean "shown unless hidden", and every saved view is a stored query
 * string that never mentions these, so a view must keep them shut. A URL opts
 * one IN with the house `!key` marker inside the param it belongs to
 * (`hideIdentity=!angles`, `hideMetrics=!revenue`) — a new VALUE, so every
 * existing value of those params means exactly what it meant. The metric
 * extras are deliberately not metric-FILTER vocabulary (that list is
 * `METRIC_COLUMN_KEYS`).
 */
export const IDENTITY_OPT_IN_KEYS = ["angles", "email", "thumbnail", "notes", "created"] as const;
export type IdentityOptInKey = (typeof IDENTITY_OPT_IN_KEYS)[number];
export const METRIC_OPT_IN_KEYS = ["revenue", "aov"] as const;
export type MetricOptInKey = (typeof METRIC_OPT_IN_KEYS)[number];
export type AdsOptInKey = IdentityOptInKey | MetricOptInKey;

/**
 * Display metadata for each metric — drives the unit hint in the filter UI
 * and tells the query which metrics are stored as ratios (and so need
 * ×100 before comparing against a user-entered percentage).
 */
export type MetricUnit = "usd" | "int" | "pct" | "x";
export const METRIC_META: Record<
  MetricColumnKey,
  { label: string; unit: MetricUnit }
> = {
  spend: { label: "Spend", unit: "usd" },
  impressions: { label: "Impressions", unit: "int" },
  clicks: { label: "Clicks", unit: "int" },
  conversions: { label: "Conversions", unit: "int" },
  ctr: { label: "CTR", unit: "pct" },
  cpm: { label: "CPM", unit: "usd" },
  cpc: { label: "CPC", unit: "usd" },
  cpa: { label: "CPA", unit: "usd" },
  roas: { label: "ROAS", unit: "x" },
  hook_rate: { label: "Hook rate", unit: "pct" },
  hold_rate: { label: "Hold rate", unit: "pct" },
  complete_rate: { label: "Complete rate", unit: "pct" },
  landing_page_views: { label: "Landing page views", unit: "int" },
  voc: { label: "VOC", unit: "pct" },
  cvr: { label: "CvR", unit: "pct" },
};

/** Operator symbols, shared by the rule builder and the filter chips. */
export const METRIC_OP_SYMBOL: Record<"gte" | "lte" | "eq", string> = {
  gte: "\u2265",
  lte: "\u2264",
  eq: "=",
};

/** Numeric comparison operators for metric filters. */
export const METRIC_FILTER_OPS = ["gte", "lte", "eq"] as const;
export type MetricFilterOp = (typeof METRIC_FILTER_OPS)[number];

/**
 * Which column a numeric filter targets: the blended total across the
 * selected platforms, or one specific platform's column. `total` answers
 * "this creative's overall ROAS ≥ 2"; a platform scope answers "this
 * creative's Instagram ROAS ≥ 2" — matching whichever column you're reading.
 *
 * Derived from platformEnum so it can never drift from the live platform set.
 * (The v2 meta→instagram/facebook split previously left this list stale with a
 * dead "meta" scope and no instagram/facebook, which silently dropped
 * per-platform metric/rate filters on those two platforms.)
 */
export const METRIC_FILTER_SCOPES = ["total", ...platformEnum] as const;
export type MetricFilterScope = (typeof METRIC_FILTER_SCOPES)[number];

export interface MetricFilterCondition {
  scope: MetricFilterScope;
  metric: MetricColumnKey;
  op: MetricFilterOp;
  /** Value in *display units* (e.g. 2 for "CTR ≥ 2%", 1.5 for "ROAS ≥ 1.5×"). */
  value: number;
}

/**
 * Parse the `metricFilters` URL param. Format: `scope:metric:op:value` items
 * joined by commas, e.g. `total:roas:gte:2,meta:spend:gte:500`.
 *
 * A 3-segment item (`metric:op:value`) is accepted for backward-compat and
 * defaults the scope to `total`.
 *
 * Invalid items are dropped silently (a shared/edited URL shouldn't 500).
 * Dedup is by scope+metric+op so "meta:spend:gte:100" + "meta:spend:lte:500"
 * coexist (a range) but a duplicate keeps only the first.
 *
 * Shared by the Zod schema (server) and the filter control (client) so the
 * encoding has exactly one definition.
 */
export function parseMetricFilters(
  raw: string | null | undefined,
): MetricFilterCondition[] {
  if (!raw) return [];
  const out: MetricFilterCondition[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const seg = part.split(":");
    let scope: string;
    let metric: string | undefined;
    let op: string | undefined;
    let rawValue: string | undefined;
    if (seg.length === 4) {
      [scope, metric, op, rawValue] = seg as [string, string, string, string];
    } else if (seg.length === 3) {
      scope = "total";
      [metric, op, rawValue] = seg as [string, string, string];
    } else {
      continue;
    }
    if (!(METRIC_FILTER_SCOPES as readonly string[]).includes(scope)) continue;
    if (!(METRIC_COLUMN_KEYS as readonly string[]).includes(metric!)) continue;
    if (!(METRIC_FILTER_OPS as readonly string[]).includes(op!)) continue;
    const value = Number(rawValue);
    if (!Number.isFinite(value)) continue;
    const key = `${scope}:${metric}:${op}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      scope: scope as MetricFilterScope,
      metric: metric as MetricColumnKey,
      op: op as MetricFilterOp,
      value,
    });
  }
  return out;
}

export function serializeMetricFilters(arr: MetricFilterCondition[]): string {
  return arr.map((f) => `${f.scope}:${f.metric}:${f.op}:${f.value}`).join(",");
}

/**
 * The Rate filter: keep only creatives whose computed rating — on a chosen
 * scope (blended total or one platform) — is in the selected set. Encoded in
 * the URL as `rate=<scope>:<rating,rating>` e.g. `rate=total:good,decent`.
 * `ratings` empty means the filter is inactive (the scope is still remembered
 * so the picker keeps the user's choice).
 */
export interface RateFilterCondition {
  scope: MetricFilterScope;
  ratings: Rating[];
}

export function parseRateFilter(
  raw: string | null | undefined,
): RateFilterCondition | null {
  if (!raw) return null;
  const [scopeRaw, ratingsRaw] = raw.split(":");
  const scope: MetricFilterScope = (METRIC_FILTER_SCOPES as readonly string[]).includes(
    scopeRaw ?? "",
  )
    ? (scopeRaw as MetricFilterScope)
    : "total";
  const ratings = [
    ...new Set(
      (ratingsRaw ?? "")
        .split(",")
        .filter(Boolean)
        .filter((r): r is Rating =>
          (RATING_VALUES as readonly string[]).includes(r),
        ),
    ),
  ];
  return { scope, ratings };
}

export function serializeRateFilter(c: RateFilterCondition): string {
  return `${c.scope}:${c.ratings.join(",")}`;
}

/**
 * The Status filter: keep only creatives whose dynamic status — on a chosen
 * scope (general roll-up via "total", or one platform's per-platform status) —
 * is in the selected set. Encoded in the URL as `status=<scope>:<status,status>`
 * e.g. `status=total:active,pause` or `status=tiktok:terminated`.
 *
 * `statuses` empty means the filter is inactive (the scope is still remembered
 * so the picker keeps the user's choice). Mirrors the Rate filter exactly.
 *
 * Note: the four dynamic statuses (new/active/pause/terminated) come from
 * `lib/creative-status.ts` — distinct from the legacy manual `creativeStatusEnum`
 * still used by the `statuses=` library-style filter on the WHERE clause.
 */
export interface StatusFilterCondition {
  scope: MetricFilterScope;
  statuses: CreativeStatus[];
}

export function parseStatusFilter(
  raw: string | null | undefined,
): StatusFilterCondition | null {
  if (!raw) return null;
  const [scopeRaw, statusesRaw] = raw.split(":");
  const scope: MetricFilterScope = (METRIC_FILTER_SCOPES as readonly string[]).includes(
    scopeRaw ?? "",
  )
    ? (scopeRaw as MetricFilterScope)
    : "total";
  const statuses = [
    ...new Set(
      (statusesRaw ?? "")
        .split(",")
        .filter(Boolean)
        .filter((s): s is CreativeStatus =>
          (CREATIVE_STATUSES as readonly string[]).includes(s),
        ),
    ),
  ];
  return { scope, statuses };
}

export function serializeStatusFilter(c: StatusFilterCondition): string {
  return `${c.scope}:${c.statuses.join(",")}`;
}

/**
 * One metric rule in words — "ROAS ≥ 2", "Instagram CPA ≤ $20". Shared by the
 * rule builder and the FilterShell chips so a rule reads identically wherever
 * it appears.
 */
export function metricConditionLabel(
  c: MetricFilterCondition,
  scopeLabel?: (scope: MetricFilterScope) => string,
): string {
  const { label, unit } = METRIC_META[c.metric];
  // Pin the locale (undefined = runtime default → SSR/client drift) and keep
  // the up-to-4-decimal precision a rate threshold needs.
  const body = c.value.toLocaleString("en-US", { maximumFractionDigits: 4 });
  const value = `${unit === "usd" ? "$" : ""}${body}${unit === "pct" ? "%" : unit === "x" ? "\u00d7" : ""}`;
  const scope = c.scope === "total" ? "" : `${scopeLabel?.(c.scope) ?? c.scope} `;
  return `${scope}${label} ${METRIC_OP_SYMBOL[c.op]} ${value}`;
}
