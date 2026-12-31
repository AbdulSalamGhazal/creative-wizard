import { randomBytes } from "node:crypto";
import { cache } from "react";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts, reportLinks, reportVersions, reports, users } from "@/db/schema";
import { brandUsdToSar } from "@/db/queries/fx";
import { homeBudget } from "@/db/queries/home";
import {
  compareSideSeries,
  creativeLeaderboard,
  kpis,
  metricBreakdown,
  metricOverTime,
  productMix,
  type CompareMetric,
  type KpiFilters,
  type Kpis,
} from "@/db/queries/performance";
import { pricingResults } from "@/db/queries/price-structure-actual";
import { storeInsightsDaily, storeInsightsKpis, type StoreInsightsKpis } from "@/db/queries/store-insights";
import { monthEndIso, monthStartIso } from "@/lib/budget";
import type { DateRangeValue } from "@/lib/date-presets";
import { addDays, dayCount } from "@/lib/period";
import type { Permission } from "@/lib/permissions";
import { aov, deliveryRate } from "@/lib/store-insights";
import {
  REPORT_FIGURE_META,
  REPORT_RANK_META,
  blockGates,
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
  type ReportFigure,
  type ReportFigureNote,
  type ReportShown,
  type ReportResults,
  type ReportSnapshot,
  type TrendPoint,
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

/** The daily series each ad figure has; revenue is summed off the over-time rows. */
const SERIES_OF: Record<Exclude<ReportAdFigure, "revenue">, CompareMetric> = {
  spend: "spend",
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

async function adSeries(filters: KpiFilters, metric: ReportAdFigure): Promise<Map<string, number | null>> {
  if (metric === "revenue") {
    const rows = await metricOverTime(filters, "platform");
    const out = new Map<string, number | null>();
    for (const r of rows) {
      if (r.conversionValue == null) continue;
      out.set(r.date, (out.get(r.date) ?? 0) + r.conversionValue);
    }
    return out;
  }
  const key = SERIES_OF[metric];
  const series = await compareSideSeries({ ...filters, metrics: [key] });
  return new Map((series.get(key) ?? []).map((p) => [p.date, p.value]));
}

/** A day with no record is 0 for a sum and unknown for a ratio. */
const SUMS = new Set<ReportFigure>(["spend", "revenue", "purchases", "impressions", "clicks", "orders", "sales"]);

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

/** One figure by day, as its page has it. Only an ad figure has the period before by day. */
async function dailyValues(
  key: ReportFigure,
  scope: Scope,
  src: Sources,
  r: DateRangeValue,
  current: boolean,
): Promise<Map<string, number | null>> {
  if (isAdFigure(key)) return adSeries(src.scopeOf(scope, r), key);
  if (!current || scopeIsOn(scope)) return new Map();
  if (REPORT_FIGURE_META[key].source === "store") {
    const days = await src.storeDays();
    return new Map(
      days.map((d) => [d.day, key === "orders" ? d.orders : key === "sales" ? d.revenue : aov(d.revenue, d.orders)]),
    );
  }
  const pricing = await src.pricing();
  if (!pricing) return new Map();
  return new Map(
    pricing.model.days.map((d) => {
      if (key === "net_revenue") return [d.day, d.netRevenue];
      // A day's CML counts once every unit has a cost and that day's ads are in.
      const known = d.complete && d.adsUploaded;
      if (key === "cml") return [d.day, known ? d.cml : null];
      return [d.day, known && d.netRevenue > 0 ? d.cml / d.netRevenue : null];
    }),
  );
}

async function trendResult(
  block: Extract<ReportBlock, { kind: "trend" }>,
  src: Sources,
  range: DateRangeValue,
  prev: DateRangeValue | null,
  see: See,
): Promise<BlockResult> {
  if (!canRead(block.metric, see)) return { kind: "withheld", page: figureSource(block.metric).page };
  const second = block.metric2 && canRead(block.metric2, see) ? block.metric2 : undefined;
  const now = await dailyValues(block.metric, block, src, range, true);
  // Two lines already fill the chart: the period before is drawn for one only.
  const before = prev && !second ? await dailyValues(block.metric, block, src, prev, false) : null;
  const other = second ? await dailyValues(second, block, src, range, true) : null;
  const gap = (key: ReportFigure) => (SUMS.has(key) ? 0 : null);
  const points: TrendPoint[] = Array.from({ length: dayCount(range.from, range.to) }, (_, i) => {
    const date = addDays(range.from, i);
    return {
      date,
      value: now.size ? (now.get(date) ?? gap(block.metric)) : null,
      previous: before?.size && prev ? (before.get(addDays(prev.from, i)) ?? gap(block.metric)) : null,
      ...(second && other ? { second: other.size ? (other.get(date) ?? gap(second)) : null } : {}),
    };
  });
  return { kind: "trend", metric: block.metric, ...(second ? { metric2: second } : {}), points };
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
    if (kept.metric2 && !canRead(kept.metric2, see)) return withoutSecond(kept);
  }
  return kept;
}

function withoutSecond(kept: Extract<BlockResult, { kind: "trend" }>): BlockResult {
  return { kind: "trend", metric: kept.metric, points: kept.points.map(({ second: _second, ...p }) => p) };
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
