import { randomBytes } from "node:crypto";
import { cache } from "react";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts, reportLinks, reportVersions, reports, users } from "@/db/schema";
import { brandUsdToSar } from "@/db/queries/fx";
import { homeBudget } from "@/db/queries/home";
import {
  creativeLeaderboard,
  kpis,
  kpisBy,
  metricBreakdown,
  productMix,
  type KpiDimension,
  type KpiFilters,
  type Kpis,
} from "@/db/queries/performance";
import { pricingResults } from "@/db/queries/price-structure-actual";
import { storeInsightsDaily, storeInsightsKpis, type StoreInsightsKpis } from "@/db/queries/store-insights";
import { TOTAL_SERIES_KEY, monthEndIso, monthStartIso, platformSeriesKey } from "@/lib/budget";
import type { DateRangeValue } from "@/lib/date-presets";
import { addDays, dayCount } from "@/lib/period";
import type { Permission } from "@/lib/permissions";
import { aov, deliveryRate } from "@/lib/store-insights";
import {
  REPORT_CHART_SPLIT_MAX,
  REPORT_FIGURE_META,
  REPORT_RANK_META,
  REPORT_SUM_FIGURES,
  REPORT_TABLE_TIME_ROWS_MAX,
  blockGates,
  bucketsOf,
  chartPlanSource,
  isTimeRows,
  docShows,
  figureSource,
  scopeIsOn,
  resolveReportRange,
  type BlockResult,
  type FigureValue,
  type PaceSide,
  type RankedBlock,
  type RankedRow,
  type ReportBlock,
  type ReportDoc,
  type ReportAdFigure,
  type ReportBucket,
  type ReportFigure,
  type ReportFigureNote,
  type ReportShown,
  type ReportResults,
  type ReportSnapshot,
  type ReportTableRows,
  type TableBlock,
  type TableCell,
  type TableResultColumn,
  type TableResultRow,
  type TrendBlock,
  type TrendPoint,
  type TrendSeriesKey,
} from "@/lib/reports";
import { reportDocSchema, reportSnapshotSchema } from "@/validators/reports";

/**
 * Reports — the query layer (docs/decisions/reports.md). Storage functions
 * take the brand (`acct`) as an argument and scope every statement to it.
 *
 * `computeReport` is the ONE place a report's numbers come from, and it owns
 * no formula: each block calls the function its source page calls. Those
 * functions read the ACTIVE brand, so it runs under the brand's tenant — a
 * signed-in page, or `runWithTenant` in the MCP.
 */

type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

// ── Reports ─────────────────────────────────────────────────────────────────

export interface ReportSummary {
  id: string;
  name: string;
  revision: number;
  /** The period's stored form (a preset key or `custom:FROM..TO`). */
  period: string;
  blocks: number;
  createdAt: string;
  updatedAt: string;
  updatedById: string | null;
  updatedByName: string | null;
  updatedByAvatar: string | null;
  versions: number;
  latestVersion: { id: string; number: number; label: string; createdAt: string } | null;
  /** Links that are on and have not ended. */
  liveLinks: number;
}

export interface ReportRow {
  id: string;
  name: string;
  revision: number;
  data: ReportDoc;
  createdAt: string;
  updatedAt: string;
}

type RawReport = typeof reports.$inferSelect;

/** Parse a stored row; null (and a log line) when the document fails the schema. */
function rowOf(r: RawReport): ReportRow | null {
  const parsed = reportDocSchema.safeParse(r.data);
  if (!parsed.success) {
    console.error(`[reports] report ${r.id} has an invalid document:`, parsed.error.issues[0]);
    return null;
  }
  return {
    id: r.id,
    name: r.name,
    revision: r.revision,
    data: parsed.data,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export const getReport = cache(async (acct: string, id: string): Promise<ReportRow | null> => {
  const [row] = await db
    .select()
    .from(reports)
    .where(and(eq(reports.accountId, acct), eq(reports.id, id)))
    .limit(1);
  return row ? rowOf(row) : null;
});

/** A report's name alone — comment anchors, activity labels, the palette. */
export async function reportNames(acct: string, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: reports.id, name: reports.name })
    .from(reports)
    .where(and(eq(reports.accountId, acct), inArray(reports.id, [...ids])));
  return new Map(rows.map((r) => [r.id, r.name]));
}

export async function listReports(acct: string): Promise<ReportSummary[]> {
  const rows = await db
    .select({ report: reports, byName: users.name, byAvatar: users.avatarUrl })
    .from(reports)
    .leftJoin(users, eq(users.id, reports.updatedBy))
    .where(eq(reports.accountId, acct))
    .orderBy(desc(reports.updatedAt));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.report.id);
  const [versions, links] = await Promise.all([
    db
      .select({
        id: reportVersions.id,
        reportId: reportVersions.reportId,
        number: reportVersions.number,
        label: reportVersions.label,
        createdAt: reportVersions.createdAt,
      })
      .from(reportVersions)
      .where(and(eq(reportVersions.accountId, acct), inArray(reportVersions.reportId, ids)))
      .orderBy(desc(reportVersions.number)),
    db
      .select({ reportId: reportLinks.reportId, enabled: reportLinks.enabled, expiresAt: reportLinks.expiresAt })
      .from(reportLinks)
      .where(and(eq(reportLinks.accountId, acct), inArray(reportLinks.reportId, ids))),
  ]);
  const now = Date.now();
  return rows.flatMap(({ report, byName, byAvatar }) => {
    const row = rowOf(report);
    if (!row) return [];
    const mine = versions.filter((v) => v.reportId === report.id);
    const latest = mine[0];
    return [
      {
        id: row.id,
        name: row.name,
        revision: row.revision,
        period: row.data.period,
        blocks: row.data.blocks.length,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        updatedById: report.updatedBy,
        updatedByName: byName,
        updatedByAvatar: byAvatar,
        versions: mine.length,
        latestVersion: latest
          ? { id: latest.id, number: latest.number, label: latest.label, createdAt: latest.createdAt.toISOString() }
          : null,
        liveLinks: links.filter(
          (l) => l.reportId === report.id && l.enabled && (!l.expiresAt || l.expiresAt.getTime() > now),
        ).length,
      },
    ];
  });
}

export async function insertReport(
  exec: Exec,
  acct: string,
  userId: string,
  input: { name: string; data: ReportDoc },
): Promise<string> {
  const [row] = await exec
    .insert(reports)
    .values({ accountId: acct, name: input.name, data: input.data, createdBy: userId, updatedBy: userId })
    .returning({ id: reports.id });
  return row!.id;
}

/**
 * Save a report only if nobody saved it since `revision`. Returns the new
 * revision, or null when someone did (or it is gone).
 */
export async function updateReportIfRevision(
  acct: string,
  id: string,
  revision: number,
  patch: { name: string; data: ReportDoc },
  userId: string,
): Promise<number | null> {
  const [row] = await db
    .update(reports)
    .set({
      name: patch.name,
      data: patch.data,
      revision: sql`${reports.revision} + 1`,
      updatedBy: userId,
      updatedAt: new Date(),
    })
    .where(and(eq(reports.accountId, acct), eq(reports.id, id), eq(reports.revision, revision)))
    .returning({ revision: reports.revision });
  return row?.revision ?? null;
}

/** Delete a report; its versions and links go with it (CASCADE). */
export async function deleteReportRow(exec: Exec, acct: string, id: string): Promise<boolean> {
  const rows = await exec
    .delete(reports)
    .where(and(eq(reports.accountId, acct), eq(reports.id, id)))
    .returning({ id: reports.id });
  return rows.length > 0;
}

// ── Versions ────────────────────────────────────────────────────────────────

export interface ReportVersionSummary {
  id: string;
  number: number;
  label: string;
  createdAt: string;
  createdByName: string | null;
  /** The frozen period, for the list. */
  range: DateRangeValue;
  /** Links to it that are on and have not ended. */
  liveLinks: number;
  /** Whose numbers it holds — what a link to it would show. */
  shows: ReportShown[];
}

export interface ReportVersionRow extends Omit<ReportVersionSummary, "range" | "liveLinks" | "shows"> {
  snapshot: ReportSnapshot;
}

function snapshotOf(id: string, data: unknown): ReportSnapshot | null {
  const parsed = reportSnapshotSchema.safeParse(data);
  if (!parsed.success) {
    console.error(`[reports] version ${id} has an invalid snapshot:`, parsed.error.issues[0]);
    return null;
  }
  return parsed.data;
}

export async function listReportVersions(acct: string, reportId: string): Promise<ReportVersionSummary[]> {
  const [rows, links] = await Promise.all([
    db
      .select({ version: reportVersions, byName: users.name })
      .from(reportVersions)
      .leftJoin(users, eq(users.id, reportVersions.createdBy))
      .where(and(eq(reportVersions.accountId, acct), eq(reportVersions.reportId, reportId)))
      .orderBy(desc(reportVersions.number)),
    listReportLinks(acct, reportId),
  ]);
  return rows.flatMap(({ version, byName }) => {
    const snapshot = snapshotOf(version.id, version.data);
    if (!snapshot) return [];
    return [
      {
        id: version.id,
        number: version.number,
        label: version.label,
        createdAt: version.createdAt.toISOString(),
        createdByName: byName,
        range: snapshot.results.range,
        liveLinks: links.filter((l) => l.versionId === version.id && l.state === "on").length,
        shows: docShows(snapshot.doc.blocks),
      },
    ];
  });
}

export const getReportVersion = cache(
  async (acct: string, reportId: string, versionId: string): Promise<ReportVersionRow | null> => {
    const [row] = await db
      .select({ version: reportVersions, byName: users.name })
      .from(reportVersions)
      .leftJoin(users, eq(users.id, reportVersions.createdBy))
      .where(
        and(
          eq(reportVersions.accountId, acct),
          eq(reportVersions.reportId, reportId),
          eq(reportVersions.id, versionId),
        ),
      )
      .limit(1);
    if (!row) return null;
    const snapshot = snapshotOf(row.version.id, row.version.data);
    if (!snapshot) return null;
    return {
      id: row.version.id,
      number: row.version.number,
      label: row.version.label,
      createdAt: row.version.createdAt.toISOString(),
      createdByName: row.byName,
      snapshot,
    };
  },
);

/** Freeze a snapshot as the report's next version. Runs on the caller's transaction. */
export async function insertReportVersion(
  tx: Exec,
  acct: string,
  userId: string,
  input: { reportId: string; label: string; snapshot: ReportSnapshot },
): Promise<{ id: string; number: number }> {
  // The report's row is locked first, so two saves at once take two numbers.
  await tx
    .select({ id: reports.id })
    .from(reports)
    .where(and(eq(reports.accountId, acct), eq(reports.id, input.reportId)))
    .for("update");
  const [last] = await tx
    .select({ number: reportVersions.number })
    .from(reportVersions)
    .where(and(eq(reportVersions.accountId, acct), eq(reportVersions.reportId, input.reportId)))
    .orderBy(desc(reportVersions.number))
    .limit(1);
  const number = (last?.number ?? 0) + 1;
  const [row] = await tx
    .insert(reportVersions)
    .values({
      accountId: acct,
      reportId: input.reportId,
      number,
      label: input.label,
      data: input.snapshot,
      createdBy: userId,
    })
    .returning({ id: reportVersions.id });
  return { id: row!.id, number };
}

export async function deleteReportVersionRow(
  exec: Exec,
  acct: string,
  reportId: string,
  versionId: string,
): Promise<{ number: number; label: string } | null> {
  const [row] = await exec
    .delete(reportVersions)
    .where(
      and(eq(reportVersions.accountId, acct), eq(reportVersions.reportId, reportId), eq(reportVersions.id, versionId)),
    )
    .returning({ number: reportVersions.number, label: reportVersions.label });
  return row ?? null;
}

// ── Public links ────────────────────────────────────────────────────────────

export interface ReportLinkRow {
  id: string;
  versionId: string;
  versionNumber: number;
  versionLabel: string;
  token: string;
  enabled: boolean;
  expiresAt: string | null;
  hideCml: boolean;
  createdAt: string;
  createdByName: string | null;
  state: "on" | "off" | "ended";
}

const stateOf = (enabled: boolean, expiresAt: Date | null, now: number): ReportLinkRow["state"] =>
  !enabled ? "off" : expiresAt && expiresAt.getTime() <= now ? "ended" : "on";

export async function listReportLinks(acct: string, reportId: string, exec: Exec = db): Promise<ReportLinkRow[]> {
  const rows = await exec
    .select({
      link: reportLinks,
      number: reportVersions.number,
      label: reportVersions.label,
      byName: users.name,
    })
    .from(reportLinks)
    .innerJoin(reportVersions, eq(reportVersions.id, reportLinks.versionId))
    .leftJoin(users, eq(users.id, reportLinks.createdBy))
    .where(and(eq(reportLinks.accountId, acct), eq(reportLinks.reportId, reportId)))
    .orderBy(desc(reportLinks.createdAt));
  const now = Date.now();
  return rows.map(({ link, number, label, byName }) => ({
    id: link.id,
    versionId: link.versionId,
    versionNumber: number,
    versionLabel: label,
    token: link.token,
    enabled: link.enabled,
    expiresAt: link.expiresAt?.toISOString() ?? null,
    hideCml: link.hideCml,
    createdAt: link.createdAt.toISOString(),
    createdByName: byName,
    state: stateOf(link.enabled, link.expiresAt, now),
  }));
}

/** Every link of the brand that is on and has not ended — the list page's card. */
export interface BrandLinkRow extends ReportLinkRow {
  reportId: string;
  reportName: string;
}

export async function listLiveLinks(acct: string): Promise<BrandLinkRow[]> {
  const rows = await db
    .select({
      link: reportLinks,
      number: reportVersions.number,
      label: reportVersions.label,
      reportName: reports.name,
      byName: users.name,
    })
    .from(reportLinks)
    .innerJoin(reportVersions, eq(reportVersions.id, reportLinks.versionId))
    .innerJoin(reports, eq(reports.id, reportLinks.reportId))
    .leftJoin(users, eq(users.id, reportLinks.createdBy))
    .where(and(eq(reportLinks.accountId, acct), eq(reportLinks.enabled, true)))
    .orderBy(desc(reportLinks.createdAt));
  const now = Date.now();
  return rows
    .filter(({ link }) => !link.expiresAt || link.expiresAt.getTime() > now)
    .map(({ link, number, label, reportName, byName }) => ({
      id: link.id,
      reportId: link.reportId,
      reportName,
      versionId: link.versionId,
      versionNumber: number,
      versionLabel: label,
      token: link.token,
      enabled: link.enabled,
      expiresAt: link.expiresAt?.toISOString() ?? null,
      hideCml: link.hideCml,
      createdAt: link.createdAt.toISOString(),
      createdByName: byName,
      state: "on" as const,
    }));
}

/** 32 random bytes, base64url: the whole credential of a public link. */
export function newReportToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function insertReportLink(
  exec: Exec,
  acct: string,
  userId: string,
  input: { reportId: string; versionId: string; expiresAt: Date | null; hideCml: boolean },
): Promise<{ id: string; token: string }> {
  const token = newReportToken();
  const [row] = await exec
    .insert(reportLinks)
    .values({
      accountId: acct,
      reportId: input.reportId,
      versionId: input.versionId,
      token,
      expiresAt: input.expiresAt,
      hideCml: input.hideCml,
      createdBy: userId,
    })
    .returning({ id: reportLinks.id });
  return { id: row!.id, token };
}

export async function updateReportLinkRow(
  acct: string,
  reportId: string,
  linkId: string,
  patch: { enabled?: boolean; expiresAt?: Date | null; hideCml?: boolean },
): Promise<boolean> {
  const rows = await db
    .update(reportLinks)
    .set(patch)
    .where(and(eq(reportLinks.accountId, acct), eq(reportLinks.reportId, reportId), eq(reportLinks.id, linkId)))
    .returning({ id: reportLinks.id });
  return rows.length > 0;
}

export async function deleteReportLinkRow(acct: string, reportId: string, linkId: string): Promise<boolean> {
  const rows = await db
    .delete(reportLinks)
    .where(and(eq(reportLinks.accountId, acct), eq(reportLinks.reportId, reportId), eq(reportLinks.id, linkId)))
    .returning({ id: reportLinks.id });
  return rows.length > 0;
}

export interface PublicReport {
  brand: { name: string; logoUrl: string | null; color: string | null; id: string };
  versionNumber: number;
  versionLabel: string;
  savedAt: string;
  hideCml: boolean;
  snapshot: ReportSnapshot;
}

/**
 * What a public link shows, or null — one answer for a token that never
 * existed, a link switched off and a link that ended, so the page can't tell
 * a visitor which. No session and no active brand: the brand is the link's own.
 */
export async function publicReportByToken(token: string): Promise<PublicReport | null> {
  const [row] = await db
    .select({
      link: reportLinks,
      version: reportVersions,
      brandId: accounts.id,
      brandName: accounts.name,
      logoUrl: accounts.logoUrl,
      color: accounts.color,
    })
    .from(reportLinks)
    .innerJoin(reportVersions, eq(reportVersions.id, reportLinks.versionId))
    .innerJoin(accounts, eq(accounts.id, reportLinks.accountId))
    .where(eq(reportLinks.token, token))
    .limit(1);
  if (!row || stateOf(row.link.enabled, row.link.expiresAt, Date.now()) !== "on") return null;
  const snapshot = snapshotOf(row.version.id, row.version.data);
  if (!snapshot) return null;
  return {
    brand: { id: row.brandId, name: row.brandName, logoUrl: row.logoUrl, color: row.color },
    versionNumber: row.version.number,
    versionLabel: row.version.label,
    savedAt: row.version.createdAt.toISOString(),
    hideCml: row.link.hideCml,
    snapshot,
  };
}

// ── The numbers ─────────────────────────────────────────────────────────────

const FIGURE_OF: Record<ReportAdFigure, keyof Kpis> = {
  spend: "spend",
  revenue: "conversionValue",
  roas: "roas",
  purchases: "conversions",
  cpa: "cpa",
  ctr: "ctr",
  cpm: "cpm",
  cpc: "cpc",
  impressions: "impressions",
  clicks: "clicks",
};

const isAdFigure = (key: ReportFigure): key is ReportAdFigure => REPORT_FIGURE_META[key].source === "ads";

type Scoped = Extract<ReportBlock, { platforms: unknown }>;
type Scope = Pick<Scoped, "platforms" | "productIds">;
const NO_SCOPE: Scope = { platforms: [], productIds: [] };

function filtersOf(block: Scope, range: DateRangeValue, includeExcluded: boolean): KpiFilters {
  return {
    from: range.from,
    to: range.to,
    platforms: block.platforms.length ? block.platforms : undefined,
    productIds: block.productIds.length ? block.productIds : undefined,
    includeExcluded,
  };
}

type Pricing = NonNullable<Awaited<ReturnType<typeof pricingResults>>>;

/**
 * Where a report's numbers come from: each page's own query, asked once per
 * report however many blocks print it. Nothing here adds, divides or
 * converts beyond what the page's own helper does (`aov`, `deliveryRate`).
 */
function sources(doc: ReportDoc, brand: string, today: string, range: DateRangeValue, prev: DateRangeValue | null) {
  const memo = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, run: () => Promise<T>): Promise<T> => {
    if (!memo.has(key)) memo.set(key, run());
    return memo.get(key) as Promise<T>;
  };
  return {
    ads: (filters: KpiFilters) => once(`ads:${JSON.stringify(filters)}`, () => kpis(filters)),
    adsBy: (filters: KpiFilters, dims: readonly KpiDimension[], shiftDays = 0) =>
      once(`adsBy:${JSON.stringify(filters)}:${dims.join()}:${shiftDays}`, () => kpisBy(filters, dims, shiftDays)),
    storeDaysOf: (r: DateRangeValue) => once(`storeDays:${r.from}:${r.to}`, () => storeInsightsDaily(r.from, r.to)),
    /** Pricing · Results over other dates (the comparison period, day by day). */
    pricingOf: (r: DateRangeValue) =>
      r.from === range.from && r.to === range.to
        ? once("pricing", () => pricingResults(range.from, range.to, "then", { brand, compare: prev !== null }))
        : once(`pricing:${r.from}:${r.to}`, () => pricingResults(r.from, r.to, "then", { brand, compare: false })),
    budget: (r: DateRangeValue) => once(`budget:${r.from}:${r.to}`, () => homeBudget(brand, r.from, r.to, today)),
    store: (r: DateRangeValue) => once(`store:${r.from}:${r.to}`, () => storeInsightsKpis(r.from, r.to, {}, brand)),
    storeDays: () => once("storeDays", () => storeInsightsDaily(range.from, range.to)),
    pricing: () => once("pricing", () => pricingResults(range.from, range.to, "then", { brand, compare: prev !== null })),
    scopeOf: (block: Scope, r: DateRangeValue) => filtersOf(block, r, doc.includeExcluded),
  };
}
type Sources = ReturnType<typeof sources>;

/** Why Pricing gives no CML: something sold has no cost, an order has no products, or the ads are missing. */
function cmlNote(out: Pricing): ReportFigureNote | undefined {
  const { withheld, hasData, figures } = out.model;
  if (withheld) return withheld.units > 0 ? "cost" : "products";
  return figures.cmlPct.value === null && hasData ? "ads" : undefined;
}

function budgetValue(key: ReportFigure, { model }: Awaited<ReturnType<Sources["budget"]>>): number | null {
  const bar = model.card.spend.bar;
  switch (key) {
    case "budget_plan":
      return bar.plan > 0 ? bar.plan : null;
    case "budget_vs_plan":
      return model.card.spend.unplanned.months === 0 ? bar.deviation : null;
    case "extra_costs":
      return model.costs.total.actual;
    case "reserve_used":
      // The reserve belongs to a month: a range across two has none to state.
      return model.reserve.kind === "month" ? model.reserve.used : null;
    default:
      return null;
  }
}

function storeValue(key: ReportFigure, k: StoreInsightsKpis): number | null {
  switch (key) {
    case "orders":
      return k.orders;
    case "sales":
      return k.revenue;
    case "aov":
      return aov(k.revenue, k.orders);
    case "delivery_rate":
      return deliveryRate({ delivered: k.delivered, lost: k.cancelled + k.refunded, onTheWay: k.onTheWay });
    default:
      return null;
  }
}

function pricingValue(key: ReportFigure, out: Pricing | null, compared: boolean): Omit<FigureValue, "key"> {
  if (!out) return { value: null, previous: null, note: "setup" };
  const f = out.model.figures;
  const real = (x: (typeof f)["cml"], note?: ReportFigureNote): Omit<FigureValue, "key"> => ({
    value: x.value,
    previous: compared ? x.prev : null,
    plan: x.plan,
    ...(x.value === null && note ? { note } : {}),
  });
  const planned = (x: (typeof f)["cml"]): Omit<FigureValue, "key"> => ({ value: x.plan, previous: null });
  switch (key) {
    case "net_revenue":
      return out.model.hasData ? real(f.netRevenue) : { value: null, previous: compared ? f.netRevenue.prev : null, plan: f.netRevenue.plan };
    case "cogs_pct":
      return real(f.cogsPct, cmlNote(out));
    case "cml":
      return real(f.cml, cmlNote(out));
    case "cml_pct":
      return real(f.cmlPct, cmlNote(out));
    case "ad_pct":
      return real(f.adPct, cmlNote(out));
    case "plan_net_revenue":
      return planned(f.netRevenue);
    case "plan_cml":
      return planned(f.cml);
    case "plan_cml_pct":
      return planned(f.cmlPct);
    default:
      return { value: null, previous: null };
  }
}

type See = "all" | ((perm: Permission) => boolean);
const canRead = (key: ReportFigure, see: See) => see === "all" || figureSource(key).perms.some((p) => see(p));

/** Each figure's number, from its own page; one a reader may not open says which page, and carries nothing. */
async function figureValues(
  keys: readonly ReportFigure[],
  scope: Scope,
  src: Sources,
  range: DateRangeValue,
  prev: DateRangeValue | null,
  see: See,
): Promise<FigureValue[]> {
  const out: FigureValue[] = [];
  for (const key of keys) {
    if (!canRead(key, see)) {
      out.push({ key, value: null, previous: null, closed: figureSource(key).page });
      continue;
    }
    if (isAdFigure(key)) {
      const now = await src.ads(src.scopeOf(scope, range));
      const before = prev ? await src.ads(src.scopeOf(scope, prev)) : null;
      out.push({ key, value: now[FIGURE_OF[key]], previous: before ? before[FIGURE_OF[key]] : null });
      continue;
    }
    // A platform or product filter cuts ad records only: the other pages have no such cut to give.
    if (scopeIsOn(scope)) {
      out.push({ key, value: null, previous: null, note: "filter" });
      continue;
    }
    const source = REPORT_FIGURE_META[key].source;
    if (source === "budget") {
      const now = await src.budget(range);
      const before = prev ? await src.budget(prev) : null;
      const value = budgetValue(key, now);
      // No plan to read is said, never left as a bare dash.
      const unplanned =
        value === null && (key === "budget_plan" || key === "budget_vs_plan") && now.model.card.spend.bar.plan <= 0;
      out.push({
        key,
        value,
        previous: before ? budgetValue(key, before) : null,
        ...(unplanned ? { note: "plan" as const } : {}),
      });
    } else if (source === "store") {
      const now = await src.store(range);
      const before = prev ? await src.store(prev) : null;
      out.push({ key, value: storeValue(key, now), previous: before ? storeValue(key, before) : null });
    } else {
      out.push({ key, ...pricingValue(key, await src.pricing(), prev !== null) });
    }
  }
  return out;
}

// ── A number by period, by platform, by thing ───────────────────────────────

interface Cell {
  value: number | null;
  plan?: number | null;
}

/** What a page has day by day, read over any set of its days — sums added, a rate from its summed parts. */
interface DayReader {
  value: (days: readonly string[]) => number | null;
  plan?: (days: readonly string[]) => number | null;
}

const sumOf = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** A non-ad number's daily reader from its own page, over `r`; null = the page has nothing to give (no setup). */
async function dayReader(key: ReportFigure, src: Sources, r: DateRangeValue): Promise<DayReader | null> {
  const source = REPORT_FIGURE_META[key].source;
  if (source === "store") {
    const byDay = new Map((await src.storeDaysOf(r)).map((d) => [d.day, d]));
    return {
      value: (days) => {
        if (byDay.size === 0) return null;
        const got = days.flatMap((d) => byDay.get(d) ?? []);
        const orders = sumOf(got.map((d) => d.orders));
        const revenue = sumOf(got.map((d) => d.revenue));
        return key === "orders" ? orders : key === "sales" ? revenue : aov(revenue, orders);
      },
    };
  }
  if (source === "budget") {
    const { model } = await src.budget(r);
    if (key === "extra_costs") {
      return { value: (days) => sumOf(days.map((d) => model.costs.actual.get(d) ?? 0)) };
    }
    // No plan over these dates is no plan to state (the tile's own rule), never a row of zeros.
    if (model.card.spend.bar.plan <= 0) return { value: () => null };
    const plan = model.planSpendPerDay.get(TOTAL_SERIES_KEY);
    return {
      value: (days) => {
        // A day not planned yet has no plan to state; a period of only such days has none.
        const planned = days.filter((d) => !model.unplanned.has(d) && plan?.has(d));
        return planned.length ? sumOf(planned.map((d) => plan!.get(d) ?? 0)) : null;
      },
    };
  }
  const out = await src.pricingOf(r);
  if (!out) return null;
  const byDay = new Map(out.model.days.map((d) => [d.day, d]));
  const real = (days: readonly string[]): number | null => {
    const got = days.flatMap((d) => byDay.get(d) ?? []);
    if (got.length === 0) return null;
    const net = sumOf(got.map((d) => d.netRevenue));
    if (key === "net_revenue") return net;
    // CML counts once every unit has a cost and the ads of every day are in.
    if (!got.every((d) => d.complete && d.adsUploaded)) return null;
    const cml = sumOf(got.map((d) => d.cml));
    return key === "cml" ? cml : net > 0 ? cml / net : null;
  };
  const planned = (as: ReportFigure) => (days: readonly string[]): number | null => {
    const got = days.flatMap((d) => byDay.get(d)?.plan ?? []);
    if (got.length === 0) return null;
    const net = sumOf(got.map((d) => d.netRevenue));
    if (as === "net_revenue" || as === "plan_net_revenue") return net;
    const cml = sumOf(got.map((d) => d.cml));
    return as === "cml" || as === "plan_cml" ? cml : net > 0 ? cml / net : null;
  };
  if (source === "plan") return { value: planned(key) };
  return { value: real, plan: planned(key) };
}

/**
 * One number for every day, week or month of `align` — read over `r`, which
 * is `align` itself or a comparison period as long as it, lined up day for
 * day. An ad number is the KPI read grouped by the period (one scan); any
 * other is its page's daily series. Null = the number can't be given at all.
 */
async function periodSeries(
  key: ReportFigure,
  scope: Scope,
  src: Sources,
  r: DateRangeValue,
  bucket: ReportBucket,
  align: DateRangeValue,
): Promise<Map<string, Cell> | null> {
  const shift = dayCount(r.from, align.from) - 1;
  const buckets = bucketsOf(align, bucket);
  const out = new Map<string, Cell>();
  if (isAdFigure(key)) {
    const rows = await src.adsBy(src.scopeOf(scope, r), [bucket], shift);
    const got = new Map(rows.map((row) => [row.keys[0]!, row[FIGURE_OF[key]]]));
    const gap = REPORT_SUM_FIGURES.has(key) ? 0 : null;
    for (const b of buckets) out.set(b.key, { value: rows.length ? (got.get(b.key) ?? gap) : null });
    return out;
  }
  // A platform or product filter cuts ad records only.
  if (scopeIsOn(scope)) return null;
  const reader = await dayReader(key, src, r);
  if (!reader) return null;
  for (const b of buckets) {
    const days = Array.from({ length: dayCount(b.from, b.to) }, (_, i) => addDays(b.from, i - shift));
    out.set(b.key, { value: reader.value(days), ...(reader.plan ? { plan: reader.plan(days) } : {}) });
  }
  return out;
}

/** A chart's plan line: Budget's planned spend beside ad spend, Pricing's own plan beside its numbers. */
async function planSeries(
  key: ReportFigure,
  scope: Scope,
  src: Sources,
  range: DateRangeValue,
  bucket: ReportBucket,
  see: See,
): Promise<Map<string, number | null> | null> {
  const source = chartPlanSource(key);
  if (!source || scopeIsOn(scope)) return null;
  if (source === "budget") {
    if (!canRead("budget_plan", see)) return null;
    const plan = await periodSeries("budget_plan", scope, src, range, bucket, range);
    return plan && new Map([...plan].map(([k, c]) => [k, c.value]));
  }
  const own = await periodSeries(key, scope, src, range, bucket, range);
  return own && new Map([...own].map(([k, c]) => [k, c.plan ?? null]));
}

/** Each point becomes the sum so far; a point with no value stays empty and adds nothing. */
function runningTotal(values: Array<number | null>): Array<number | null> {
  let sum = 0;
  return values.map((v) => (v == null ? null : (sum += v)));
}

const SPLIT_DIM = { platform: "platform", product: "product", campaign: "parent_campaign" } as const;
const OTHER_SERIES = "other";

async function trendResult(
  block: TrendBlock,
  src: Sources,
  range: DateRangeValue,
  prev: DateRangeValue | null,
  see: See,
): Promise<BlockResult> {
  if (!canRead(block.metric, see)) return { kind: "withheld", page: figureSource(block.metric).page };
  const bucket = block.bucket ?? "day";
  const buckets = bucketsOf(range, bucket);
  const stamp = (b: (typeof buckets)[number]) => ({ date: b.from, ...(bucket === "day" ? {} : { to: b.to }) });
  const sums = (key: ReportFigure) => block.running === true && REPORT_SUM_FIGURES.has(key);

  const split = block.split && block.split !== "none" ? SPLIT_DIM[block.split] : null;
  if (split && isAdFigure(block.metric)) {
    const field = FIGURE_OF[block.metric];
    const rows = await src.adsBy(src.scopeOf(block, range), [bucket, split]);
    // The biggest groups by spend are drawn; a number that adds up gathers the rest as one series.
    const spend = new Map<string, { label: string; spend: number }>();
    for (const r of rows) {
      const at = spend.get(r.keys[1]!) ?? { label: r.labels[1]!, spend: 0 };
      at.spend += r.spend ?? 0;
      spend.set(r.keys[1]!, at);
    }
    const ordered = [...spend].sort((a, b) => b[1].spend - a[1].spend);
    const top = ordered.slice(0, REPORT_CHART_SPLIT_MAX);
    const adds = REPORT_SUM_FIGURES.has(block.metric);
    const rest = adds && ordered.length > top.length;
    const series: TrendSeriesKey[] = [
      ...top.map(([key, v]) => ({ key, label: v.label })),
      ...(rest ? [{ key: OTHER_SERIES, label: "Other" }] : []),
    ];
    const shown = new Set(top.map(([key]) => key));
    const at = new Map<string, Record<string, number | null>>();
    for (const r of rows) {
      const cell = at.get(r.keys[0]!) ?? {};
      const value = r[field];
      if (shown.has(r.keys[1]!)) cell[r.keys[1]!] = value;
      else if (rest) cell[OTHER_SERIES] = (cell[OTHER_SERIES] ?? 0) + (value ?? 0);
      at.set(r.keys[0]!, cell);
    }
    const gap = adds ? 0 : null;
    const columns = series.map((s) => {
      const values = buckets.map((b) => (rows.length ? (at.get(b.key)?.[s.key] ?? gap) : null));
      return sums(block.metric) ? runningTotal(values) : values;
    });
    const points: TrendPoint[] = buckets.map((b, i) => ({
      ...stamp(b),
      value: null,
      previous: null,
      split: Object.fromEntries(series.map((s, j) => [s.key, columns[j]![i] ?? null])),
    }));
    return { kind: "trend", metric: block.metric, points, series };
  }

  const second = block.metric2 && canRead(block.metric2, see) ? block.metric2 : undefined;
  const column = (series: Map<string, Cell> | null, key: ReportFigure) => {
    const values = buckets.map((b) => series?.get(b.key)?.value ?? null);
    return sums(key) ? runningTotal(values) : values;
  };
  const now = column(await periodSeries(block.metric, block, src, range, bucket, range), block.metric);
  // Two numbers already fill the chart: the comparison is drawn for one only.
  const before =
    prev && !second && !block.hideCompare
      ? column(await periodSeries(block.metric, block, src, prev, bucket, range), block.metric)
      : null;
  const other = second ? column(await periodSeries(second, block, src, range, bucket, range), second) : null;
  const planned = block.showPlan ? await planSeries(block.metric, block, src, range, bucket, see) : null;
  const plan = planned
    ? ((values) => (sums(block.metric) ? runningTotal(values) : values))(buckets.map((b) => planned.get(b.key) ?? null))
    : null;
  const points: TrendPoint[] = buckets.map((b, i) => ({
    ...stamp(b),
    value: now[i] ?? null,
    previous: before ? (before[i] ?? null) : null,
    ...(other ? { second: other[i] ?? null } : {}),
    ...(plan ? { plan: plan[i] ?? null } : {}),
  }));
  return { kind: "trend", metric: block.metric, ...(second ? { metric2: second } : {}), points };
}

// ── The table ───────────────────────────────────────────────────────────────

const ROW_DIM: Record<Exclude<ReportTableRows, ReportBucket>, KpiDimension> = {
  platform: "platform",
  campaign: "parent_campaign",
  ad_set: "campaign",
  creative: "creative",
  product: "product",
  landing_page: "landing_page",
};

const wants = (column: TableBlock["columns"][number], ...what: TableBlock["columns"][number]["beside"]) =>
  column.beside.some((b) => what.includes(b));

/** What Budget has for one platform over the report's dates: its plan, and the extra costs on it. */
async function budgetByPlatform(key: ReportFigure, src: Sources, r: DateRangeValue): Promise<Map<string, number | null>> {
  const { model } = await src.budget(r);
  const out = new Map<string, number | null>();
  for (const platform of model.platformKeys) {
    if (key === "extra_costs") {
      out.set(platform, model.costs.byPlatform.get(platform)?.actual ?? 0);
      continue;
    }
    const plan = model.card.spend.bar.plan > 0 ? model.planSpendPerDay.get(platformSeriesKey(platform)) : undefined;
    const planned = plan ? [...plan].filter(([day]) => !model.unplanned.has(day)) : [];
    out.set(platform, planned.length ? sumOf(planned.map(([, v]) => v)) : null);
  }
  return out;
}

async function tableResult(
  block: TableBlock,
  src: Sources,
  range: DateRangeValue,
  prev: DateRangeValue | null,
  see: See,
): Promise<BlockResult> {
  const columns: TableResultColumn[] = block.columns.map((c) =>
    canRead(c.figure, see) ? { figure: c.figure } : { figure: c.figure, closed: figureSource(c.figure).page },
  );
  const pages = new Set(columns.map((c) => c.closed));
  const [only] = pages;
  if (pages.size === 1 && only) return { kind: "withheld", page: only };

  const open = (i: number) => !columns[i]!.closed;
  const before = (i: number) => prev !== null && wants(block.columns[i]!, "previous", "change", "change_pct");
  const planned = (i: number) => wants(block.columns[i]!, "plan", "vs_plan");
  const EMPTY: TableCell = { value: null };

  let rows: TableResultRow[] = [];
  if (isTimeRows(block.rows)) {
    const buckets = bucketsOf(range, block.rows);
    const filled: Array<{ now: Map<string, Cell> | null; prev: Map<string, Cell> | null }> = [];
    for (let i = 0; i < block.columns.length; i++) {
      const figure = block.columns[i]!.figure;
      if (!open(i)) {
        filled.push({ now: null, prev: null });
        continue;
      }
      const now = await periodSeries(figure, block, src, range, block.rows, range);
      if (!now) columns[i] = { figure, note: scopeIsOn(block) && !isAdFigure(figure) ? "filter" : "setup" };
      filled.push({
        now,
        prev: now && before(i) && prev ? await periodSeries(figure, block, src, prev, block.rows, range) : null,
      });
    }
    rows = buckets.map((b) => ({
      key: b.key,
      label: `${b.from}..${b.to}`,
      cells: filled.map(({ now, prev: was }, i): TableCell => {
        const cell = now?.get(b.key);
        if (!cell) return EMPTY;
        return {
          value: cell.value,
          ...(before(i) ? { previous: was?.get(b.key)?.value ?? null } : {}),
          ...(planned(i) ? { plan: cell.plan ?? null } : {}),
        };
      }),
    }));
  } else {
    const dim = ROW_DIM[block.rows];
    const filters = src.scopeOf(block, range);
    const adColumns = block.columns.some((c, i) => open(i) && isAdFigure(c.figure));
    const now = adColumns ? await src.adsBy(filters, [dim]) : [];
    const needBefore = prev !== null && block.columns.some((c, i) => open(i) && isAdFigure(c.figure) && before(i));
    const was = needBefore && prev ? new Map((await src.adsBy(src.scopeOf(block, prev), [dim])).map((r) => [r.keys[0]!, r])) : null;
    // Budget's two platform numbers, for a table of platforms.
    const budget = new Map<number, { now: Map<string, number | null>; prev: Map<string, number | null> | null }>();
    if (block.rows === "platform") {
      for (let i = 0; i < block.columns.length; i++) {
        const figure = block.columns[i]!.figure;
        if (!open(i) || isAdFigure(figure)) continue;
        if (scopeIsOn(block)) {
          columns[i] = { figure, note: "filter" };
          continue;
        }
        budget.set(i, {
          now: await budgetByPlatform(figure, src, range),
          prev: before(i) && prev ? await budgetByPlatform(figure, src, prev) : null,
        });
      }
    }
    const names = new Map(now.map((r) => [r.keys[0]!, r.labels[0]!]));
    for (const { now: plan } of budget.values()) for (const key of plan.keys()) if (!names.has(key)) names.set(key, key);
    const byKey = new Map(now.map((r) => [r.keys[0]!, r]));
    rows = [...names].map(([key, label]) => ({
      key,
      label,
      cells: block.columns.map((c, i): TableCell => {
        if (!open(i)) return EMPTY;
        if (isAdFigure(c.figure)) {
          const field = FIGURE_OF[c.figure];
          return {
            value: byKey.get(key)?.[field] ?? null,
            ...(before(i) ? { previous: was?.get(key)?.[field] ?? null } : {}),
          };
        }
        const at = budget.get(i);
        if (!at) return EMPTY;
        return { value: at.now.get(key) ?? null, ...(before(i) ? { previous: at.prev?.get(key) ?? null } : {}) };
      }),
    }));
  }

  // Order: the row's own (its date, its name), or a column — an empty cell always last.
  const by = block.sort.by;
  const index = by === "row" ? -1 : block.columns.findIndex((c) => c.figure === by);
  const flip = block.sort.dir === "desc" ? -1 : 1;
  rows.sort((a, b) => {
    if (index < 0) return flip * (isTimeRows(block.rows) ? a.key.localeCompare(b.key) : a.label.localeCompare(b.label));
    const x = a.cells[index]?.value ?? null;
    const y = b.cells[index]?.value ?? null;
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return flip * (x - y);
  });
  const limit = isTimeRows(block.rows) ? REPORT_TABLE_TIME_ROWS_MAX : block.limit;
  const more = Math.max(0, rows.length - limit);
  rows = rows.slice(0, limit);

  let total: TableCell[] | null = null;
  if (block.total) {
    // The whole period, each number from its own page — never the rows added up.
    const whole = await figureValues(
      block.columns.map((c) => c.figure),
      block,
      src,
      range,
      prev,
      see,
    );
    total = whole.map((v, i): TableCell => {
      if (!open(i) || columns[i]!.note) return EMPTY;
      if (v.note && !columns[i]!.note) columns[i] = { ...columns[i]!, note: v.note };
      return {
        value: v.value,
        ...(before(i) ? { previous: v.previous } : {}),
        ...(planned(i) ? { plan: v.plan ?? null } : {}),
      };
    });
  }
  return { kind: "table", columns, rows, total, more };
}

function ranked(rows: RankedRow[], block: RankedBlock): RankedRow[] {
  const value = (r: RankedRow) => r[REPORT_RANK_META[block.metric].field] ?? null;
  const live = (r: RankedRow) => (block.dimension === "sold" ? (r.orders ?? 0) > 0 : (r.spend ?? 0) > 0);
  const known = rows.filter((r) => value(r) != null && live(r));
  // Cost per purchase: the lowest first. Everything else: the highest first.
  known.sort((a, b) => (block.metric === "cpa" ? value(a)! - value(b)! : value(b)! - value(a)!));
  return known.slice(0, block.limit);
}

const NO_AD_NUMBERS = { spend: null, purchases: null, revenue: null, roas: null, cpa: null };

async function rankedRows(block: RankedBlock, filters: KpiFilters, src: Sources): Promise<RankedRow[]> {
  if (block.dimension === "sold") {
    // Pricing · Results' own product rows: what sold, whichever ads brought it.
    const pricing = await src.pricing();
    if (!pricing) return [];
    const withheld = pricing.model.withheld !== null;
    return ranked(
      pricing.model.products.map((p) => ({
        key: p.key,
        name: p.name,
        thumbnailUrl: null,
        platform: null,
        ...NO_AD_NUMBERS,
        orders: p.orders,
        netRevenue: p.revenue,
        cml: withheld ? null : p.cml,
        cmlPct: withheld ? null : p.margin.cml,
      })),
      block,
    );
  }
  if (block.dimension === "creative") {
    const rows = await creativeLeaderboard(filters, 0);
    return ranked(
      rows.map((r) => ({
        key: r.creativeId,
        name: r.name,
        thumbnailUrl: r.thumbnailUrl,
        platform: null,
        spend: r.spend,
        purchases: r.conversions,
        revenue: r.conversionValue,
        roas: r.roas,
        cpa: r.cpa,
      })),
      block,
    );
  }
  if (block.dimension === "product") {
    const rows = await productMix(filters);
    return ranked(
      rows.map((r) => ({
        key: r.productId,
        name: r.productName,
        thumbnailUrl: null,
        platform: null,
        spend: r.spend,
        purchases: r.conversions,
        revenue: null,
        roas: null,
        cpa: null,
      })),
      block,
    );
  }
  const rows = await metricBreakdown(filters, block.dimension === "ad_set" ? "campaign" : "parent_campaign");
  return ranked(
    rows.map((r) => ({
      key: r.key,
      name: r.key,
      thumbnailUrl: null,
      platform: null,
      spend: r.spend,
      purchases: r.conversions,
      revenue: r.conversionValue,
      roas: r.roas,
      cpa: r.cpa,
    })),
    block,
  );
}

/** Every number closed to the reader, all from ONE page: the block says so once instead of tile by tile. */
function closedPage(values: readonly FigureValue[]): string | null {
  const pages = new Set(values.map((v) => v.closed));
  const [only] = pages;
  return pages.size === 1 && only ? only : null;
}

export interface ComputeOptions {
  /** The brand the report belongs to — the ACTIVE brand of this request. */
  brand: string;
  today: string;
  /** Who is looking: a number whose page they can't open is withheld. "all" = freeze everything. */
  see: See;
}

/**
 * A report's numbers, block by block. Blocks run one after another (the pool
 * is one connection in production); two blocks asking a page the same
 * question share the answer.
 */
export async function computeReport(doc: ReportDoc, { brand, today, see }: ComputeOptions): Promise<ReportResults> {
  const { range, prev } = resolveReportRange(doc, today);
  const rate = await brandUsdToSar(brand);
  const src = sources(doc, brand, today, range, prev);

  const blocks: Record<string, BlockResult> = {};
  for (const block of doc.blocks) {
    const gate = blockGates(block);
    if (gate && see !== "all" && !gate.perms.some((p) => see(p))) {
      blocks[block.id] = { kind: "withheld", page: gate.page };
      continue;
    }
    switch (block.kind) {
      case "figures": {
        const figures = await figureValues(block.figures, block, src, range, prev, see);
        const page = closedPage(figures);
        blocks[block.id] = page ? { kind: "withheld", page } : { kind: "figures", figures };
        break;
      }
      case "statement": {
        const rows = await figureValues(block.rows, NO_SCOPE, src, range, prev, see);
        const page = closedPage(rows);
        blocks[block.id] = page ? { kind: "withheld", page } : { kind: "statement", rows };
        break;
      }
      case "trend":
        blocks[block.id] = await trendResult(block, src, range, prev, see);
        break;
      case "table":
        blocks[block.id] = await tableResult(block, src, range, prev, see);
        break;
      case "ranked":
        blocks[block.id] = {
          kind: "ranked",
          rows: await rankedRows(block, filtersOf(block, range, doc.includeExcluded), src),
        };
        break;
      case "pace": {
        // The month the period ends in, whole: the pace Budget · Daily prints.
        const month = range.to.slice(0, 7);
        const { model } = await homeBudget(brand, monthStartIso(month), monthEndIso(month), today);
        const side = (s: (typeof model.card)["spend"]): PaceSide => ({
          plan: s.bar.plan,
          planToDate: s.bar.planToDate,
          actual: s.bar.actual,
          deviation: s.bar.deviation,
          through: s.through,
        });
        blocks[block.id] = {
          kind: "pace",
          month,
          spend: side(model.card.spend),
          revenue: side(model.card.revenue),
          roas: model.card.roas.actual,
          planned: model.card.spend.bar.plan > 0 || model.card.revenue.bar.plan > 0,
        };
        break;
      }
      case "cml": {
        const out = await src.pricing();
        if (!out) {
          blocks[block.id] = {
            kind: "cml",
            setup: false,
            pct: null,
            planPct: null,
            prevPct: null,
            sar: null,
            netRevenueSar: null,
            withheld: null,
          };
          break;
        }
        const { figures: f, hasData } = out.model;
        const note = cmlNote(out);
        blocks[block.id] = {
          kind: "cml",
          setup: true,
          pct: f.cmlPct.value,
          planPct: f.cmlPct.plan,
          prevPct: prev ? f.cmlPct.prev : null,
          sar: f.cml.value,
          netRevenueSar: hasData ? f.netRevenue.value : null,
          withheld: note === "cost" || note === "products" || note === "ads" ? note : null,
        };
        break;
      }
      default:
        blocks[block.id] = { kind: "words" };
    }
  }
  return { range, prev, rate, blocks };
}

const blank = (v: FigureValue, page: string): FigureValue => ({ key: v.key, value: null, previous: null, closed: page });

/** A frozen block as one reader may see it: a number from a page closed to them is taken out, the rest stay. */
function withholdBlock(block: ReportBlock, kept: BlockResult, see: (perm: Permission) => boolean): BlockResult {
  const gate = blockGates(block);
  if (gate && !gate.perms.some((p) => see(p))) return { kind: "withheld", page: gate.page };
  const cut = (values: FigureValue[]) => values.map((v) => (canRead(v.key, see) ? v : blank(v, figureSource(v.key).page)));
  if (kept.kind === "figures") {
    const figures = cut(kept.figures);
    const page = closedPage(figures);
    return page ? { kind: "withheld", page } : { ...kept, figures };
  }
  if (kept.kind === "statement") {
    const rows = cut(kept.rows);
    const page = closedPage(rows);
    return page ? { kind: "withheld", page } : { ...kept, rows };
  }
  if (kept.kind === "trend") {
    if (!canRead(kept.metric, see)) return { kind: "withheld", page: figureSource(kept.metric).page };
    let out = kept;
    if (out.metric2 && !canRead(out.metric2, see)) out = withoutSecond(out);
    // Spend's plan line is Budget's number.
    if (chartPlanSource(out.metric) === "budget" && !canRead("budget_plan", see)) {
      out = { ...out, points: out.points.map(({ plan: _plan, ...p }) => p) };
    }
    return out;
  }
  if (kept.kind === "table") {
    const closed = kept.columns.map((c) => !canRead(c.figure, see));
    if (!closed.some(Boolean)) return kept;
    const columns = kept.columns.map((c, i) => (closed[i] ? { figure: c.figure, closed: figureSource(c.figure).page } : c));
    const pages = new Set(columns.map((c) => c.closed));
    const [only] = pages;
    if (pages.size === 1 && only) return { kind: "withheld", page: only };
    const cut = (cells: TableCell[]) => cells.map((cell, i): TableCell => (closed[i] ? { value: null } : cell));
    return {
      ...kept,
      columns,
      rows: kept.rows.map((r) => ({ ...r, cells: cut(r.cells) })),
      total: kept.total && cut(kept.total),
    };
  }
  return kept;
}

function withoutSecond(kept: Extract<BlockResult, { kind: "trend" }>): Extract<BlockResult, { kind: "trend" }> {
  const { metric2: _metric2, ...rest } = kept;
  return { ...rest, points: kept.points.map(({ second: _second, ...p }) => p) };
}

/**
 * A frozen version as one person may read it in the app: what a page closed
 * to them supplied is withheld, exactly as in the live report.
 */
export function withholdFor(snapshot: ReportSnapshot, see: (perm: Permission) => boolean): ReportSnapshot {
  const blocks: Record<string, BlockResult> = {};
  for (const block of snapshot.doc.blocks) {
    blocks[block.id] = withholdBlock(block, snapshot.results.blocks[block.id] ?? { kind: "words" }, see);
  }
  return { ...snapshot, results: { ...snapshot.results, blocks } };
}

const isCml = (key: ReportFigure) => REPORT_FIGURE_META[key].cml === true;

/** A block without its CML numbers, wherever they sit; nothing left = the block is not shared. */
function withoutCml(block: ReportBlock, kept: BlockResult): BlockResult {
  if (block.kind === "cml") return { kind: "hidden" };
  if (kept.kind === "figures") {
    const figures = kept.figures.filter((f) => !isCml(f.key));
    return figures.length ? { ...kept, figures } : { kind: "hidden" };
  }
  if (kept.kind === "statement") {
    const rows = kept.rows.filter((f) => !isCml(f.key));
    return rows.length ? { ...kept, rows } : { kind: "hidden" };
  }
  if (kept.kind === "trend") {
    if (isCml(kept.metric)) return { kind: "hidden" };
    if (kept.metric2 && isCml(kept.metric2)) return withoutSecond(kept);
  }
  if (kept.kind === "table") {
    const keep = kept.columns.map((c) => !isCml(c.figure));
    if (keep.every(Boolean)) return kept;
    if (!keep.some(Boolean)) return { kind: "hidden" };
    const cut = <T,>(items: T[]) => items.filter((_, i) => keep[i]);
    return {
      ...kept,
      columns: cut(kept.columns),
      rows: kept.rows.map((r) => ({ ...r, cells: cut(r.cells) })),
      total: kept.total && cut(kept.total),
    };
  }
  if (kept.kind === "ranked" && block.kind === "ranked" && block.dimension === "sold") {
    if (REPORT_RANK_META[block.metric].cml) return { kind: "hidden" };
    return { ...kept, rows: kept.rows.map(({ cml: _cml, cmlPct: _cmlPct, ...row }) => row) };
  }
  return kept;
}

/** A version as a public link shows it: everything, less every CML number when the link hides it. */
export function forPublicLink(snapshot: ReportSnapshot, hideCml: boolean): ReportSnapshot {
  if (!hideCml) return snapshot;
  const blocks = { ...snapshot.results.blocks };
  for (const block of snapshot.doc.blocks) {
    const kept = blocks[block.id];
    if (kept) blocks[block.id] = withoutCml(block, kept);
  }
  return { ...snapshot, results: { ...snapshot.results, blocks } };
}
