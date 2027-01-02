import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

/**
 * Reports (2026-12-30): a report is a recipe that reads the pages' own
 * numbers, a version freezes them whole, and a public link shows ONE version
 * to whoever holds its address — until it is switched off, ends, or the
 * version or report behind it is deleted.
 */
const USER_ID = "11111111-1111-1111-1111-111111111111";
let grants: "all" | Set<string> = "all";
vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requirePermission: vi.fn(async () => ({ id: USER_ID, role: "editor", permissions: [] })),
  requireAuth: vi.fn(async () => ({ id: USER_ID, role: "editor", permissions: [] })),
  auth: vi.fn(async () => ({ id: USER_ID, role: "editor", permissions: [] })),
  can: vi.fn((_user: unknown, perm: string) => grants === "all" || grants.has(perm)),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditEvents, reportLinks, reports, reportVersions, storeOrders } from "@/db/schema";
import * as XLSX from "xlsx";
import {
  createReport,
  createReportLink,
  exportReportTable,
  deleteReport,
  deleteReportVersion,
  saveReport,
  saveReportVersion,
  updateReportLink,
} from "@/app/actions/report";
import {
  computeReport,
  forPublicLink,
  getReport,
  getReportVersion,
  listReportLinks,
  listReports,
  listReportVersions,
  publicReportByToken,
  withholdFor,
} from "@/db/queries/reports";
import {
  newBlock,
  templateDoc,
  type BlockResult,
  type FigureValue,
  type FiguresBlock,
  type RankedBlock,
  type ReportDoc,
  type StatementBlock,
  type TableBlock,
  type TextBlock,
  type TrendBlock,
} from "@/lib/reports";
import { resetAndSeed } from "./fixtures";

const PERIOD = "custom:2026-01-01..2026-01-03";

beforeAll(async () => {
  await resetAndSeed();
});

beforeEach(async () => {
  grants = "all";
  await db.delete(reports);
  await db.delete(auditEvents).where(eq(auditEvents.entityType, "report"));
});

const figures = { ...(newBlock("figures") as FiguresBlock), figures: ["spend", "revenue", "roas", "purchases"] as FiguresBlock["figures"] };
const ranked = { ...(newBlock("ranked") as RankedBlock), limit: 5 };
const cml = newBlock("cml");
const pace = newBlock("pace");
const text: TextBlock = { ...(newBlock("text") as TextBlock), body: "First words" };

function doc(patch: Partial<ReportDoc> = {}): ReportDoc {
  return { ...templateDoc("blank"), period: PERIOD, compare: "none", blocks: [figures, ranked, pace, cml, text], ...patch };
}

async function fresh(data: ReportDoc = doc()) {
  const created = await createReport({ name: "Weekly", template: "blank" });
  if (!created.ok || !created.id) throw new Error(created.error);
  const saved = await saveReport({ id: created.id, revision: 1, name: "Weekly", data, refill: true });
  if (!saved.ok) throw new Error(saved.error);
  return { id: created.id, revision: saved.revision, results: saved.results! };
}

const figure = (results: { blocks: Record<string, unknown> }, key: string) => {
  const block = results.blocks[figures.id] as { kind: string; figures: Array<{ key: string; value: number | null }> };
  return block.figures.find((f) => f.key === key)?.value;
};

describe("a report reads the pages' own numbers", () => {
  it("counts excluded records by default, and leaves them out when told to", async () => {
    const counted = await fresh();
    expect(figure(counted.results, "spend")).toBe(1400);
    const left = await saveReport({
      id: counted.id,
      revision: counted.revision,
      name: "Weekly",
      data: doc({ includeExcluded: false }),
      refill: true,
    });
    if (!left.ok) throw new Error(left.error);
    expect(figure(left.results!, "spend")).toBe(400);
    // Weighted from component sums: (500 + 500 + 1000) / (100 + 100 + 200), never a mean of 5, 5, 5… by luck.
    expect(figure(left.results!, "roas")).toBe(5);
    expect(figure(left.results!, "purchases")).toBe(40);
  });

  it("ranks by the chosen metric, and never reads another brand", async () => {
    const { results } = await fresh();
    const block = results.blocks[ranked.id] as { kind: "ranked"; rows: Array<{ name: string; spend: number }> };
    expect(block.rows.map((r) => r.name)).toEqual(["A-Creative-2", "A-Creative-1"]);
    expect(block.rows.map((r) => r.spend)).toEqual([1000, 400]);
    expect(JSON.stringify(results)).not.toContain("B-Creative-1");
    expect(JSON.stringify(results)).not.toContain("777");
  });

  it("a brand with no plan and no pricing setup gets a designed answer, not an error", async () => {
    const { results } = await fresh();
    expect(results.blocks[pace.id]).toMatchObject({ kind: "pace", planned: false });
    expect(results.blocks[cml.id]).toMatchObject({ kind: "cml", setup: false });
    expect(results.blocks[text.id]).toEqual({ kind: "words" });
  });

  it("withholds a block whose page is closed to the viewer, live and saved alike", async () => {
    const live = await computeReport(doc(), {
      brand: ACCOUNT_A,
      today: "2026-01-04",
      see: (p) => p === "open.budget_daily",
    });
    expect(live.blocks[figures.id]).toEqual({ kind: "withheld", page: "Ads" });
    expect(live.blocks[ranked.id]).toEqual({ kind: "withheld", page: "Ads" });
    expect(live.blocks[cml.id]).toEqual({ kind: "withheld", page: "Pricing" });
    expect(live.blocks[pace.id]).toMatchObject({ kind: "pace" });

    const { id } = await fresh();
    const saved = await saveReportVersion({ reportId: id, label: "" });
    const version = await getReportVersion(ACCOUNT_A, id, saved.versionId!);
    // Frozen for everyone, whoever saved it…
    expect(version!.snapshot.results.blocks[figures.id]).toMatchObject({ kind: "figures" });
    // …and cut to the reader in the app.
    const cut = withholdFor(version!.snapshot, () => false);
    expect(cut.results.blocks[figures.id]).toEqual({ kind: "withheld", page: "Ads" });
    expect(cut.results.blocks[text.id]).toEqual({ kind: "words" });
  });
});

describe("one block, numbers from several pages (2026-12-31)", () => {
  const mixed: FiguresBlock = { ...(newBlock("figures") as FiguresBlock), figures: ["spend", "orders", "sales", "net_revenue", "cml_pct"] };
  const statement: StatementBlock = { ...(newBlock("statement") as StatementBlock), rows: ["spend", "orders", "cml"], columns: ["plan", "previous"] };
  const onlyCml: FiguresBlock = { ...(newBlock("figures") as FiguresBlock), figures: ["cml", "plan_cml_pct"] };
  const chart: TrendBlock = { ...(newBlock("trend") as TrendBlock), metric: "spend", metric2: "orders" };
  const blocks = [mixed, statement, onlyCml, chart];
  const of = (results: { blocks: Record<string, BlockResult> }, block: { id: string }) => {
    const r = results.blocks[block.id]!;
    const values: FigureValue[] = r.kind === "figures" ? r.figures : r.kind === "statement" ? r.rows : [];
    return Object.fromEntries(values.map((f) => [f.key, f]));
  };

  beforeEach(async () => {
    await db.delete(storeOrders);
    await db.insert(storeOrders).values([
      { accountId: ACCOUNT_A, orderId: "R-1", orderDate: "2026-01-01", totalAmount: "300.00" },
      { accountId: ACCOUNT_A, orderId: "R-2", orderDate: "2026-01-02", totalAmount: "100.00" },
      { accountId: ACCOUNT_B, orderId: "R-9", orderDate: "2026-01-02", totalAmount: "777.00" },
    ]);
  });

  it("each number is its own page's: ads in USD, the store's orders, and Pricing saying it has no setup", async () => {
    const results = await computeReport(doc({ blocks }), { brand: ACCOUNT_A, today: "2026-01-04", see: "all" });
    const f = of(results, mixed);
    expect(f.spend!.value).toBe(1400);
    expect(f.orders!.value).toBe(2);
    expect(f.sales!.value).toBe(400);
    expect(f.net_revenue).toMatchObject({ value: null, note: "setup" });
    expect(f.cml_pct).toMatchObject({ value: null, note: "setup" });
    const lines = of(results, statement);
    expect(lines.spend!.value).toBe(1400);
    expect(lines.orders!.value).toBe(2);
  });

  it("a chart's second line is the other page's days", async () => {
    const results = await computeReport(doc({ blocks }), { brand: ACCOUNT_A, today: "2026-01-04", see: "all" });
    const trend = results.blocks[chart.id] as Extract<BlockResult, { kind: "trend" }>;
    expect(trend.metric2).toBe("orders");
    expect(trend.points.map((p) => p.second)).toEqual([1, 1, 0]);
    expect(trend.points.reduce((s, p) => s + (p.value ?? 0), 0)).toBe(1400);
  });

  it("a closed page takes out ITS numbers and leaves the rest, live and saved alike", async () => {
    const adsOnly = (p: string) => p === "open.ads";
    const live = await computeReport(doc({ blocks }), { brand: ACCOUNT_A, today: "2026-01-04", see: adsOnly });
    const f = of(live, mixed);
    expect(f.spend!.value).toBe(1400);
    expect(f.orders).toEqual({ key: "orders", value: null, previous: null, closed: "Store" });
    expect(f.net_revenue).toMatchObject({ value: null, closed: "Pricing" });
    // Nothing left to read: the block says so once.
    expect(live.blocks[onlyCml.id]).toEqual({ kind: "withheld", page: "Pricing" });
    // The chart keeps the line the reader may see.
    expect(live.blocks[chart.id]).toMatchObject({ kind: "trend", metric: "spend" });
    expect((live.blocks[chart.id] as { metric2?: string }).metric2).toBeUndefined();
    expect(JSON.stringify(live.blocks[chart.id])).not.toContain("second");

    const { id } = await fresh(doc({ blocks }));
    const saved = await saveReportVersion({ reportId: id, label: "" });
    const version = (await getReportVersion(ACCOUNT_A, id, saved.versionId!))!;
    expect(of(version.snapshot.results, mixed).orders!.value).toBe(2);
    const cut = withholdFor(version.snapshot, adsOnly);
    expect(of(cut.results, mixed).spend!.value).toBe(1400);
    expect(of(cut.results, mixed).orders).toEqual({ key: "orders", value: null, previous: null, closed: "Store" });
    expect(cut.results.blocks[onlyCml.id]).toEqual({ kind: "withheld", page: "Pricing" });
    expect(JSON.stringify(cut.results.blocks[chart.id])).not.toContain("second");
  });

  it("a platform filter cuts the ad numbers and silences the rest, never printing them unfiltered", async () => {
    const cutBlock: FiguresBlock = { ...mixed, platforms: ["tiktok"] };
    const results = await computeReport(doc({ blocks: [cutBlock] }), { brand: ACCOUNT_A, today: "2026-01-04", see: "all" });
    const f = of(results, cutBlock);
    expect(f.spend!.value).not.toBe(1400);
    expect(f.orders).toEqual({ key: "orders", value: null, previous: null, note: "filter" });
  });

  it("a link that hides CML takes every CML number out, wherever it sits, and nothing else", async () => {
    const { id } = await fresh(doc({ blocks: [...blocks, cml] }));
    const saved = await saveReportVersion({ reportId: id, label: "" });
    const version = (await getReportVersion(ACCOUNT_A, id, saved.versionId!))!;
    const shown = forPublicLink(version.snapshot, true);
    expect(Object.keys(of(shown.results, mixed))).toEqual(["spend", "orders", "sales", "net_revenue"]);
    expect(Object.keys(of(shown.results, statement))).toEqual(["spend", "orders"]);
    expect(shown.results.blocks[onlyCml.id]).toEqual({ kind: "hidden" });
    expect(shown.results.blocks[cml.id]).toEqual({ kind: "hidden" });
    expect(Object.keys(of(forPublicLink(version.snapshot, false).results, mixed))).toContain("cml_pct");
  });
});

describe("a table: one row per day, week, platform or thing (2026-12-31)", () => {
  type TableResult = Extract<BlockResult, { kind: "table" }>;
  const table = (patch: Partial<TableBlock>): TableBlock => ({ ...(newBlock("table") as TableBlock), ...patch });
  const col = (figure: TableBlock["columns"][number]["figure"], ...beside: TableBlock["columns"][number]["beside"]) => ({ figure, beside });
  const run = async (block: TableBlock, patch: Partial<ReportDoc> = {}, see: "all" | ((p: string) => boolean) = "all") =>
    (await computeReport(doc({ blocks: [block], ...patch }), { brand: ACCOUNT_A, today: "2026-01-04", see })).blocks[block.id]!;
  const values = (r: TableResult, i: number) => r.rows.map((row) => row.cells[i]!.value);
  /** The KPI tiles' own answer for one day: what a day's row must equal. */
  const dayTiles = async (day: string) => {
    const block = { ...figures, id: crypto.randomUUID() };
    const results = await computeReport(doc({ period: `custom:${day}..${day}`, blocks: [block] }), {
      brand: ACCOUNT_A,
      today: "2026-01-04",
      see: "all",
    });
    const tiles = results.blocks[block.id] as Extract<BlockResult, { kind: "figures" }>;
    return Object.fromEntries(tiles.figures.map((f) => [f.key, f.value]));
  };

  beforeEach(async () => {
    await db.delete(storeOrders);
    await db.insert(storeOrders).values([
      { accountId: ACCOUNT_A, orderId: "R-1", orderDate: "2026-01-01", totalAmount: "300.00" },
      { accountId: ACCOUNT_A, orderId: "R-2", orderDate: "2026-01-02", totalAmount: "100.00" },
      { accountId: ACCOUNT_B, orderId: "R-9", orderDate: "2026-01-02", totalAmount: "777.00" },
    ]);
  });

  it("by day: every row is that day's own tiles, ads beside the store, and the total is the period's", async () => {
    const block = table({ rows: "day", columns: [col("spend"), col("roas"), col("orders"), col("sales")] });
    const r = (await run(block)) as TableResult;
    expect(r.rows.map((x) => x.key)).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    expect(values(r, 0).reduce((a, b) => a! + b!, 0)).toBe(1400);
    for (const [i, day] of ["2026-01-01", "2026-01-02", "2026-01-03"].entries()) {
      const tiles = await dayTiles(day);
      expect(r.rows[i]!.cells[0]!.value).toBe(tiles.spend ?? 0);
      // A rate is the day's own weighted rate, never worked out here.
      expect(r.rows[i]!.cells[1]!.value).toBe(tiles.roas ?? null);
    }
    expect(values(r, 2)).toEqual([1, 1, 0]);
    expect(values(r, 3)).toEqual([300, 100, 0]);
    expect(r.total!.map((c) => c.value)).toEqual([1400, (await run(table({ rows: "day", columns: [col("roas")] })) as TableResult).total![0]!.value, 2, 400]);
    expect(JSON.stringify(r)).not.toContain("777");
  });

  it("a week is ONE weighted group of its days (Sunday weeks, clipped to the period), never its days' rates averaged", async () => {
    const block = table({ rows: "week", columns: [col("spend"), col("roas"), col("orders")] });
    const r = (await run(block)) as TableResult;
    // Jan 1 2026 is a Thursday: the three days sit in the week of Sunday Dec 28.
    expect(r.rows.map((x) => [x.key, x.label])).toEqual([["2025-12-28", "2026-01-01..2026-01-03"]]);
    expect(r.rows[0]!.cells.map((c) => c.value)).toEqual(r.total!.map((c) => c.value));
    const month = (await run(table({ rows: "month", columns: [col("spend")] }))) as TableResult;
    expect(month.rows.map((x) => [x.key, x.cells[0]!.value])).toEqual([["2026-01-01", 1400]]);
  });

  it("the comparison lines up row by row: a period one day earlier puts yesterday beside today", async () => {
    const block = table({ rows: "day", columns: [col("spend", "previous", "change_pct"), col("orders", "previous")] });
    const r = (await run(block, { compare: "custom", compareFrom: "2025-12-31" })) as TableResult;
    const spend = values(r, 0);
    expect(r.rows.map((x) => x.cells[0]!.previous)).toEqual([0, spend[0], spend[1]]);
    expect(r.rows.map((x) => x.cells[1]!.previous)).toEqual([0, 1, 1]);
    expect(r.total![0]!.previous).toBe(spend[0]! + spend[1]!);
    // The same shift, by week: the earlier period's days land on the week they are compared with.
    const week = (await run(table({ rows: "week", columns: [col("spend", "previous")] }), { compare: "custom", compareFrom: "2025-12-31" })) as TableResult;
    expect(week.rows[0]!.cells[0]).toEqual({ value: 1400, previous: spend[0]! + spend[1]! });
    // No comparison, or a column that never asked: nothing is carried.
    const none = (await run(table({ rows: "day", columns: [col("spend", "previous")] }))) as TableResult;
    expect(none.rows[0]!.cells[0]).toEqual({ value: spend[0] });
  });

  it("by platform and by creative: each group weighted on its own, biggest first, never another brand", async () => {
    const platforms = (await run(table({ rows: "platform", columns: [col("spend"), col("roas")], sort: { by: "spend", dir: "desc" } }))) as TableResult;
    expect(values(platforms, 0).reduce((a, b) => a! + b!, 0)).toBe(1400);
    expect(values(platforms, 0)).toEqual([...values(platforms, 0)].sort((a, b) => b! - a!));
    const creatives = (await run(table({ rows: "creative", columns: [col("spend"), col("purchases")], sort: { by: "spend", dir: "desc" } }))) as TableResult;
    expect(creatives.rows.map((x) => [x.label, x.cells[0]!.value])).toEqual([
      ["A-Creative-2", 1000],
      ["A-Creative-1", 400],
    ]);
    expect(JSON.stringify(creatives)).not.toContain("B-Creative-1");
    const asc = (await run(table({ rows: "creative", columns: [col("spend")], sort: { by: "row", dir: "asc" } }))) as TableResult;
    expect(asc.rows.map((x) => x.label)).toEqual(["A-Creative-1", "A-Creative-2"]);
    for (const rows of ["campaign", "ad_set", "product", "landing_page"] as const) {
      const r = (await run(table({ rows, columns: [col("spend")], sort: { by: "spend", dir: "desc" } }))) as TableResult;
      expect(r.kind).toBe("table");
      if (rows !== "campaign") expect(values(r, 0).reduce((a, b) => a! + b!, 0)).toBe(1400);
    }
  });

  it("excluded records and a platform filter cut the ad columns; the filter silences the rest", async () => {
    const block = table({ rows: "day", columns: [col("spend"), col("orders")] });
    const left = (await run(block, { includeExcluded: false })) as TableResult;
    expect(values(left, 0).reduce((a, b) => a! + b!, 0)).toBe(400);
    const cut = (await run({ ...block, platforms: ["tiktok"] })) as TableResult;
    expect(cut.columns[1]).toEqual({ figure: "orders", note: "filter" });
    expect(values(cut, 1)).toEqual([null, null, null]);
    expect(cut.total![1]).toEqual({ value: null });
  });

  it("a closed page takes out ITS columns, live and saved alike; campaigns need Campaigns", async () => {
    const block = table({ rows: "day", columns: [col("spend"), col("orders"), col("net_revenue")] });
    const adsOnly = (p: string) => p === "open.ads";
    const live = (await run(block, {}, adsOnly)) as TableResult;
    expect(live.columns).toEqual([{ figure: "spend" }, { figure: "orders", closed: "Store" }, { figure: "net_revenue", closed: "Pricing" }]);
    expect(values(live, 1)).toEqual([null, null, null]);
    expect(values(live, 0).reduce((a, b) => a! + b!, 0)).toBe(1400);
    expect(await run(table({ rows: "day", columns: [col("orders")] }), {}, adsOnly)).toEqual({ kind: "withheld", page: "Store" });
    expect(await run(table({ rows: "campaign", columns: [col("spend")], sort: { by: "spend", dir: "desc" } }), {}, adsOnly)).toEqual({
      kind: "withheld",
      page: "Campaigns",
    });

    const { id } = await fresh(doc({ blocks: [block] }));
    const saved = await saveReportVersion({ reportId: id, label: "" });
    const version = (await getReportVersion(ACCOUNT_A, id, saved.versionId!))!;
    const frozen = version.snapshot.results.blocks[block.id] as TableResult;
    expect(values(frozen, 1)).toEqual([1, 1, 0]);
    const cut = withholdFor(version.snapshot, adsOnly).results.blocks[block.id] as TableResult;
    expect(cut.columns[1]).toEqual({ figure: "orders", closed: "Store" });
    expect(values(cut, 1)).toEqual([null, null, null]);
    expect(cut.total![1]).toEqual({ value: null });
    expect(values(cut, 0)).toEqual(values(frozen, 0));
  });

  it("a link that hides CML takes the CML columns out of a table and keeps the rest", async () => {
    const block = table({ rows: "day", columns: [col("spend"), col("cml"), col("cml_pct")] });
    const onlyCml = table({ rows: "day", columns: [col("cml")] });
    const { id } = await fresh(doc({ blocks: [block, onlyCml] }));
    const saved = await saveReportVersion({ reportId: id, label: "" });
    const version = (await getReportVersion(ACCOUNT_A, id, saved.versionId!))!;
    const shown = forPublicLink(version.snapshot, true).results;
    const kept = shown.blocks[block.id] as TableResult;
    expect(kept.columns.map((c) => c.figure)).toEqual(["spend"]);
    expect(kept.rows.every((r) => r.cells.length === 1)).toBe(true);
    expect(kept.total).toHaveLength(1);
    expect(shown.blocks[onlyCml.id]).toEqual({ kind: "hidden" });
  });

  it("downloads as an Excel file with the same numbers, cut to the person asking", async () => {
    const block = table({ title: "Day by day", rows: "day", columns: [col("spend"), col("orders")] });
    const { id } = await fresh(doc({ blocks: [block] }));
    const read = (base64: string) => {
      const book = XLSX.read(base64, { type: "base64" });
      return XLSX.utils.sheet_to_json<Array<string | number | null>>(book.Sheets[book.SheetNames[0]!]!, { header: 1, defval: null });
    };
    const file = await exportReportTable({ reportId: id, blockId: block.id });
    if (!file.ok) throw new Error(file.error);
    expect(file.fileName).toBe("Weekly - Day by day.xlsx");
    const rows = read(file.base64);
    expect(rows[0]).toEqual(["Day", "Spend (USD)", "Orders"]);
    expect(rows.slice(1, 4).map((r) => r[0])).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    expect(rows.slice(1, 4).map((r) => r[2])).toEqual([1, 1, 0]);
    expect(rows[4]).toEqual(["Total", 1400, 2]);

    grants = new Set(["open.reports", "open.ads"]);
    const cut = await exportReportTable({ reportId: id, blockId: block.id });
    if (!cut.ok) throw new Error(cut.error);
    expect(read(cut.base64)[4]).toEqual(["Total", 1400, null]);
    grants = "all";

    const saved = await saveReportVersion({ reportId: id, label: "" });
    const frozen = await exportReportTable({ reportId: id, versionId: saved.versionId!, blockId: block.id });
    expect(frozen.ok && read(frozen.base64)[4]).toEqual(["Total", 1400, 2]);
    expect(await exportReportTable({ reportId: id, blockId: crypto.randomUUID() })).toMatchObject({ ok: false });
  });
});

describe("a chart's looks read the same numbers (2026-12-31)", () => {
  type Trend = Extract<BlockResult, { kind: "trend" }>;
  const chart = (patch: Partial<TrendBlock>): TrendBlock => ({ ...(newBlock("trend") as TrendBlock), ...patch });
  const run = async (block: TrendBlock, patch: Partial<ReportDoc> = {}) =>
    (await computeReport(doc({ blocks: [block], ...patch }), { brand: ACCOUNT_A, today: "2026-01-04", see: "all" })).blocks[block.id] as Trend;

  it("split by platform: the series add back up to the whole, point by point", async () => {
    const whole = await run(chart({ metric: "spend" }));
    const split = await run(chart({ metric: "spend", split: "platform", look: "stacked" }));
    expect(split.series!.length).toBeGreaterThan(0);
    expect(split.points.map((p) => Object.values(p.split!).reduce((a, b) => a! + (b ?? 0), 0))).toEqual(whole.points.map((p) => p.value));
  });

  it("one point per week is one weighted group; a running total ends on the period's sum", async () => {
    const week = await run(chart({ metric: "roas", bucket: "week" }));
    expect(week.points).toHaveLength(1);
    expect(week.points[0]).toMatchObject({ date: "2026-01-01", to: "2026-01-03" });
    const running = await run(chart({ metric: "spend", running: true }));
    expect(running.points.at(-1)!.value).toBe(1400);
    expect(running.points.map((p) => p.value)).toEqual([...running.points.map((p) => p.value)].sort((a, b) => a! - b!));
  });

  it("the comparison is drawn unless the chart leaves it out", async () => {
    const compared = { compare: "custom" as const, compareFrom: "2025-12-31" };
    const drawn = await run(chart({ metric: "spend" }), compared);
    expect(drawn.points.map((p) => p.previous)).toEqual([0, drawn.points[0]!.value, drawn.points[1]!.value]);
    const left = await run(chart({ metric: "spend", hideCompare: true }), compared);
    expect(left.points.every((p) => p.previous === null)).toBe(true);
  });
});

describe("saving", () => {
  it("a save based on an older revision is refused, never merged", async () => {
    const { id, revision } = await fresh();
    const stale = await saveReport({ id, revision: revision - 1, name: "Mine", data: doc(), refill: false });
    expect(stale).toMatchObject({ ok: false, conflict: true });
    expect((await getReport(ACCOUNT_A, id))!.name).toBe("Weekly");
  });

  it("an autosave writes no history line; a rename writes one", async () => {
    const { id, revision } = await fresh();
    const renamed = await saveReport({ id, revision, name: "Weekly review", data: doc(), refill: false });
    expect(renamed.ok).toBe(true);
    const actions = (await db.select({ a: auditEvents.action }).from(auditEvents).where(eq(auditEvents.entityId, id))).map(
      (r) => r.a,
    );
    expect(actions.sort()).toEqual(["report.create", "report.rename"]);
  });

  it("needs its grant, and a public link needs its own", async () => {
    const { id, revision } = await fresh();
    await saveReportVersion({ reportId: id, label: "" });
    const [version] = await listReportVersions(ACCOUNT_A, id);

    grants = new Set(["open.reports", "reports.edit"]);
    expect((await createReportLink({ reportId: id, versionId: version!.id, days: 30, hideCml: false })).ok).toBe(false);
    expect(await listReportLinks(ACCOUNT_A, id)).toEqual([]);

    grants = new Set(["open.reports", "reports.share"]);
    expect((await saveReport({ id, revision, name: "No", data: doc(), refill: false })).ok).toBe(false);
    expect((await saveReportVersion({ reportId: id, label: "" })).ok).toBe(false);
    expect((await deleteReport({ id })).ok).toBe(false);
    expect((await createReportLink({ reportId: id, versionId: version!.id, days: 30, hideCml: false })).ok).toBe(true);
  });
});

describe("a saved version is frozen whole", () => {
  it("keeps its numbers and its words when the live report changes", async () => {
    const { id, revision } = await fresh();
    const first = await saveReportVersion({ reportId: id, label: "" });
    expect(first).toMatchObject({ ok: true, number: 1 });

    const changed = doc({ includeExcluded: false, blocks: [figures, { ...text, body: "Second words" }] });
    await saveReport({ id, revision, name: "Renamed", data: changed, refill: false });
    const second = await saveReportVersion({ reportId: id, label: "After" });
    expect(second.number).toBe(2);

    const v1 = (await getReportVersion(ACCOUNT_A, id, first.versionId!))!;
    expect(v1.label).toBe("Jan 1 – Jan 3");
    expect(v1.snapshot.name).toBe("Weekly");
    expect(figure(v1.snapshot.results, "spend")).toBe(1400);
    expect(JSON.stringify(v1.snapshot.doc)).toContain("First words");

    const v2 = (await getReportVersion(ACCOUNT_A, id, second.versionId!))!;
    expect(v2.label).toBe("After");
    expect(figure(v2.snapshot.results, "spend")).toBe(400);

    const list = await listReportVersions(ACCOUNT_A, id);
    expect(list.map((v) => v.number)).toEqual([2, 1]);
    expect(list[1]!.shows).toEqual(["ads", "budget", "cml"]);
  });
});

describe("a public link", () => {
  async function linked(hideCml = false) {
    const { id } = await fresh();
    const saved = await saveReportVersion({ reportId: id, label: "" });
    const link = await createReportLink({ reportId: id, versionId: saved.versionId!, days: 30, hideCml });
    if (!link.ok || !link.token) throw new Error(link.error);
    return { id, versionId: saved.versionId!, linkId: link.linkId!, token: link.token };
  }

  it("shows the whole version, to no session, under the link's own brand", async () => {
    const { token } = await linked();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const pub = (await publicReportByToken(token))!;
    expect(pub.brand).toMatchObject({ id: ACCOUNT_A, name: "Account A" });
    expect(pub.versionNumber).toBe(1);
    expect(figure(pub.snapshot.results, "spend")).toBe(1400);
    expect(await publicReportByToken("x".repeat(43))).toBeNull();
  });

  it("hides CML when the link says so, and only CML", async () => {
    const { token } = await linked(true);
    const pub = (await publicReportByToken(token))!;
    const shown = forPublicLink(pub.snapshot, pub.hideCml);
    expect(shown.results.blocks[cml.id]).toEqual({ kind: "hidden" });
    expect(shown.results.blocks[figures.id]).toMatchObject({ kind: "figures" });
  });

  it("ends after its days, and can be switched off and on", async () => {
    const { id, linkId, token } = await linked();
    const [row] = await db.select().from(reportLinks).where(eq(reportLinks.id, linkId));
    const days = (row!.expiresAt!.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);

    await updateReportLink({ reportId: id, linkId, enabled: false });
    expect(await publicReportByToken(token)).toBeNull();
    await updateReportLink({ reportId: id, linkId, enabled: true });
    expect(await publicReportByToken(token)).not.toBeNull();

    await db.update(reportLinks).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(reportLinks.id, linkId));
    expect(await publicReportByToken(token)).toBeNull();
    expect((await listReportLinks(ACCOUNT_A, id))[0]!.state).toBe("ended");
    expect((await listReports(ACCOUNT_A))[0]!.liveLinks).toBe(0);
  });

  it("stops when its version is deleted, and when its report is", async () => {
    const a = await linked();
    expect((await deleteReportVersion({ reportId: a.id, versionId: a.versionId })).ok).toBe(true);
    expect(await publicReportByToken(a.token)).toBeNull();
    expect(await db.select().from(reportLinks).where(eq(reportLinks.id, a.linkId))).toEqual([]);

    const b = await linked();
    expect((await deleteReport({ id: b.id })).ok).toBe(true);
    expect(await publicReportByToken(b.token)).toBeNull();
    expect(await db.select().from(reportVersions).where(eq(reportVersions.reportId, b.id))).toEqual([]);
    const [audit] = await db
      .select({ meta: auditEvents.meta, label: auditEvents.entityLabel })
      .from(auditEvents)
      .where(eq(auditEvents.action, "report.delete"));
    expect(audit).toMatchObject({ label: "Weekly", meta: { linksStopped: 1 } });
  });

  it("is never made to a version of another report, or read from another brand", async () => {
    const a = await linked();
    const other = await fresh();
    const cross = await createReportLink({ reportId: other.id, versionId: a.versionId, days: 30, hideCml: false });
    expect(cross.ok).toBe(false);
    expect(await getReport(ACCOUNT_B, a.id)).toBeNull();
    expect(await listReports(ACCOUNT_B)).toEqual([]);
    expect(await listReportVersions(ACCOUNT_B, a.id)).toEqual([]);
    expect(await listReportLinks(ACCOUNT_B, a.id)).toEqual([]);
    expect(await getReportVersion(ACCOUNT_B, a.id, a.versionId)).toBeNull();
  });
});
