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
import {
  createReport,
  createReportLink,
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
