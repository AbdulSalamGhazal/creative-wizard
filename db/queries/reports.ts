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
import { monthEndIso, monthStartIso } from "@/lib/budget";
import type { DateRangeValue } from "@/lib/date-presets";
import { addDays, dayCount } from "@/lib/period";
import type { Permission } from "@/lib/permissions";
import {
  blockGates,
  resolveReportRange,
  type BlockResult,
  type FigureValue,
  type PaceSide,
  type RankedBlock,
  type RankedRow,
  type ReportBlock,
  type ReportDoc,
  type ReportFigure,
  type ReportResults,
  type ReportSnapshot,
  type TrendPoint,
  type ReportBlockKind,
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
  /** The kinds of block it holds — what a link to it would show. */
  kinds: ReportBlockKind[];
}

export interface ReportVersionRow extends Omit<ReportVersionSummary, "range" | "liveLinks" | "kinds"> {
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
        kinds: [...new Set(snapshot.doc.blocks.map((blk) => blk.kind))],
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

const FIGURE_OF: Record<ReportFigure, keyof Kpis> = {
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

/** The daily series each figure has; revenue is summed off the over-time rows. */
const SERIES_OF: Record<Exclude<ReportFigure, "revenue">, CompareMetric> = {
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

type Scoped = Extract<ReportBlock, { platforms: unknown }>;

function filtersOf(block: Scoped, range: DateRangeValue, includeExcluded: boolean): KpiFilters {
  return {
    from: range.from,
    to: range.to,
    platforms: block.platforms.length ? block.platforms : undefined,
    productIds: block.productIds.length ? block.productIds : undefined,
    includeExcluded,
  };
}

async function dailySeries(filters: KpiFilters, metric: ReportFigure): Promise<Map<string, number | null>> {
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

const SUMS = new Set<ReportFigure>(["spend", "revenue", "purchases", "impressions", "clicks"]);

async function trendPoints(
  block: Extract<ReportBlock, { kind: "trend" }>,
  range: DateRangeValue,
  prev: DateRangeValue | null,
  includeExcluded: boolean,
): Promise<TrendPoint[]> {
  const now = await dailySeries(filtersOf(block, range, includeExcluded), block.metric);
  const before = prev ? await dailySeries(filtersOf(block, prev, includeExcluded), block.metric) : null;
  // A day with no record is 0 for a sum and unknown for a ratio.
  const gap = SUMS.has(block.metric) ? 0 : null;
  return Array.from({ length: dayCount(range.from, range.to) }, (_, i) => {
    const date = addDays(range.from, i);
    return {
      date,
      value: now.get(date) ?? gap,
      previous: before && prev ? (before.get(addDays(prev.from, i)) ?? gap) : null,
    };
  });
}

function ranked(rows: RankedRow[], block: RankedBlock): RankedRow[] {
  const value = (r: RankedRow) => r[block.metric];
  const known = rows.filter((r) => value(r) != null && (r.spend ?? 0) > 0);
  // Cost per purchase: the lowest first. Everything else: the highest first.
  known.sort((a, b) => (block.metric === "cpa" ? value(a)! - value(b)! : value(b)! - value(a)!));
  return known.slice(0, block.limit);
}

async function rankedRows(block: RankedBlock, filters: KpiFilters): Promise<RankedRow[]> {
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

export interface ComputeOptions {
  /** The brand the report belongs to — the ACTIVE brand of this request. */
  brand: string;
  today: string;
  /** Who is looking: a block whose page they can't open is withheld. "all" = freeze everything. */
  see: "all" | ((perm: Permission) => boolean);
}

/**
 * A report's numbers, block by block. Blocks run one after another (the pool
 * is one connection in production); two blocks asking the same question share
 * the answer.
 */
export async function computeReport(doc: ReportDoc, { brand, today, see }: ComputeOptions): Promise<ReportResults> {
  const { range, prev } = resolveReportRange(doc, today);
  const rate = await brandUsdToSar(brand);
  const memo = new Map<string, Promise<Kpis>>();
  const totals = (filters: KpiFilters) => {
    const key = JSON.stringify(filters);
    if (!memo.has(key)) memo.set(key, kpis(filters));
    return memo.get(key)!;
  };

  const blocks: Record<string, BlockResult> = {};
  for (const block of doc.blocks) {
    const gate = blockGates(block);
    if (gate && see !== "all" && !gate.perms.some((p) => see(p))) {
      blocks[block.id] = { kind: "withheld", page: gate.page };
      continue;
    }
    switch (block.kind) {
      case "figures": {
        const now = await totals(filtersOf(block, range, doc.includeExcluded));
        const before = prev ? await totals(filtersOf(block, prev, doc.includeExcluded)) : null;
        const figures: FigureValue[] = block.figures.map((key) => ({
          key,
          value: now[FIGURE_OF[key]],
          previous: before ? before[FIGURE_OF[key]] : null,
        }));
        blocks[block.id] = { kind: "figures", figures };
        break;
      }
      case "trend":
        blocks[block.id] = {
          kind: "trend",
          metric: block.metric,
          points: await trendPoints(block, range, prev, doc.includeExcluded),
        };
        break;
      case "ranked":
        blocks[block.id] = {
          kind: "ranked",
          rows: await rankedRows(block, filtersOf(block, range, doc.includeExcluded)),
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
        const out = await pricingResults(range.from, range.to, "then", { brand, compare: prev !== null });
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
        const { figures: f, withheld, hasData } = out.model;
        blocks[block.id] = {
          kind: "cml",
          setup: true,
          pct: f.cmlPct.value,
          planPct: f.cmlPct.plan,
          prevPct: prev ? f.cmlPct.prev : null,
          sar: f.cml.value,
          netRevenueSar: hasData ? f.netRevenue.value : null,
          withheld: withheld ? (withheld.units > 0 ? "cost" : "products") : f.cmlPct.value === null && hasData ? "ads" : null,
        };
        break;
      }
      default:
        blocks[block.id] = { kind: "words" };
    }
  }
  return { range, prev, rate, blocks };
}

/**
 * A frozen version as one person may read it in the app: a block whose page
 * is closed to them is withheld, exactly as in the live report.
 */
export function withholdFor(snapshot: ReportSnapshot, see: (perm: Permission) => boolean): ReportSnapshot {
  const blocks: Record<string, BlockResult> = {};
  for (const block of snapshot.doc.blocks) {
    const gate = blockGates(block);
    const kept = snapshot.results.blocks[block.id] ?? { kind: "words" };
    blocks[block.id] = gate && !gate.perms.some((p) => see(p)) ? { kind: "withheld", page: gate.page } : kept;
  }
  return { ...snapshot, results: { ...snapshot.results, blocks } };
}

/** A version as a public link shows it: everything, less CML when the link hides it. */
export function forPublicLink(snapshot: ReportSnapshot, hideCml: boolean): ReportSnapshot {
  if (!hideCml) return snapshot;
  const blocks = { ...snapshot.results.blocks };
  for (const block of snapshot.doc.blocks) if (block.kind === "cml") blocks[block.id] = { kind: "hidden" };
  return { ...snapshot, results: { ...snapshot.results, blocks } };
}
