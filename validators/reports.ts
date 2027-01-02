import { z } from "zod";
import { DATE_PRESETS, explicitRange } from "@/lib/date-presets";
import { platformEnum } from "@/lib/enums";
import {
  REPORT_BLOCKS_MAX,
  REPORT_BUCKETS,
  REPORT_CHART_LOOKS,
  REPORT_CHART_SPLITS,
  REPORT_COMPARES,
  REPORT_CURRENCIES,
  REPORT_FIGURES,
  REPORT_FIGURE_META,
  REPORT_FIGURE_NOTES,
  REPORT_HIGHLIGHTS,
  REPORT_NAME_MAX,
  REPORT_RANK_DIMENSIONS,
  REPORT_RANK_LIMITS,
  REPORT_RANK_METRICS,
  REPORT_STATEMENT_COLUMNS,
  REPORT_STATEMENT_ROWS_MAX,
  REPORT_SUM_FIGURES,
  REPORT_TABLE_BESIDE,
  REPORT_TABLE_COLUMNS_MAX,
  REPORT_TABLE_LIMITS,
  REPORT_TABLE_ROWS,
  chartPlanSource,
  followsScope,
  rankMetricsFor,
  tableColumnBlocked,
  tablePlanBlocked,
  REPORT_TEMPLATES,
  REPORT_TEXT_MAX,
  REPORT_THEMES,
  REPORT_TITLE_MAX,
  REPORT_VERSION_LABEL_MAX,
  type ReportDoc,
  type ReportSnapshot,
} from "@/lib/reports";

/**
 * The Reports gate: ONE schema for a report's document, used when it is saved
 * AND when a stored row is read back, so the two can never disagree about
 * what a report looks like (docs/decisions/reports.md).
 */

const id = z.string().uuid();
const title = z.string().max(REPORT_TITLE_MAX).default("");
const scope = {
  platforms: z.array(z.enum(platformEnum)).max(platformEnum.length).default([]),
  productIds: z.array(z.string().uuid()).max(200).default([]),
};
const figure = z.enum(REPORT_FIGURES);
/** A chart draws only what its page has day by day. */
const daily = figure.refine((f) => REPORT_FIGURE_META[f].daily === true, "That number has no daily series.");
const distinct = <T,>(items: T[]) => new Set(items).size === items.length;

const blockSchema = z.discriminatedUnion("kind", [
  z.object({ id, kind: z.literal("figures"), title, figures: z.array(figure).min(1).max(REPORT_FIGURES.length), ...scope }),
  z.object({
    id,
    kind: z.literal("statement"),
    title,
    rows: z.array(figure).min(1).max(REPORT_STATEMENT_ROWS_MAX).refine(distinct, "A line is listed twice."),
    columns: z.array(z.enum(REPORT_STATEMENT_COLUMNS)).max(REPORT_STATEMENT_COLUMNS.length).refine(distinct).default([]),
  }),
  z.object({
    id,
    kind: z.literal("table"),
    title,
    rows: z.enum(REPORT_TABLE_ROWS),
    columns: z
      .array(
        z.object({
          figure,
          beside: z.array(z.enum(REPORT_TABLE_BESIDE)).max(REPORT_TABLE_BESIDE.length).refine(distinct).default([]),
        }),
      )
      .min(1)
      .max(REPORT_TABLE_COLUMNS_MAX)
      .refine((cols) => distinct(cols.map((c) => c.figure)), "A column is listed twice."),
    total: z.boolean().default(true),
    shade: figure.optional(),
    sort: z
      .object({ by: z.union([figure, z.literal("row")]), dir: z.enum(["asc", "desc"]) })
      .default({ by: "row", dir: "asc" }),
    limit: z
      .number()
      .int()
      .refine((n) => (REPORT_TABLE_LIMITS as readonly number[]).includes(n))
      .default(20),
    ...scope,
  }),
  z.object({
    id,
    kind: z.literal("trend"),
    title,
    metric: daily,
    metric2: daily.optional(),
    look: z.enum(REPORT_CHART_LOOKS).optional(),
    split: z.enum(REPORT_CHART_SPLITS).optional(),
    bucket: z.enum(REPORT_BUCKETS).optional(),
    running: z.boolean().optional(),
    hideCompare: z.boolean().optional(),
    showPlan: z.boolean().optional(),
    ...scope,
  }),
  z.object({
    id,
    kind: z.literal("ranked"),
    title,
    dimension: z.enum(REPORT_RANK_DIMENSIONS),
    metric: z.enum(REPORT_RANK_METRICS),
    limit: z
      .number()
      .int()
      .refine((n) => (REPORT_RANK_LIMITS as readonly number[]).includes(n)),
    ...scope,
  }),
  z.object({ id, kind: z.literal("pace"), title }),
  z.object({ id, kind: z.literal("cml"), title }),
  z.object({ id, kind: z.literal("text"), title, body: z.string().max(REPORT_TEXT_MAX).default("") }),
  z.object({ id, kind: z.literal("insight"), title, body: z.string().max(REPORT_TEXT_MAX).default("") }),
]);

type Block = z.infer<typeof blockSchema>;

/** A table holds only what its rows can carry — the rule the editor greys by, enforced. */
function tableIsSound(b: Block): boolean {
  if (b.kind !== "table") return true;
  const figures = new Set(b.columns.map((c) => c.figure));
  return (
    b.columns.every(
      (c) =>
        tableColumnBlocked(b.rows, c.figure) === null &&
        c.beside.every((x) => (x !== "plan" && x !== "vs_plan") || tablePlanBlocked(b.rows, c.figure) === null),
    ) &&
    (b.shade === undefined || figures.has(b.shade)) &&
    (b.sort.by === "row" || figures.has(b.sort.by))
  );
}

/** A chart's options that depend on each other. */
function chartIsSound(b: Block): boolean {
  if (b.kind !== "trend") return true;
  const split = b.split !== undefined && b.split !== "none";
  if (split && (b.metric2 !== undefined || !followsScope(b.metric))) return false;
  if (b.look === "stacked" && (!split || !REPORT_SUM_FIGURES.has(b.metric))) return false;
  if (b.look === "combo" && b.metric2 === undefined) return false;
  if (b.showPlan && (split || chartPlanSource(b.metric) === null)) return false;
  if (b.running && (!REPORT_SUM_FIGURES.has(b.metric) || (b.metric2 !== undefined && !REPORT_SUM_FIGURES.has(b.metric2)))) {
    return false;
  }
  return true;
}

const isoDay = z.string().refine((raw) => explicitRange(raw, raw) !== null, "Pick a date.");

/** A preset key the picker knows, or `custom:FROM..TO` with two real dates in order. */
const period = z.string().refine((raw) => {
  if (raw.startsWith("custom:")) {
    const [from, to] = raw.slice("custom:".length).split("..");
    return explicitRange(from, to) !== null;
  }
  return raw !== "lifetime" && DATE_PRESETS.some((p) => p.key === raw);
}, "Pick a period.");

export const reportDocSchema = z.object({
  period,
  compare: z.enum(REPORT_COMPARES).default("previous"),
  compareFrom: isoDay.optional(),
  includeExcluded: z.boolean().default(true),
  currency: z.enum(REPORT_CURRENCIES).default("page"),
  theme: z.enum(REPORT_THEMES).default("plain"),
  highlight: z.enum(REPORT_HIGHLIGHTS).default("teal"),
  blocks: z
    .array(blockSchema)
    .max(REPORT_BLOCKS_MAX)
    .refine((blocks) => new Set(blocks.map((b) => b.id)).size === blocks.length, "Two blocks share an id.")
    .refine(
      (blocks) => blocks.every((b) => b.kind !== "ranked" || rankMetricsFor(b.dimension).includes(b.metric)),
      "That table can't be ranked by that number.",
    )
    .refine((blocks) => blocks.every((b) => b.kind !== "trend" || b.metric2 !== b.metric), "A chart's two lines are the same number.")
    .refine((blocks) => blocks.every(tableIsSound), "That table has a column its rows can't carry.")
    .refine((blocks) => blocks.every(chartIsSound), "That chart can't be drawn that way."),
});

// Pinned to the TS type the browser imports: a field added to one and not the
// other fails to compile here.
const _docCheck: z.ZodType<ReportDoc, z.ZodTypeDef, unknown> = reportDocSchema;
void _docCheck;

const num = z.number().finite().nullable();
const range = z.object({ from: z.string(), to: z.string() });
const paceSide = z.object({
  plan: z.number().finite(),
  planToDate: z.number().finite(),
  actual: z.number().finite(),
  deviation: num,
  through: z.string().nullable(),
});
const rankedRow = z.object({
  key: z.string(),
  name: z.string(),
  thumbnailUrl: z.string().nullable(),
  platform: z.enum(platformEnum).nullable(),
  spend: num,
  purchases: num,
  revenue: num,
  roas: num,
  cpa: num,
  orders: num.optional(),
  netRevenue: num.optional(),
  cml: num.optional(),
  cmlPct: num.optional(),
});
const tableCell = z.object({ value: num, previous: num.optional(), plan: num.optional() });
const figureValue = z.object({
  key: figure,
  value: num,
  previous: num,
  plan: num.optional(),
  closed: z.string().optional(),
  note: z.enum(REPORT_FIGURE_NOTES).optional(),
});
const blockResult = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("figures"), figures: z.array(figureValue) }),
  z.object({ kind: z.literal("statement"), rows: z.array(figureValue) }),
  z.object({
    kind: z.literal("trend"),
    metric: figure,
    metric2: figure.optional(),
    points: z.array(
      z.object({
        date: z.string(),
        value: num,
        previous: num,
        second: num.optional(),
        plan: num.optional(),
        to: z.string().optional(),
        split: z.record(num).optional(),
      }),
    ),
    series: z.array(z.object({ key: z.string(), label: z.string() })).optional(),
  }),
  z.object({
    kind: z.literal("table"),
    columns: z.array(
      z.object({ figure, closed: z.string().optional(), note: z.enum(REPORT_FIGURE_NOTES).optional() }),
    ),
    rows: z.array(z.object({ key: z.string(), label: z.string(), cells: z.array(tableCell) })),
    total: z.array(tableCell).nullable(),
    more: z.number().int().min(0),
  }),
  z.object({ kind: z.literal("ranked"), rows: z.array(rankedRow) }),
  z.object({
    kind: z.literal("pace"),
    month: z.string(),
    spend: paceSide,
    revenue: paceSide,
    roas: num,
    planned: z.boolean(),
  }),
  z.object({
    kind: z.literal("cml"),
    setup: z.boolean(),
    pct: num,
    planPct: num,
    prevPct: num,
    sar: num,
    netRevenueSar: num,
    withheld: z.enum(["cost", "products", "ads"]).nullable(),
  }),
  z.object({ kind: z.literal("words") }),
  z.object({ kind: z.literal("withheld"), page: z.string() }),
  z.object({ kind: z.literal("hidden") }),
]);

/** A saved version, validated when it is frozen AND when it is read back. */
export const reportSnapshotSchema = z.object({
  name: z.string(),
  doc: reportDocSchema,
  results: z.object({
    range,
    prev: range.nullable(),
    rate: z.number().finite().positive(),
    blocks: z.record(blockResult),
  }),
});
const _snapCheck: z.ZodType<ReportSnapshot, z.ZodTypeDef, unknown> = reportSnapshotSchema;
void _snapCheck;

const name = z.string().trim().min(1, "Give it a name.").max(REPORT_NAME_MAX);

export const createReportSchema = z.object({
  name: z.string().trim().max(REPORT_NAME_MAX).default(""),
  template: z.enum(REPORT_TEMPLATES),
  /** The period picked in the start dialog; absent = the template's own. */
  period: period.optional(),
});

export const saveReportSchema = z.object({
  id,
  /** The revision the editor's copy was based on. */
  revision: z.number().int().min(1),
  name,
  data: reportDocSchema,
  /** Send the refreshed numbers back (a change that moves them). */
  refill: z.boolean().default(false),
});

export const reportIdSchema = z.object({ id });

export const saveReportVersionSchema = z.object({
  reportId: id,
  /** Empty → the server names it after the period ("Dec 18 – Dec 24"). */
  label: z.string().trim().max(REPORT_VERSION_LABEL_MAX).default(""),
});

/** One table of a report, as a file: the live report's, or a saved version's. */
export const exportReportTableSchema = z.object({ reportId: id, versionId: id.optional(), blockId: id });

export const reportVersionIdSchema = z.object({ reportId: id, versionId: id });

/** Days until the link ends: one of the offered spans, or null for no end. */
const expiry = z.union([z.literal(7), z.literal(30), z.literal(90), z.null()]);

export const createReportLinkSchema = z.object({
  reportId: id,
  versionId: id,
  days: expiry,
  hideCml: z.boolean().default(false),
});

export const updateReportLinkSchema = z.object({
  reportId: id,
  linkId: id,
  enabled: z.boolean().optional(),
  /** Counted from now. Absent = leave the end as it is. */
  days: expiry.optional(),
  hideCml: z.boolean().optional(),
});

export const reportLinkIdSchema = z.object({ reportId: id, linkId: id });

/** A public link's token: 32 random bytes, base64url. */
export const reportTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** `?v=` on a report's page: the saved version to open. */
export const reportPageParamsSchema = z.object({
  v: z.string().uuid().optional().catch(undefined),
});

/** `?new=1` on the list: open the start dialog (the palette's "New report"). */
export const reportsListParamsSchema = z.object({
  new: z.literal("1").optional().catch(undefined),
});
