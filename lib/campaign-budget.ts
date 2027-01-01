/**
 * Campaign budgets (2026-12) — the vocabulary and the pure rules, client-safe.
 *
 * A Campaign (`parent_campaigns`) says WHERE its budget lives and WHAT kind it
 * is; every ads upload then records the budget the export carries. The full
 * contract is in docs/decisions/campaigns.md ("Budgets").
 *
 * - LEVEL: `campaign` (Meta CBO, TikTok/Snap campaign budget, every Google
 *   campaign) or `adset` (one budget per ad set — Meta's IG and FB rows of the
 *   same ad set SHARE it, because the budget is keyed by the ad-set NAME under
 *   the campaign, never by one platform's row).
 * - TYPE: `daily` or `lifetime` (a lifetime campaign carries its end date).
 *
 * There is no "not tracked": a campaign with no setup is a gap to close, and
 * an upload that carries it is refused (E070).
 */
import type { AdNetwork } from "@/lib/campaign";

export const BUDGET_LEVELS = ["campaign", "adset"] as const;
export type BudgetLevel = (typeof BUDGET_LEVELS)[number];

export const BUDGET_TYPES = ["daily", "lifetime"] as const;
export type BudgetType = (typeof BUDGET_TYPES)[number];

export const BUDGET_LEVEL_LABEL: Record<BudgetLevel, string> = {
  campaign: "Campaign",
  adset: "Ad set",
};

/** The lists' words (user decision, 2027-01-01): the ad platforms' own. */
export const BUDGET_LEVEL_SHORT: Record<BudgetLevel, string> = {
  campaign: "CBO",
  adset: "ABO",
};

/** What each word means: the chip's title, and the column's ⓘ. */
export const BUDGET_LEVEL_MEANING: Record<BudgetLevel, string> = {
  campaign: "CBO: one budget on the campaign, shared by its ad sets.",
  adset: "ABO: each ad set has its own budget.",
};

export const BUDGET_SETUP_NEEDED = "Setup needed";

/** The Budget filter on both lists. `set` (any setup) is kept for old links. */
export const BUDGET_FILTERS = [...BUDGET_LEVELS, "needed", "set"] as const;
export type BudgetFilter = (typeof BUDGET_FILTERS)[number];

/** A list row's level is null until its campaign's setup is complete. */
export function matchesBudgetFilter(
  level: BudgetLevel | null,
  filter: BudgetFilter | undefined,
): boolean {
  if (filter === undefined) return true;
  if (filter === "needed") return level === null;
  return filter === "set" ? level !== null : level === filter;
}

export const BUDGET_TYPE_LABEL: Record<BudgetType, string> = {
  daily: "Daily",
  lifetime: "Lifetime",
};

/**
 * Google budgets live on the campaign only — there is no ad-group budget to
 * choose. Every other network offers both levels.
 */
export function budgetLevelsFor(network: AdNetwork | ""): readonly BudgetLevel[] {
  return network === "google" ? ["campaign"] : BUDGET_LEVELS;
}

/** The export column an upload reads the budget from, by the campaign's level. */
export function budgetFieldFor(level: BudgetLevel): "campaign_budget" | "adset_budget" {
  return level === "campaign" ? "campaign_budget" : "adset_budget";
}

/**
 * Utilization bands (user decision, 2026-12-04): below 80% of budget is
 * UNDER-delivering (the behind colour), 95% or more is CAPPED (the ahead
 * colour), and in between says nothing.
 */
export const UNDER_DELIVERY_BELOW = 0.8;
export const CAPPED_FROM = 0.95;

export type UtilizationBand = "under" | "capped" | "normal";

export function utilizationBand(ratio: number | null): UtilizationBand | null {
  if (ratio === null || !Number.isFinite(ratio)) return null;
  if (ratio < UNDER_DELIVERY_BELOW) return "under";
  if (ratio >= CAPPED_FROM) return "capped";
  return "normal";
}

/** Words for the band — the accessible name next to a coloured percentage. */
export const UTILIZATION_BAND_LABEL: Record<UtilizationBand, string> = {
  under: "under-delivering",
  capped: "at its budget",
  normal: "within budget",
};

/**
 * spend ÷ budget, NULL when there is nothing to divide by. A lifetime budget
 * compares the spend to DATE against the whole budget; a daily one compares
 * the summed spend against the summed budget of the same days.
 */
export function utilization(spend: number, budget: number): number | null {
  return budget > 0 ? spend / budget : null;
}

/** A setup is complete when both its level and type are set (lifetime: + end). */
export interface BudgetSetup {
  level: BudgetLevel | null;
  type: BudgetType | null;
  endDate: string | null;
}

export function isBudgetSetUp(s: BudgetSetup): boolean {
  if (s.level === null || s.type === null) return false;
  return s.type === "daily" || s.endDate !== null;
}

/**
 * The key a budget is recorded under inside one campaign: "" for the campaign
 * itself (level `campaign`), else the ad-set NAME — so Meta's `Broad (IG)` and
 * `Broad (FB)` rows share one budget.
 */
export function budgetOwnerName(level: BudgetLevel, adsetName: string): string {
  return level === "campaign" ? "" : adsetName;
}

/** 0.874 → "87%" — a budget's use is read in whole percent. */
export function wholePct(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? "—" : `${Math.round(v * 100)}%`;
}

/** Under-delivering reads in the behind colour, capped in the ahead colour. */
export function bandClass(band: UtilizationBand | null | undefined): string | undefined {
  return band === "under" ? "text-behind" : band === "capped" ? "text-ahead" : undefined;
}
