import { DATE_PRESETS, decodePreferredRange, type DateRangeValue } from "@/lib/date-presets";
import { platformEnum } from "@/lib/enums";
import type { PagePermission } from "@/lib/permissions";
import { addDays, dayCount, prevPeriod } from "@/lib/period";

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

export const REPORT_BLOCK_KINDS = [
  "figures",
  "statement",
  "table",
  "trend",
  "ranked",
  "pace",
  "cml",
  "text",
  "insight",
] as const;
export type ReportBlockKind = (typeof REPORT_BLOCK_KINDS)[number];

export const REPORT_BLOCK_LABEL: Record<ReportBlockKind, string> = {
  figures: "Figures",
  statement: "Statement",
  table: "Table",
  trend: "Chart",
  ranked: "Ranked table",
  pace: "Budget pace",
  cml: "CML",
  text: "Text",
  insight: "Insights",
};

/** What a new block of each kind is for — the add menu's second line. */
export const REPORT_BLOCK_HINT: Record<ReportBlockKind, string> = {
  figures: "Key numbers from any page, with their change",
  statement: "Numbers from any page as lines, beside plan and the period before",
  table: "One row per day, week, platform, campaign or creative, with any numbers as columns",
  trend: "One or two numbers over time, as a line, bars or split by platform",
  ranked: "Top creatives, ad sets, campaigns or products",
  pace: "The month's spend and revenue against plan",
  cml: "Clean money left, actual against planned",
  text: "Your own words",
  insight: "What the numbers mean, from your Claude or you",
};

/** A figure's money unit as its page prints it; null = not money. */
export type ReportUnit = "USD" | "SAR" | null;

/**
 * THE CATALOGUE (2026-12-31): every number a report can print, whichever page
 * it comes from. A figures block, a statement and a chart all pick from this
 * one list, so ad spend, net revenue and CML % can sit side by side. A figure
 * is still filled by its OWN page's query (`db/queries/reports.ts`).
 */
export const REPORT_SOURCES = ["ads", "budget", "store", "pricing", "plan"] as const;
export type ReportSource = (typeof REPORT_SOURCES)[number];

/** A source's page: its name, who may read it (ANY one opens it), and its module colour. */
export const REPORT_SOURCE_META: Record<
  ReportSource,
  { label: string; page: string; perms: readonly PagePermission[]; token: string }
> = {
  ads: { label: "Ads", page: "Ads", perms: ["open.overview", "open.ads"], token: "var(--m-ads)" },
  budget: { label: "Budget", page: "Budget", perms: ["open.budget_daily"], token: "var(--m-budget)" },
  store: { label: "Store", page: "Store", perms: ["open.insights"], token: "var(--m-store)" },
  pricing: { label: "Pricing", page: "Pricing", perms: ["open.price_results"], token: "var(--m-pricing)" },
  plan: { label: "Pricing plan", page: "Pricing", perms: ["open.price_results"], token: "var(--m-pricing)" },
};

/** The ten the ads pages print: the only ones a platform or product filter can cut. */
export const REPORT_AD_FIGURES = [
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
export type ReportAdFigure = (typeof REPORT_AD_FIGURES)[number];

export const REPORT_FIGURES = [
  ...REPORT_AD_FIGURES,
  "budget_plan",
  "budget_vs_plan",
  "extra_costs",
  "reserve_used",
  "orders",
  "sales",
  "aov",
  "delivery_rate",
  "net_revenue",
  "cogs_pct",
  "cml",
  "cml_pct",
  "ad_pct",
  "plan_net_revenue",
  "plan_cml",
  "plan_cml_pct",
] as const;
export type ReportFigure = (typeof REPORT_FIGURES)[number];

/** `pct` = a rate to two decimals (CTR); `share` = a share to one; `signed` = a share with its sign. */
export type FigureFormat = "money0" | "money" | "roas" | "int" | "pct" | "share" | "signed";

export interface ReportFigureMeta {
  label: string;
  format: FigureFormat;
  unit: ReportUnit;
  source: ReportSource;
  /** Lower is better, so a rise is the bad colour. */
  inverted?: boolean;
  /** Its page has it day by day: a chart can draw it. */
  daily?: boolean;
  /** A CML number: a public link that hides CML leaves it out. */
  cml?: boolean;
}

export const REPORT_FIGURE_META: Record<ReportFigure, ReportFigureMeta> = {
  spend: { label: "Spend", format: "money0", unit: "USD", source: "ads", daily: true },
  revenue: { label: "Revenue (platforms)", format: "money0", unit: "USD", source: "ads", daily: true },
  roas: { label: "ROAS", format: "roas", unit: null, source: "ads", daily: true },
  purchases: { label: "Purchases", format: "int", unit: null, source: "ads", daily: true },
  cpa: { label: "Cost per purchase", format: "money", unit: "USD", source: "ads", inverted: true, daily: true },
  ctr: { label: "CTR", format: "pct", unit: null, source: "ads", daily: true },
  cpm: { label: "CPM", format: "money", unit: "USD", source: "ads", inverted: true, daily: true },
  cpc: { label: "CPC", format: "money", unit: "USD", source: "ads", inverted: true, daily: true },
  impressions: { label: "Impressions", format: "int", unit: null, source: "ads", daily: true },
  clicks: { label: "Clicks", format: "int", unit: null, source: "ads", daily: true },
  budget_plan: { label: "Planned spend", format: "money0", unit: "USD", source: "budget", daily: true },
  budget_vs_plan: { label: "Spend against plan", format: "signed", unit: null, source: "budget" },
  extra_costs: { label: "Extra costs", format: "money0", unit: "USD", source: "budget", inverted: true, daily: true },
  reserve_used: { label: "Reserve used", format: "money0", unit: "USD", source: "budget", inverted: true },
  orders: { label: "Orders", format: "int", unit: null, source: "store", daily: true },
  sales: { label: "Sales incl. VAT", format: "money0", unit: "SAR", source: "store", daily: true },
  aov: { label: "Average order", format: "money0", unit: "SAR", source: "store", daily: true },
  delivery_rate: { label: "Delivery rate", format: "share", unit: null, source: "store" },
  net_revenue: { label: "Net revenue", format: "money0", unit: "SAR", source: "pricing", daily: true },
  cogs_pct: { label: "COGS %", format: "share", unit: null, source: "pricing", inverted: true },
  cml: { label: "CML", format: "money0", unit: "SAR", source: "pricing", daily: true, cml: true },
  cml_pct: { label: "CML %", format: "share", unit: null, source: "pricing", daily: true, cml: true },
  ad_pct: { label: "Ad spend % of net", format: "share", unit: null, source: "pricing", inverted: true },
  plan_net_revenue: { label: "Planned net revenue", format: "money0", unit: "SAR", source: "plan", daily: true },
  plan_cml: { label: "Planned CML", format: "money0", unit: "SAR", source: "plan", cml: true, daily: true },
  plan_cml_pct: { label: "Planned CML %", format: "share", unit: null, source: "plan", cml: true, daily: true },
};

/** The catalogue as its pickers list it: by source, in the catalogue's order. */
export const REPORT_FIGURE_GROUPS: ReadonlyArray<{ source: ReportSource; figures: readonly ReportFigure[] }> =
  REPORT_SOURCES.map((source) => ({
    source,
    figures: REPORT_FIGURES.filter((f) => REPORT_FIGURE_META[f].source === source),
  }));

export const figureSource = (key: ReportFigure) => REPORT_SOURCE_META[REPORT_FIGURE_META[key].source];

/** Only an ad figure can be cut by platform or product; the rest are their page's whole number. */
export const followsScope = (key: ReportFigure): boolean => REPORT_FIGURE_META[key].source === "ads";

export const scopeIsOn = (block: { platforms: readonly unknown[]; productIds: readonly unknown[] }): boolean =>
  block.platforms.length > 0 || block.productIds.length > 0;

/** Figures that add up: a day with no record is 0, a week is its days' sum, and a running total makes sense. */
export const REPORT_SUM_FIGURES: ReadonlySet<ReportFigure> = new Set<ReportFigure>([
  "spend",
  "revenue",
  "purchases",
  "impressions",
  "clicks",
  "budget_plan",
  "extra_costs",
  "orders",
  "sales",
  "net_revenue",
  "cml",
  "plan_net_revenue",
  "plan_cml",
]);

// ── The table ───────────────────────────────────────────────────────────────

/** What one row of a table is. `campaign` and `ad_set` are the UI's words for them. */
export const REPORT_TABLE_ROWS = [
  "day",
  "week",
  "month",
  "platform",
  "campaign",
  "ad_set",
  "creative",
  "product",
  "landing_page",
] as const;
export type ReportTableRows = (typeof REPORT_TABLE_ROWS)[number];
export const REPORT_TABLE_ROWS_LABEL: Record<ReportTableRows, string> = {
  day: "Day",
  week: "Week",
  month: "Month",
  platform: "Platform",
  campaign: "Campaign",
  ad_set: "Ad set",
  creative: "Creative",
  product: "Product",
  landing_page: "Landing page",
};
export const REPORT_BUCKETS = ["day", "week", "month"] as const;
export type ReportBucket = (typeof REPORT_BUCKETS)[number];
export const isTimeRows = (rows: ReportTableRows): rows is ReportBucket =>
  rows === "day" || rows === "week" || rows === "month";

/** What can stand beside a column: the comparison period's value, the change, the number's own plan. */
export const REPORT_TABLE_BESIDE = ["previous", "change_pct", "change", "plan", "vs_plan"] as const;
export type ReportTableBeside = (typeof REPORT_TABLE_BESIDE)[number];
export const REPORT_TABLE_BESIDE_LABEL: Record<ReportTableBeside, string> = {
  previous: "Period before",
  change_pct: "Change %",
  change: "Change",
  plan: "Plan",
  vs_plan: "Against plan",
};
/** The short word a table's second header row prints. */
export const REPORT_TABLE_BESIDE_HEAD: Record<ReportTableBeside, string> = {
  previous: "before",
  change_pct: "change",
  change: "change",
  plan: "plan",
  vs_plan: "vs plan",
};
export const REPORT_TABLE_COLUMNS_MAX = 12;
export const REPORT_TABLE_LIMITS = [10, 20, 50, 100] as const;
/** A table of days never runs past a year and a day. */
export const REPORT_TABLE_TIME_ROWS_MAX = 366;

/** The numbers each page has by day (a week or a month is their days together). */
const TIME_FIGURES: ReadonlySet<ReportFigure> = new Set<ReportFigure>(
  REPORT_FIGURES.filter((f) => REPORT_FIGURE_META[f].daily),
);
/** Besides the ad numbers, what has a platform: Budget's plan and its extra costs. */
const PLATFORM_FIGURES: ReadonlySet<ReportFigure> = new Set<ReportFigure>([
  ...REPORT_AD_FIGURES,
  "budget_plan",
  "extra_costs",
]);
/** The numbers whose page states a plan by day: Pricing's. */
const DAILY_PLAN_FIGURES: ReadonlySet<ReportFigure> = new Set<ReportFigure>(["net_revenue", "cml", "cml_pct"]);

/**
 * Whether a number can be a column of a table with these rows; when it cannot,
 * the reason its pill prints. Nothing is ever filled with a guess: net revenue
 * has no platform (revenue is never attributed to one), and a store product
 * is not a Library product.
 */
/** The heading a new table gets; it follows the rows until someone writes their own. */
export function tableDefaultTitle(rows: ReportTableRows): string {
  if (rows === "day") return "Day by day";
  if (rows === "week") return "Week by week";
  if (rows === "month") return "Month by month";
  return `By ${REPORT_TABLE_ROWS_LABEL[rows].toLowerCase()}`;
}

export function tableColumnBlocked(rows: ReportTableRows, figure: ReportFigure): string | null {
  if (isTimeRows(rows)) return TIME_FIGURES.has(figure) ? null : "Has no value by day";
  if (rows === "platform") return PLATFORM_FIGURES.has(figure) ? null : "Has no platform";
  return followsScope(figure)
    ? null
    : `Only ad numbers can be split by ${REPORT_TABLE_ROWS_LABEL[rows].toLowerCase()}`;
}

/** The page whose plan a chart draws beside a number; null = it has none by day. */
export function chartPlanSource(figure: ReportFigure): ReportSource | null {
  if (figure === "spend") return "budget";
  return DAILY_PLAN_FIGURES.has(figure) ? "pricing" : null;
}

/** Whether a column can show its plan: only where the number's own page states one for each row. */
export function tablePlanBlocked(rows: ReportTableRows, figure: ReportFigure): string | null {
  if (isTimeRows(rows) && DAILY_PLAN_FIGURES.has(figure)) return null;
  return isTimeRows(rows) ? "Its page states no plan for it" : "Its page states no plan by row";
}

/** What a statement can hold each line against. */
export const REPORT_STATEMENT_COLUMNS = ["plan", "vs_plan", "previous", "change"] as const;
export type ReportStatementColumn = (typeof REPORT_STATEMENT_COLUMNS)[number];
export const REPORT_STATEMENT_COLUMN_LABEL: Record<ReportStatementColumn, string> = {
  plan: "Plan",
  vs_plan: "Against plan",
  previous: "Period before",
  change: "Change",
};
export const REPORT_STATEMENT_ROWS_MAX = 16;

export const REPORT_RANK_DIMENSIONS = ["creative", "ad_set", "campaign", "product", "sold"] as const;
export type ReportRankDimension = (typeof REPORT_RANK_DIMENSIONS)[number];

export const REPORT_RANK_LABEL: Record<ReportRankDimension, string> = {
  creative: "Creatives",
  ad_set: "Ad sets",
  campaign: "Campaigns",
  product: "Products",
  sold: "Products sold",
};
/** One row's name in the table's head. */
export const REPORT_RANK_ROW_LABEL: Record<ReportRankDimension, string> = {
  creative: "Creative",
  ad_set: "Ad set",
  campaign: "Campaign",
  product: "Product",
  sold: "Product",
};

export const REPORT_RANK_METRICS = [
  "spend",
  "purchases",
  "revenue",
  "roas",
  "cpa",
  "orders",
  "net_revenue",
  "cml",
  "cml_pct",
] as const;
export type ReportRankMetric = (typeof REPORT_RANK_METRICS)[number];

const AD_RANK_METRICS = ["spend", "purchases", "revenue", "roas", "cpa"] as const;
const SOLD_RANK_METRICS = ["orders", "net_revenue", "cml", "cml_pct"] as const;

/**
 * What a row of each kind carries. A Library product: spend and purchases
 * (the product mix). A product SOLD is Pricing's own row: orders, net revenue
 * and CML, in SAR.
 */
export function rankMetricsFor(dimension: ReportRankDimension): readonly ReportRankMetric[] {
  if (dimension === "sold") return SOLD_RANK_METRICS;
  return dimension === "product" ? ["spend", "purchases"] : AD_RANK_METRICS;
}

/** The row field each ranking metric reads, its heading, and how it prints. */
export const REPORT_RANK_META: Record<
  ReportRankMetric,
  { label: string; field: keyof RankedNumbers; format: FigureFormat; unit: ReportUnit; cml?: boolean }
> = {
  spend: { label: "Spend", field: "spend", format: "money0", unit: "USD" },
  purchases: { label: "Purchases", field: "purchases", format: "int", unit: null },
  revenue: { label: "Revenue", field: "revenue", format: "money0", unit: "USD" },
  roas: { label: "ROAS", field: "roas", format: "roas", unit: null },
  cpa: { label: "Cost per purchase", field: "cpa", format: "money", unit: "USD" },
  orders: { label: "Orders", field: "orders", format: "int", unit: null },
  net_revenue: { label: "Net revenue", field: "netRevenue", format: "money0", unit: "SAR" },
  cml: { label: "CML", field: "cml", format: "money0", unit: "SAR", cml: true },
  cml_pct: { label: "CML %", field: "cmlPct", format: "share", unit: null, cml: true },
};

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

export const REPORT_COMPARES = ["previous", "last_year", "prev_month", "custom", "none"] as const;
export type ReportCompare = (typeof REPORT_COMPARES)[number];
export const REPORT_COMPARE_LABEL: Record<ReportCompare, string> = {
  previous: "The period before",
  last_year: "The same days last year",
  prev_month: "The month before",
  custom: "Other dates",
  none: "Nothing",
};

// ── The chart ───────────────────────────────────────────────────────────────

export const REPORT_CHART_LOOKS = ["area", "line", "bars", "stacked", "combo"] as const;
export type ReportChartLook = (typeof REPORT_CHART_LOOKS)[number];
export const REPORT_CHART_LOOK_LABEL: Record<ReportChartLook, string> = {
  area: "Area",
  line: "Line",
  bars: "Bars",
  stacked: "Stacked",
  combo: "Bars + line",
};
export const REPORT_CHART_SPLITS = ["none", "platform", "product", "campaign"] as const;
export type ReportChartSplit = (typeof REPORT_CHART_SPLITS)[number];
export const REPORT_CHART_SPLIT_LABEL: Record<ReportChartSplit, string> = {
  none: "None",
  platform: "Platform",
  product: "Product",
  campaign: "Campaign",
};
/** A split draws its biggest groups by spend; the rest would be noise. */
export const REPORT_CHART_SPLIT_MAX = 6;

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
export interface StatementBlock extends BlockBase {
  kind: "statement";
  /** Its lines, in the catalogue's order. */
  rows: ReportFigure[];
  columns: ReportStatementColumn[];
}
export interface TrendBlock extends BlockBase, AdsScope {
  kind: "trend";
  metric: ReportFigure;
  /** A second line, on its own axis when its unit differs. */
  metric2?: ReportFigure;
  /** How it is drawn; absent = area, as every chart was before 2026-12-31. */
  look?: ReportChartLook;
  /** One series per platform, product or campaign — an ad number alone. */
  split?: ReportChartSplit;
  /** One point per day, week or month; absent = day. */
  bucket?: ReportBucket;
  /** Each point is the sum so far. A number that adds up only. */
  running?: boolean;
  /** Leave the comparison period out of this chart. */
  hideCompare?: boolean;
  /** Draw the number's own plan: Budget's planned spend, Pricing's planned net revenue or CML. */
  showPlan?: boolean;
}
export interface TableColumn {
  figure: ReportFigure;
  beside: ReportTableBeside[];
}
export interface TableBlock extends BlockBase, AdsScope {
  kind: "table";
  rows: ReportTableRows;
  columns: TableColumn[];
  /** A last row with each number for the whole period, from its page. */
  total: boolean;
  /** A column shaded by size. */
  shade?: ReportFigure;
  /** `by` = a column, or "row" for the row's own order (the date). */
  sort: { by: ReportFigure | "row"; dir: "asc" | "desc" };
  /** How many rows, when a row is not a period. */
  limit: number;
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
  | StatementBlock
  | TableBlock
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
  /** `compare: "custom"`: the first day of the dates to compare with (as long as the period). */
  compareFrom?: string;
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
  doc: Pick<ReportDoc, "period" | "compare" | "compareFrom">,
  today: string,
): { range: DateRangeValue; prev: DateRangeValue | null } {
  const range = decodePreferredRange(doc.period, today) ?? decodePreferredRange("7", today)!;
  return { range, prev: compareRange(range, doc.compare, doc.compareFrom) };
}

/** `iso` moved back by whole months, its day kept where the month has it (Mar 31 → Feb 28). */
function monthsBack(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/**
 * The dates a period is compared with. Always AS LONG as the period, so a
 * table lines the two up row by row: the days just before, the same dates a
 * year or a month earlier, or the dates the report names.
 */
export function compareRange(range: DateRangeValue, compare: ReportCompare, compareFrom?: string): DateRangeValue | null {
  const sameLength = (from: string): DateRangeValue => ({ from, to: addDays(from, dayCount(range.from, range.to) - 1) });
  switch (compare) {
    case "previous":
      return prevPeriod(range.from, range.to);
    case "last_year":
      return sameLength(monthsBack(range.from, 12));
    case "prev_month":
      return sameLength(monthsBack(range.from, 1));
    case "custom":
      return compareFrom ? sameLength(compareFrom) : null;
    case "none":
      return null;
  }
}

/** The start of the house period (a Sunday-start week, a calendar month) a day falls in. */
export function bucketStart(iso: string, bucket: ReportBucket): string {
  if (bucket === "day") return iso;
  if (bucket === "month") return `${iso.slice(0, 7)}-01`;
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

/** A range cut into days, weeks or months — each clipped to the range, in order. */
export function bucketsOf(range: DateRangeValue, bucket: ReportBucket): Array<{ key: string; from: string; to: string }> {
  const out: Array<{ key: string; from: string; to: string }> = [];
  for (let i = 0, n = dayCount(range.from, range.to); i < n; i++) {
    const day = addDays(range.from, i);
    const key = bucketStart(day, bucket);
    const last = out.at(-1);
    if (last && last.key === key) last.to = day;
    else out.push({ key, from: day, to: day });
  }
  return out;
}

/**
 * The page a WHOLE block reads — holding ANY one of its grants opens it. A
 * block from a page closed to the viewer is withheld in the app, live and
 * saved alike; only a public link shows the whole version. Figures, a
 * statement and a chart are gated NUMBER BY NUMBER instead (`figureSource`):
 * a closed page takes its own numbers out and leaves the rest.
 */
export function blockGates(
  // `rows` is a table's row kind (a statement's `rows` is its lines, and never matches).
  block: Pick<ReportBlock, "kind"> & { dimension?: ReportRankDimension; rows?: unknown },
): {
  perms: readonly PagePermission[];
  page: string;
} | null {
  switch (block.kind) {
    case "ranked":
      if (block.dimension === "sold") return { perms: REPORT_SOURCE_META.pricing.perms, page: "Pricing" };
      return block.dimension === "ad_set" || block.dimension === "campaign"
        ? { perms: ["open.campaigns"], page: "Campaigns" }
        : { perms: ["open.ads", "open.overview"], page: "Ads" };
    case "table":
      // A table of campaigns or ad sets is the Campaigns page's list, as the ranked table is.
      return block.rows === "campaign" || block.rows === "ad_set"
        ? { perms: ["open.campaigns"], page: "Campaigns" }
        : null;
    case "pace":
      return { perms: ["open.budget_daily"], page: "Budget" };
    case "cml":
      return { perms: ["open.price_results"], page: "Pricing" };
    default:
      return null;
  }
}

/** The catalogue figures a block prints (none for the other kinds). */
export function blockFigures(block: ReportBlock): ReportFigure[] {
  if (block.kind === "figures") return block.figures;
  if (block.kind === "statement") return block.rows;
  if (block.kind === "trend") return block.metric2 ? [block.metric, block.metric2] : [block.metric];
  if (block.kind === "table") return block.columns.map((c) => c.figure);
  return [];
}

/** What a report puts in front of a reader, in the words a share link uses — CML apart, since a link can hide it. */
export const REPORT_SHOWN = ["ads", "budget", "store", "pricing", "cml"] as const;
export type ReportShown = (typeof REPORT_SHOWN)[number];

export function docShows(blocks: readonly ReportBlock[]): ReportShown[] {
  const shown = new Set<ReportShown>();
  const figure = (key: ReportFigure) => {
    const meta = REPORT_FIGURE_META[key];
    if (meta.cml) shown.add("cml");
    else shown.add(meta.source === "plan" ? "pricing" : meta.source);
  };
  for (const block of blocks) {
    blockFigures(block).forEach(figure);
    if (block.kind === "pace") shown.add("budget");
    if (block.kind === "cml") shown.add("cml");
    if (block.kind === "ranked") {
      if (block.dimension === "sold") shown.add("pricing").add("cml");
      else shown.add("ads");
    }
  }
  return REPORT_SHOWN.filter((s) => shown.has(s));
}

// ── What a block came to ────────────────────────────────────────────────────

/** Why a figure has no number: no live setup · a unit with no cost · an order with no products · ads not uploaded · its block is filtered · Budget has no plan for the dates. */
export const REPORT_FIGURE_NOTES = ["setup", "cost", "products", "ads", "filter", "plan"] as const;
export type ReportFigureNote = (typeof REPORT_FIGURE_NOTES)[number];

export interface FigureValue {
  key: ReportFigure;
  value: number | null;
  previous: number | null;
  /** Its page's own plan for the same dates, where the page has one. */
  plan?: number | null;
  /** The page it comes from is closed to the reader: its name. */
  closed?: string;
  note?: ReportFigureNote;
}
export interface TrendPoint {
  date: string;
  value: number | null;
  /** The same day of the period before, by position. */
  previous: number | null;
  /** The second line's value that day. */
  second?: number | null;
  /** The number's own plan for the point, where the chart asks for it. */
  plan?: number | null;
  /** A week or a month: its last day (`date` is its first). */
  to?: string;
  /** A split chart: each series' value, by its key. */
  split?: Record<string, number | null>;
}
/** One number of a table row: its value, and what its column asked to stand beside it. */
export interface TableCell {
  value: number | null;
  /** The same row of the comparison period (by position for a period row, by name otherwise). */
  previous?: number | null;
  plan?: number | null;
}
export interface TableResultColumn {
  figure: ReportFigure;
  /** The page it comes from is closed to the reader: its name. */
  closed?: string;
  note?: ReportFigureNote;
}
export interface TableResultRow {
  /** A period row: its first day. Otherwise the thing's id. */
  key: string;
  /** A period row: `FROM..TO`. Otherwise its name. */
  label: string;
  /** One per column, in the columns' order. */
  cells: TableCell[];
}
/** A split chart's series. */
export interface TrendSeriesKey {
  key: string;
  label: string;
}
/** What a table row can carry; which of it a row has depends on what is ranked. */
export interface RankedNumbers {
  spend: number | null;
  purchases: number | null;
  revenue: number | null;
  roas: number | null;
  cpa: number | null;
  /** A product sold (Pricing's row), SAR. */
  orders?: number | null;
  netRevenue?: number | null;
  cml?: number | null;
  cmlPct?: number | null;
}
export interface RankedRow extends RankedNumbers {
  key: string;
  name: string;
  thumbnailUrl: string | null;
  /** The ad set's platform, where the row is one. */
  platform: Platform | null;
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
  | { kind: "statement"; rows: FigureValue[] }
  | { kind: "trend"; metric: ReportFigure; metric2?: ReportFigure; points: TrendPoint[]; series?: TrendSeriesKey[] }
  | {
      kind: "table";
      columns: TableResultColumn[];
      rows: TableResultRow[];
      /** The whole period, each number from its own page; null when the block has no total row. */
      total: TableCell[] | null;
      /** Rows left out by the block's limit. */
      more: number;
    }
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
    case "statement":
      return {
        id,
        kind,
        title: "The period in money",
        rows: ["spend", "orders", "net_revenue", "cogs_pct", "cml", "cml_pct"],
        columns: ["plan", "vs_plan", "previous"],
      };
    case "table":
      return {
        id,
        kind,
        title: tableDefaultTitle("day"),
        rows: "day",
        columns: [
          { figure: "spend", beside: ["previous", "change_pct"] },
          { figure: "purchases", beside: ["change_pct"] },
          { figure: "roas", beside: [] },
        ],
        total: true,
        sort: { by: "row", dir: "asc" },
        limit: 20,
        ...scope(),
      };
    case "trend":
      // No heading of its own: the chart names itself from its settings ("Spend by week").
      return { id, kind, title: "", metric: "spend", ...scope() };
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
