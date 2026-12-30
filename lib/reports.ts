import { DATE_PRESETS, decodePreferredRange, type DateRangeValue } from "@/lib/date-presets";
import { platformEnum } from "@/lib/enums";
import type { PagePermission } from "@/lib/permissions";
import { prevPeriod } from "@/lib/period";

/**
 * REPORTS (2026-12-30) — the document a report IS, in a module the browser
 * can import (no zod, no schema). The Zod gate that mirrors it is
 * `validators/reports.ts`; the two are pinned to each other there.
 *
 * A REPORT is a recipe: a relative period, a comparison and a list of blocks.
 * It holds no number — every open refills it from what the other pages
 * compute (`db/queries/reports.ts`). A VERSION is that recipe plus the numbers
 * it produced, frozen whole.
 */

type Platform = (typeof platformEnum)[number];

export const REPORT_NAME_MAX = 120;
export const REPORT_BLOCKS_MAX = 40;
export const REPORT_TITLE_MAX = 120;
export const REPORT_TEXT_MAX = 8000;
export const REPORT_VERSION_LABEL_MAX = 80;

export const REPORT_BLOCK_KINDS = ["figures", "trend", "ranked", "pace", "cml", "text", "insight"] as const;
export type ReportBlockKind = (typeof REPORT_BLOCK_KINDS)[number];

export const REPORT_BLOCK_LABEL: Record<ReportBlockKind, string> = {
  figures: "Figures",
  trend: "Trend",
  ranked: "Ranked table",
  pace: "Budget pace",
  cml: "CML",
  text: "Text",
  insight: "Insights",
};

/** What a new block of each kind is for — the add menu's second line. */
export const REPORT_BLOCK_HINT: Record<ReportBlockKind, string> = {
  figures: "Key numbers with their change",
  trend: "One metric by day",
  ranked: "Top creatives, ad sets, campaigns or products",
  pace: "The month's spend and revenue against plan",
  cml: "Clean money left, actual against planned",
  text: "Your own words",
  insight: "What the numbers mean, from your Claude or you",
};

/** A figure's money unit as its page prints it; null = not money. */
export type ReportUnit = "USD" | "SAR" | null;

export const REPORT_FIGURES = [
  "spend",
  "revenue",
  "roas",
  "purchases",
  "cpa",
  "ctr",
  "cpm",
  "cpc",
  "impressions",
  "clicks",
] as const;
export type ReportFigure = (typeof REPORT_FIGURES)[number];

export type FigureFormat = "money0" | "money" | "roas" | "int" | "pct";

/**
 * The figures a report can print. All come off the ads pages (platform
 * reported, USD). `inverted`: lower is better, so a rise is the bad colour.
 */
export const REPORT_FIGURE_META: Record<
  ReportFigure,
  { label: string; format: FigureFormat; unit: ReportUnit; inverted?: boolean }
> = {
  spend: { label: "Spend", format: "money0", unit: "USD" },
  revenue: { label: "Revenue", format: "money0", unit: "USD" },
  roas: { label: "ROAS", format: "roas", unit: null },
  purchases: { label: "Purchases", format: "int", unit: null },
  cpa: { label: "Cost per purchase", format: "money", unit: "USD", inverted: true },
  ctr: { label: "CTR", format: "pct", unit: null },
  cpm: { label: "CPM", format: "money", unit: "USD", inverted: true },
  cpc: { label: "CPC", format: "money", unit: "USD", inverted: true },
  impressions: { label: "Impressions", format: "int", unit: null },
  clicks: { label: "Clicks", format: "int", unit: null },
};

export const REPORT_RANK_DIMENSIONS = ["creative", "ad_set", "campaign", "product"] as const;
export type ReportRankDimension = (typeof REPORT_RANK_DIMENSIONS)[number];

export const REPORT_RANK_LABEL: Record<ReportRankDimension, string> = {
  creative: "Creatives",
  ad_set: "Ad sets",
  campaign: "Campaigns",
  product: "Products",
};

export const REPORT_RANK_METRICS = ["spend", "purchases", "revenue", "roas", "cpa"] as const;
export type ReportRankMetric = (typeof REPORT_RANK_METRICS)[number];

/** A product's row carries spend and purchases only (the product mix). */
export function rankMetricsFor(dimension: ReportRankDimension): readonly ReportRankMetric[] {
  return dimension === "product" ? ["spend", "purchases"] : REPORT_RANK_METRICS;
}

export const REPORT_RANK_LIMITS = [5, 10, 20] as const;

export const REPORT_THEMES = ["plain", "soft", "ink"] as const;
export type ReportTheme = (typeof REPORT_THEMES)[number];
export const REPORT_THEME_LABEL: Record<ReportTheme, string> = { plain: "Plain", soft: "Soft", ink: "Ink" };

/** The highlight: a chart-series token each, so it re-tunes per theme. */
export const REPORT_HIGHLIGHTS = ["teal", "violet", "blue", "orange", "green", "pink"] as const;
export type ReportHighlight = (typeof REPORT_HIGHLIGHTS)[number];
export const REPORT_HIGHLIGHT_META: Record<ReportHighlight, { label: string; token: string }> = {
  teal: { label: "Teal", token: "var(--m-reports)" },
  violet: { label: "Violet", token: "var(--series-1)" },
  blue: { label: "Blue", token: "var(--m-budget)" },
  orange: { label: "Orange", token: "var(--series-4)" },
  green: { label: "Green", token: "var(--series-3)" },
  pink: { label: "Pink", token: "var(--series-5)" },
};

/**
 * One choice per report (user decision, 2026-12-30): each block in the unit
 * its page prints, or everything in one currency at the brand's one rate.
 */
export const REPORT_CURRENCIES = ["page", "USD", "SAR"] as const;
export type ReportCurrency = (typeof REPORT_CURRENCIES)[number];
export const REPORT_CURRENCY_LABEL: Record<ReportCurrency, string> = {
  page: "As each page prints",
  USD: "All in USD",
  SAR: "All in SAR",
};

export const REPORT_COMPARES = ["previous", "none"] as const;
export type ReportCompare = (typeof REPORT_COMPARES)[number];

interface BlockBase {
  id: string;
  /** Its heading; empty = none. */
  title: string;
}
interface AdsScope {
  /** Empty = every platform. */
  platforms: Platform[];
  /** Empty = every product. */
  productIds: string[];
}
export interface FiguresBlock extends BlockBase, AdsScope {
  kind: "figures";
  figures: ReportFigure[];
}
export interface TrendBlock extends BlockBase, AdsScope {
  kind: "trend";
  metric: ReportFigure;
}
export interface RankedBlock extends BlockBase, AdsScope {
  kind: "ranked";
  dimension: ReportRankDimension;
  metric: ReportRankMetric;
  limit: number;
}
export interface PaceBlock extends BlockBase {
  kind: "pace";
}
export interface CmlBlock extends BlockBase {
  kind: "cml";
}
export interface TextBlock extends BlockBase {
  kind: "text";
  body: string;
}
export interface InsightBlock extends BlockBase {
  kind: "insight";
  body: string;
}
export type ReportBlock =
  | FiguresBlock
  | TrendBlock
  | RankedBlock
  | PaceBlock
  | CmlBlock
  | TextBlock
  | InsightBlock;

export interface ReportDoc {
  /**
   * The period, in the date picker's own stored form: a preset key ("7",
   * "this-month" — ROLLING, it refills on every open) or `custom:FROM..TO`.
   */
  period: string;
  compare: ReportCompare;
  /** Saved in the report, never read from the viewer's own toggle. */
  includeExcluded: boolean;
  currency: ReportCurrency;
  theme: ReportTheme;
  highlight: ReportHighlight;
  blocks: ReportBlock[];
}

/** A report's period no longer refills once its dates are fixed. */
export function periodIsFixed(period: string): boolean {
  return period.startsWith("custom:");
}

/** The presets a report offers — the date picker's, minus Lifetime (no period before it). */
export const REPORT_PRESETS = DATE_PRESETS.filter((p) => p.key !== "lifetime");

export function periodLabel(period: string): string {
  if (periodIsFixed(period)) return "Fixed dates";
  return DATE_PRESETS.find((p) => p.key === period)?.label ?? "Last 7 days";
}

/** The dates a report's period means on `today`, and the period before. */
export function resolveReportRange(
  doc: Pick<ReportDoc, "period" | "compare">,
  today: string,
): { range: DateRangeValue; prev: DateRangeValue | null } {
  const range = decodePreferredRange(doc.period, today) ?? decodePreferredRange("7", today)!;
  return { range, prev: doc.compare === "previous" ? prevPeriod(range.from, range.to) : null };
}

/**
 * The page each kind of block reads — holding ANY one opens the block. A
 * block from a page closed to the viewer is withheld in the app, live and
 * saved alike; only a public link shows the whole version.
 */
export function blockGates(block: Pick<ReportBlock, "kind"> & { dimension?: ReportRankDimension }): {
  perms: readonly PagePermission[];
  page: string;
} | null {
  switch (block.kind) {
    case "figures":
    case "trend":
      return { perms: ["open.overview", "open.ads"], page: "Ads" };
    case "ranked":
      return block.dimension === "ad_set" || block.dimension === "campaign"
        ? { perms: ["open.campaigns"], page: "Campaigns" }
        : { perms: ["open.ads", "open.overview"], page: "Ads" };
    case "pace":
      return { perms: ["open.budget_daily"], page: "Budget" };
    case "cml":
      return { perms: ["open.price_results"], page: "Pricing" };
    default:
      return null;
  }
}

// ── What a block came to ────────────────────────────────────────────────────

export interface FigureValue {
  key: ReportFigure;
  value: number | null;
  previous: number | null;
}
export interface TrendPoint {
  date: string;
  value: number | null;
  /** The same day of the period before, by position. */
  previous: number | null;
}
export interface RankedRow {
  key: string;
  name: string;
  thumbnailUrl: string | null;
  /** The ad set's platform, where the row is one. */
  platform: Platform | null;
  spend: number | null;
  purchases: number | null;
  revenue: number | null;
  roas: number | null;
  cpa: number | null;
}
export interface PaceSide {
  plan: number;
  planToDate: number;
  actual: number;
  deviation: number | null;
  /** The last day the comparison covers. */
  through: string | null;
}
export type BlockResult =
  | { kind: "figures"; figures: FigureValue[] }
  | { kind: "trend"; metric: ReportFigure; points: TrendPoint[] }
  | { kind: "ranked"; rows: RankedRow[] }
  | { kind: "pace"; month: string; spend: PaceSide; revenue: PaceSide; roas: number | null; planned: boolean }
  | {
      kind: "cml";
      /** No live Pricing setup: there is nothing to compare. */
      setup: boolean;
      pct: number | null;
      planPct: number | null;
      prevPct: number | null;
      sar: number | null;
      netRevenueSar: number | null;
      withheld: "cost" | "products" | "ads" | null;
    }
  | { kind: "words" }
  /** Its page is closed to the person looking. */
  | { kind: "withheld"; page: string }
  /** A public link that hides CML. */
  | { kind: "hidden" };

export interface ReportResults {
  range: DateRangeValue;
  prev: DateRangeValue | null;
  /** The brand's USD→SAR rate the money was converted at. */
  rate: number;
  blocks: Record<string, BlockResult>;
}

/** What a saved version holds: the recipe and the numbers it produced. */
export interface ReportSnapshot {
  name: string;
  doc: ReportDoc;
  results: ReportResults;
}

// ── Money ───────────────────────────────────────────────────────────────────

/** A money figure in the report's chosen currency. */
export function inReportCurrency(
  value: number | null,
  unit: Exclude<ReportUnit, null>,
  currency: ReportCurrency,
  rate: number,
): { value: number | null; unit: "USD" | "SAR" } {
  const target = currency === "page" ? unit : currency;
  if (value == null || target === unit) return { value, unit: target };
  return { value: unit === "USD" ? value * rate : rate > 0 ? value / rate : null, unit: target };
}

// ── Building a document ─────────────────────────────────────────────────────

export function newBlockId(): string {
  return crypto.randomUUID();
}

const scope = (): AdsScope => ({ platforms: [], productIds: [] });

export function newBlock(kind: ReportBlockKind): ReportBlock {
  const id = newBlockId();
  switch (kind) {
    case "figures":
      return { id, kind, title: "Key figures", figures: ["spend", "revenue", "roas", "purchases"], ...scope() };
    case "trend":
      return { id, kind, title: "Spend by day", metric: "spend", ...scope() };
    case "ranked":
      return { id, kind, title: "Top creatives", dimension: "creative", metric: "spend", limit: 5, ...scope() };
    case "pace":
      return { id, kind, title: "Budget pace" };
    case "cml":
      return { id, kind, title: "CML" };
    case "text":
      return { id, kind, title: "", body: "" };
    case "insight":
      return { id, kind, title: "Insights", body: "" };
  }
}

const base = (period: string): Omit<ReportDoc, "blocks"> => ({
  period,
  compare: "previous",
  // Counted by default (user decision, 2026-12-30); the report can leave them out.
  includeExcluded: true,
  currency: "page",
  theme: "plain",
  highlight: "teal",
});

export const REPORT_TEMPLATES = ["weekly", "monthly", "creative", "blank"] as const;
export type ReportTemplate = (typeof REPORT_TEMPLATES)[number];

export const REPORT_TEMPLATE_META: Record<ReportTemplate, { name: string; period: string; hint: string }> = {
  weekly: { name: "Weekly performance", period: "7", hint: "Last 7 days against the 7 before" },
  monthly: { name: "Monthly budget", period: "this-month", hint: "This month against last month" },
  creative: { name: "Creative review", period: "30", hint: "Last 30 days against the 30 before" },
  blank: { name: "Untitled report", period: "7", hint: "Start empty and add what you need" },
};

const titled = <B extends ReportBlock>(block: B, patch: Partial<B>): B => ({ ...block, ...patch });

export function templateDoc(template: ReportTemplate): ReportDoc {
  const head = base(REPORT_TEMPLATE_META[template].period);
  switch (template) {
    case "weekly":
      return {
        ...head,
        blocks: [
          titled(newBlock("figures") as FiguresBlock, {
            figures: ["spend", "revenue", "roas", "purchases", "cpa", "ctr"],
          }),
          newBlock("trend"),
          titled(newBlock("text") as TextBlock, { title: "What happened" }),
          newBlock("ranked"),
          newBlock("pace"),
          newBlock("cml"),
          newBlock("insight"),
        ],
      };
    case "monthly":
      return {
        ...head,
        blocks: [
          newBlock("pace"),
          titled(newBlock("figures") as FiguresBlock, { figures: ["spend", "revenue", "roas", "purchases"] }),
          newBlock("trend"),
          titled(newBlock("ranked") as RankedBlock, { title: "Campaigns by spend", dimension: "campaign", limit: 10 }),
          newBlock("cml"),
          titled(newBlock("text") as TextBlock, { title: "Notes" }),
        ],
      };
    case "creative":
      return {
        ...head,
        blocks: [
          titled(newBlock("figures") as FiguresBlock, { figures: ["spend", "purchases", "cpa", "ctr"] }),
          titled(newBlock("ranked") as RankedBlock, { title: "Top creatives by spend", limit: 10 }),
          titled(newBlock("ranked") as RankedBlock, { title: "Best cost per purchase", metric: "cpa", limit: 10 }),
          titled(newBlock("trend") as TrendBlock, { title: "Cost per purchase by day", metric: "cpa" }),
          newBlock("insight"),
        ],
      };
    case "blank":
      return { ...head, blocks: [] };
  }
}

/** Which platforms a block may name — the stored set, never a hand list. */
export const REPORT_PLATFORMS: readonly Platform[] = platformEnum;

// ── Links ───────────────────────────────────────────────────────────────────

/** Days until a new link ends; null = no end. 30 is the default. */
export const REPORT_LINK_EXPIRIES = [7, 30, 90, null] as const;
export const REPORT_LINK_DEFAULT_DAYS = 30;

export type ReportLinkState = "on" | "off" | "ended";

export function linkState(link: { enabled: boolean; expiresAt: Date | string | null }, now: Date): ReportLinkState {
  if (!link.enabled) return "off";
  if (link.expiresAt && new Date(link.expiresAt).getTime() <= now.getTime()) return "ended";
  return "on";
}

/** The request a person copies to their own Claude (the app calls no AI). */
export function insightRequest(reportName: string, brandName: string, versionLabel: string | null): string {
  const which = versionLabel ? `version "${versionLabel}" of the report` : "the report";
  return (
    `Read ${which} "${reportName}" for ${brandName} in Wizard (get_report), with its numbers and the period before. ` +
    `Write 3 to 5 short insights: what changed, the likely reason, and what to do next. ` +
    `Plain sentences, each starting with "- ", numbers included.`
  );
}
