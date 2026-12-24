import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

const USER = "11111111-1111-1111-1111-111111111111"; // seeded by the fixtures

vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));

// The actions are the unit under test, so only the auth boundary is faked —
// everything below it (validation, the transaction, the writes) runs for real.
vi.mock("@/lib/auth", () => ({
  requirePermission: vi.fn(async () => ({ id: USER, role: "admin" })),
  requireAuth: vi.fn(async () => ({ id: USER, role: "admin" })),
  auth: vi.fn(async () => ({ id: USER, role: "admin" })),
  can: vi.fn(() => true),
}));

import { getActiveAccountId } from "@/lib/tenant";
import { db } from "@/lib/db";
import { auditEvents, budgetPlanRevisions, performanceRecords } from "@/db/schema";
import { replaceBudgetMonth } from "@/db/queries/budget";
import {
  copyBudgetFromMonth,
  editBudgetMonth,
  loadPlanRevision,
  moveBudgetMoney,
  restorePlanRevision,
  saveBudgetMonth,
} from "@/app/actions/budget";
import {
  budgetPlansForMonths,
  getBudgetMonth,
  listPlanRevisionSummaries,
  listPlanRevisions,
  listPlanRevisionLog,
  planRevisionStats,
  plannedMonths,
} from "@/db/queries/budget";
import { buildPlanSeries, planSeriesSourceOf } from "@/lib/budget";
import { resetAndSeed } from "./fixtures";

/** A month's plan series the way every page builds it: from the
 *  `getBudgetMonth()` payload through `planSeriesSourceOf` (W3-7 removed the
 *  test-only `planSeriesForMonth` wrapper from the query layer). */
async function planSeriesForMonth(month: string) {
  return buildPlanSeries(planSeriesSourceOf(await getBudgetMonth(month), month));
}

const MONTH = "2026-01";
const setAccount = (id: string) => vi.mocked(getActiveAccountId).mockResolvedValue(id);

const PLAN_A = {
  month: MONTH,
  allocations: [
    { platform: "instagram", objective: "Other", plannedSpend: 1000 },
    { platform: "facebook", objective: "Awareness", plannedSpend: 500 },
  ],
  plannedRevenueSar: 25_000,
  reserveSpendUsd: 250,
  dayWeights: [{ day: 15, weight: 2 }],
};

const PLAN_B = {
  month: MONTH,
  allocations: [{ platform: "tiktok", objective: "Retargeting", plannedSpend: 800 }],
  plannedRevenueSar: null,
  reserveSpendUsd: 0,
  dayWeights: [],
};

beforeEach(async () => {
  await resetAndSeed();
  setAccount(ACCOUNT_A);
});

describe("plan revisions — written on every write", () => {
  it("a save records the plan as it stands AFTER the save, with the note", async () => {
    const res = await saveBudgetMonth({ ...PLAN_A, note: "Q1 kickoff" });
    expect(res.ok).toBe(true);

    const revisions = await listPlanRevisions(MONTH);
    expect(revisions).toHaveLength(1);
    const rev = revisions[0]!;
    expect(rev.note).toBe("Q1 kickoff");
    expect(rev.savedBy).toBe("Harness");
    expect(rev.allocationCount).toBe(2);
    expect(rev.plannedTotal).toBeCloseTo(1500, 4);
    expect(rev.plannedRevenueSar).toBe(25_000);
    expect(rev.reserveSpendUsd).toBeCloseTo(250, 4);
    expect(rev.weightOverrides).toBe(1);
    expect(rev.snapshot?.dayWeights).toEqual({ "15": 2 });
  });

  it("saves stack up, newest first, and a note is optional", async () => {
    await saveBudgetMonth({ ...PLAN_A, note: "first" });
    await saveBudgetMonth(PLAN_B);

    const revisions = await listPlanRevisions(MONTH);
    expect(revisions).toHaveLength(2);
    expect(revisions[0]!.note).toBeNull(); // newest — the un-noted PLAN_B save
    expect(revisions[0]!.allocationCount).toBe(1);
    expect(revisions[1]!.note).toBe("first");
  });

  it("a copy records a revision on the DESTINATION month", async () => {
    await saveBudgetMonth(PLAN_A); // January
    const res = await copyBudgetFromMonth({ month: "2026-02", from: MONTH });
    expect(res.ok).toBe(true);

    const feb = await listPlanRevisions("2026-02");
    expect(feb).toHaveLength(1);
    expect(feb[0]!.note).toBe("Copied from January 2026");
    expect(feb[0]!.plannedTotal).toBeCloseTo(1500, 4);
    // January keeps only its own save.
    expect(await listPlanRevisions(MONTH)).toHaveLength(1);
  });

  it("the cross-month log and the per-month stats: counts, the FIRST plan, no snapshots, tenant-scoped", async () => {
    await saveBudgetMonth({ ...PLAN_A, note: "first" }); // January: 1,500
    await saveBudgetMonth(PLAN_B); // January again: 800
    await copyBudgetFromMonth({ month: "2026-02", from: MONTH }); // February: 800

    const stats = await planRevisionStats(["2026-01", "2026-02", "2026-03"]);
    expect(stats.map((s) => [s.month, s.count])).toEqual([
      ["2026-01", 2],
      ["2026-02", 1],
      ["2026-03", 0],
    ]);
    // The baseline is what January FIRST said, not what it ended as.
    expect(stats[0]!.first?.plannedTotal).toBeCloseTo(1500, 4);
    expect(stats[0]!.first?.plannedRevenueSar).toBe(25_000);
    expect(stats[1]!.first?.plannedTotal).toBeCloseTo(800, 4);
    expect(stats[2]!.first).toBeNull();

    const log = await listPlanRevisionLog(["2026-01", "2026-02"]);
    expect(log.map((r) => r.month)).toEqual(["2026-02", "2026-01", "2026-01"]); // newest first
    expect(log[2]).toMatchObject({ note: "first", savedBy: "Harness", readable: true });
    expect(log[2]!.plannedTotal).toBeCloseTo(1500, 4);
    expect("snapshot" in log[0]!).toBe(false);
    // A month outside the window is not listed.
    expect(await listPlanRevisionLog(["2026-02"])).toHaveLength(1);

    setAccount(ACCOUNT_B);
    expect(await listPlanRevisionLog(["2026-01", "2026-02"])).toEqual([]);
    expect((await planRevisionStats(["2026-01"]))[0]).toMatchObject({ count: 0, first: null });
  });

  it("a MOVE from Today applies to the STORED plan, keeps the total, and records a revision", async () => {
    await saveBudgetMonth(PLAN_A); // instagram 1,000 · facebook 500 · reserve 250
    const res = await moveBudgetMoney({
      month: MONTH,
      from: { kind: "platform", platform: "instagram" },
      to: "facebook",
      amount: 300,
    });
    expect(res.ok).toBe(true);
    const after = await getBudgetMonth(MONTH);
    const planned = (platform: string) =>
      after.allocations.filter((a) => a.platform === platform).reduce((s, a) => s + a.plannedSpend, 0);
    expect(planned("instagram")).toBeCloseTo(700, 4);
    expect(planned("facebook")).toBeCloseTo(800, 4);
    // Everything the move didn't name is untouched.
    expect(after.reserveSpendUsd).toBeCloseTo(250, 4);
    expect(after.plannedRevenueSar).toBe(25_000);
    expect(after.dayWeightOverrides).toEqual({ 15: 2 });

    const revisions = await listPlanRevisions(MONTH);
    expect(revisions).toHaveLength(2);
    expect(revisions[0]!.note).toBe("Moved $300.00 from Instagram to Facebook");

    // From the reserve, with the user's own note.
    const fromReserve = await moveBudgetMoney({
      month: MONTH,
      from: { kind: "reserve" },
      to: "instagram",
      amount: 250,
      note: "top up",
    });
    expect(fromReserve.ok).toBe(true);
    expect((await getBudgetMonth(MONTH)).reserveSpendUsd).toBe(0);
    expect((await listPlanRevisions(MONTH))[0]!.note).toBe(
      "Moved $250.00 from the reserve to Instagram — top up",
    );

    // More than is there is refused, and nothing is written.
    const tooMuch = await moveBudgetMoney({
      month: MONTH,
      from: { kind: "reserve" },
      to: "instagram",
      amount: 1,
    });
    expect(tooMuch).toMatchObject({ ok: false, error: "That is more than the reserve holds." });
    expect(await listPlanRevisions(MONTH)).toHaveLength(3);
  });

  it("refuses to copy a month onto itself", async () => {
    await saveBudgetMonth(PLAN_A);
    const res = await copyBudgetFromMonth({ month: MONTH, from: MONTH });
    expect(res.ok).toBe(false);
    expect(await listPlanRevisions(MONTH)).toHaveLength(1);
  });

  it("is account-scoped — B cannot see A's revisions", async () => {
    await saveBudgetMonth(PLAN_A);
    setAccount(ACCOUNT_B);
    expect(await listPlanRevisions(MONTH)).toHaveLength(0);
  });
});

describe("plan revisions — the drawer lists summaries and loads one when picked (D14)", () => {
  it("the page's list carries no snapshot; the picked one loads, equal to the stored snapshot", async () => {
    await saveBudgetMonth({ ...PLAN_A, note: "first" });
    const summaries = await listPlanRevisionSummaries(MONTH);
    expect(summaries.length).toBeGreaterThan(0);
    expect("snapshot" in summaries[0]!).toBe(false);
    expect(summaries[0]!.readable).toBe(true);
    expect(summaries[0]!.plannedTotal).toBe(1500);

    const [full] = await listPlanRevisions(MONTH, 1);
    const res = await loadPlanRevision({ revisionId: summaries[0]!.id });
    expect(res).toEqual({ ok: true, snapshot: full!.snapshot });
  });

  it("is account-scoped and validates its input — nothing written", async () => {
    await saveBudgetMonth({ ...PLAN_A });
    const [s] = await listPlanRevisionSummaries(MONTH);
    setAccount(ACCOUNT_B);
    expect((await loadPlanRevision({ revisionId: s!.id })).ok).toBe(false);
    setAccount(ACCOUNT_A);
    expect(await loadPlanRevision({ revisionId: "nope" })).toEqual({ ok: false, error: "Invalid revision." });
  });
});

describe("plan revisions — restore", () => {
  it("round-trips: the restored plan equals the snapshot exactly", async () => {
    await saveBudgetMonth({ ...PLAN_A, note: "the good one" });
    const [original] = await listPlanRevisions(MONTH);
    await saveBudgetMonth(PLAN_B); // wipe it out

    const wiped = await getBudgetMonth(MONTH);
    expect(wiped.allocations).toHaveLength(1);
    expect(wiped.plannedRevenueSar).toBeNull();

    const res = await restorePlanRevision({ revisionId: original!.id });
    expect(res.ok).toBe(true);

    const restored = await getBudgetMonth(MONTH);
    expect(
      restored.allocations
        .map((a) => `${a.platform}|${a.objective}|${a.plannedSpend}`)
        .sort(),
    ).toEqual(["facebook|Awareness|500", "instagram|Other|1000"]);
    expect(restored.plannedRevenueSar).toBe(25_000);
    expect(restored.reserveSpendUsd).toBeCloseTo(250, 4);
    expect(restored.dayWeightOverrides).toEqual({ 15: 2 });
  });

  it("the restore is itself a revision, so nothing is lost by restoring", async () => {
    await saveBudgetMonth(PLAN_A);
    const [original] = await listPlanRevisions(MONTH);
    await saveBudgetMonth(PLAN_B);
    await restorePlanRevision({ revisionId: original!.id });

    const revisions = await listPlanRevisions(MONTH);
    expect(revisions).toHaveLength(3);
    expect(revisions[0]!.note).toMatch(/^Restored from /);
    expect(revisions[0]!.plannedTotal).toBeCloseTo(1500, 4);
  });

  it("cannot restore another brand's revision", async () => {
    await saveBudgetMonth(PLAN_A);
    const [mine] = await listPlanRevisions(MONTH);

    setAccount(ACCOUNT_B);
    const res = await restorePlanRevision({ revisionId: mine!.id });
    expect(res.ok).toBe(false);
    // …and B's own month is untouched.
    expect((await getBudgetMonth(MONTH)).allocations).toHaveLength(0);
  });

  it("restores a pre-bucket snapshot by folding its objectives into Other", async () => {
    await saveBudgetMonth(PLAN_B);
    // A snapshot written before Budget got its own objective axis: campaign
    // objectives, two of which now collapse onto the same bucket + platform.
    await db.insert(budgetPlanRevisions).values({
      accountId: ACCOUNT_A,
      month: "2026-01-01",
      snapshot: {
        allocations: [
          { platform: "instagram", objective: "Sales", plannedSpend: 600 },
          { platform: "instagram", objective: "Prospecting", plannedSpend: 400 },
          { platform: "instagram", objective: "Awareness", plannedSpend: 250 },
        ],
        plannedRevenueSar: 12_000,
        reserveSpendUsd: 0,
        dayWeights: {},
      },
      note: "legacy",
      savedBy: USER,
    });
    const [legacy] = await db
      .select({ id: budgetPlanRevisions.id })
      .from(budgetPlanRevisions)
      .where(
        and(
          eq(budgetPlanRevisions.accountId, ACCOUNT_A),
          eq(budgetPlanRevisions.note, "legacy"),
        ),
      );

    const res = await restorePlanRevision({ revisionId: legacy!.id });
    expect(res.ok).toBe(true);

    const after = await getBudgetMonth(MONTH);
    // Sales + Prospecting merged into ONE Other row carrying both amounts —
    // no money invented, none lost, and no unique-index collision.
    expect(
      after.allocations.map((a) => `${a.platform}|${a.objective}|${a.plannedSpend}`).sort(),
    ).toEqual(["instagram|Awareness|250", "instagram|Other|1000"]);
    expect(after.allocations.reduce((s, a) => s + a.plannedSpend, 0)).toBeCloseTo(1250, 4);
    expect(after.plannedRevenueSar).toBe(12_000);
  });

  it("still fails LOUDLY on a snapshot that is not a valid plan", async () => {
    await saveBudgetMonth(PLAN_A);
    await db.insert(budgetPlanRevisions).values({
      accountId: ACCOUNT_A,
      month: "2026-01-01",
      snapshot: {
        // A platform that no longer exists can't be folded into anything.
        allocations: [{ platform: "myspace", objective: "Awareness", plannedSpend: 10 }],
        plannedRevenueSar: null,
        reserveSpendUsd: 0,
        dayWeights: {},
      },
      note: "bad-platform",
      savedBy: USER,
    });
    const [bad] = await db
      .select({ id: budgetPlanRevisions.id })
      .from(budgetPlanRevisions)
      .where(
        and(
          eq(budgetPlanRevisions.accountId, ACCOUNT_A),
          eq(budgetPlanRevisions.note, "bad-platform"),
        ),
      );

    const res = await restorePlanRevision({ revisionId: bad!.id });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/can't be restored/i);
    // The live plan is exactly what it was — no partial application.
    const after = await getBudgetMonth(MONTH);
    expect(after.allocations).toHaveLength(2);
    expect(after.plannedRevenueSar).toBe(25_000);
  });

});

describe("DAILY plans — the upload path, one writer, one mode at a time", () => {
  /** A daily upload as the dialog sends it (allocations empty on purpose). */
  const upload = (
    days: Array<{ day: number; platform: string; objective: string; plannedSpend: number }>,
    over: Record<string, unknown> = {},
  ) => ({
    month: MONTH,
    mode: "daily",
    source: "upload",
    days,
    allocations: [],
    plannedRevenueSar: null,
    reserveSpendUsd: 300,
    targetRoas: 2,
    dayWeights: [],
    note: "Uploaded from file",
    ...over,
  });
  const DAYS = [
    { day: 1, platform: "instagram", objective: "Awareness", plannedSpend: 100.1 },
    { day: 2, platform: "instagram", objective: "Awareness", plannedSpend: 0.2 },
    { day: 2, platform: "tiktok", objective: "Other", plannedSpend: 50 },
    { day: 31, platform: "tiktok", objective: "Other", plannedSpend: 49.7 },
  ];
  const sortCells = (cells: Array<{ day: number; platform: string; objective: string; plannedSpend: number }>) =>
    cells.map((c) => `${c.day}|${c.platform}|${c.objective}|${c.plannedSpend}`).sort();

  it("CONFIRM: days stored, mode + ROAS set, allocations = the SUMS, one revision", async () => {
    const res = await saveBudgetMonth(upload(DAYS));
    expect(res.ok).toBe(true);

    const data = await getBudgetMonth(MONTH);
    expect(data.planMode).toBe("daily");
    expect(data.targetRoas).toBe(2);
    expect(sortCells(data.planDays)).toEqual(sortCells(DAYS));
    // The invariant every monthly consumer relies on: allocations are the
    // cells' sums, derived by the writer (the client sent none).
    expect(data.allocations.map((a) => `${a.platform}|${a.objective}|${a.plannedSpend}`).sort()).toEqual([
      "instagram|Awareness|100.3",
      "tiktok|Other|99.7",
    ]);
    expect(data.reserveSpendUsd).toBe(300);
    // Revenue target = Σ cells × ROAS × rate (fixtures' brand rate).
    expect(data.plannedRevenueSar).toBeCloseTo(200 * 2 * data.usdToSarRate, 2);

    const revs = await listPlanRevisions(MONTH);
    expect(revs).toHaveLength(1);
    expect(revs[0]!.mode).toBe("daily");
    expect(revs[0]!.dayCells).toBe(4);
    expect(revs[0]!.plannedTotal).toBeCloseTo(200, 2);
  });

  it("planSeriesForMonth: a daily month's sums equal its cells", async () => {
    await saveBudgetMonth(upload(DAYS));
    const series = await planSeriesForMonth(MONTH);
    expect(series.mode).toBe("daily");
    const days = series.spendDays();
    expect(days).toHaveLength(31);
    expect(days[1]).toBeCloseTo(50.2, 9);
    expect(series.spendToDate(0, 31)).toBeCloseTo(200, 9);
    expect(series.spendToDate(0, 2, (p) => p === "instagram")).toBeCloseTo(100.3, 9);
  });

  it("planSeriesForMonth: a curve month is the curve (regression)", async () => {
    await saveBudgetMonth(PLAN_A); // 1500 allocated, day 15 ×2, revenue 25k
    const series = await planSeriesForMonth(MONTH);
    expect(series.mode).toBe("curve");
    // 31 days, weights sum 32: day 15 carries 2/32 of the plan.
    expect(series.spendDays()[14]).toBeCloseTo((1500 * 2) / 32, 9);
    expect(series.revenueToDate(31)).toBeCloseTo(25_000, 6);
  });

  it("the stored day curve is left UNTOUCHED (dormant) by a daily write", async () => {
    await saveBudgetMonth(PLAN_A); // day 15 ×2
    await saveBudgetMonth(upload(DAYS));
    expect((await getBudgetMonth(MONTH)).dayWeightOverrides).toEqual({ 15: 2 });
  });

  it("re-upload to edit: a second sheet fully REPLACES the first's cells", async () => {
    await saveBudgetMonth(upload(DAYS));
    await saveBudgetMonth(upload([{ day: 5, platform: "google", objective: "Other", plannedSpend: 10 }]));
    const data = await getBudgetMonth(MONTH);
    expect(sortCells(data.planDays)).toEqual(["5|google|Other|10"]);
    expect(data.allocations).toHaveLength(1);
  });

  it("refuses a day past the month's end, and duplicate cells", async () => {
    const feb = await saveBudgetMonth(
      upload([{ day: 30, platform: "instagram", objective: "Awareness", plannedSpend: 1 }], {
        month: "2026-02",
      }),
    );
    expect(feb.ok).toBe(false);
    const dup = await saveBudgetMonth(upload([DAYS[0]!, DAYS[0]!]));
    expect(dup.ok).toBe(false);
    expect(await listPlanRevisions(MONTH)).toHaveLength(0);
  });

  /** The planner's save, as the page posts it. */
  const edit = (over: Record<string, unknown> = {}) => ({
    month: MONTH,
    openFrom: 1,
    keep: "planned",
    allocations: [
      { platform: "instagram", objective: "Awareness", plannedSpend: 200.6 },
      { platform: "tiktok", objective: "Other", plannedSpend: 99.7 },
    ],
    plannedRevenueSar: 3000,
    reserveSpendUsd: 300,
    dayWeights: [],
    curveChanged: false,
    ...over,
  });

  it("EDIT a sheet month: new money keeps each line's own days", async () => {
    await saveBudgetMonth(upload(DAYS));
    expect(await editBudgetMonth(edit())).toEqual({ ok: true });
    const data = await getBudgetMonth(MONTH);
    expect(data.planMode).toBe("daily");
    expect(sortCells(data.planDays)).toEqual(
      sortCells([
        { ...DAYS[0]!, plannedSpend: 200.2 },
        { ...DAYS[1]!, plannedSpend: 0.4 },
        DAYS[2]!,
        DAYS[3]!,
      ]),
    );
    expect(data.plannedRevenueSar).toBeCloseTo(3000, 2);
    expect(data.targetRoas).toBeNull();
    expect(data.dayRevenue).toHaveLength(31);
  });

  it("EDIT a sheet month with a redrawn curve: it becomes a curve month", async () => {
    await saveBudgetMonth(upload(DAYS));
    expect((await editBudgetMonth(edit({ curveChanged: true, dayWeights: [{ day: 3, weight: 2 }] }))).ok).toBe(true);
    const data = await getBudgetMonth(MONTH);
    expect(data.planMode).toBe("curve");
    expect(data.dayWeightOverrides).toEqual({ 3: 2 });
    expect(data.planDays).toEqual([]);
  });

  it("KEEP PAST DAYS: the kept days come from the stored plan, the rest from the edit", async () => {
    await saveBudgetMonth({ ...PLAN_A, dayWeights: [] }); // 1,000 instagram · 500 facebook
    const before = (await planSeriesForMonth(MONTH)).spendDays();
    const res = await editBudgetMonth(
      edit({
        openFrom: 12,
        allocations: [{ platform: "tiktok", objective: "Other", plannedSpend: 2000 }],
        plannedRevenueSar: 40_000,
      }),
    );
    expect(res).toEqual({ ok: true });
    const series = await planSeriesForMonth(MONTH);
    const days = series.spendDays();
    for (let d = 0; d < 11; d++) expect(days[d]).toBeCloseTo(before[d]!, 1);
    expect(days.slice(11).reduce((a, b) => a + b, 0)).toBeCloseTo(2000, 2);
    expect(series.plannedRevenueSar).toBeCloseTo(40_000 + (25_000 * 11) / 31, 0);

    // Copying it keeps the per-day target; restoring the first plan undoes it.
    expect((await copyBudgetFromMonth({ month: "2026-02", from: MONTH })).ok).toBe(true);
    expect((await getBudgetMonth("2026-02")).dayRevenue).toHaveLength(28);
    const revs = await listPlanRevisions(MONTH);
    expect((await restorePlanRevision({ revisionId: revs[1]!.id })).ok).toBe(true);
    expect((await getBudgetMonth(MONTH)).planMode).toBe("curve");
    expect((await restorePlanRevision({ revisionId: revs[0]!.id })).ok).toBe(true);
    const back = await planSeriesForMonth(MONTH);
    expect(back.plannedRevenueSar).toBeCloseTo(series.plannedRevenueSar!, 2);
  });

  it("KEEP WHAT WAS SPENT: uploaded past days hold their real spend", async () => {
    // Fixtures: Account A has January records; the edit reads them raw.
    await saveBudgetMonth({ ...PLAN_A, dayWeights: [] });
    const actual = await db
      .select({ date: performanceRecords.date, platform: performanceRecords.platform, spend: performanceRecords.spend })
      .from(performanceRecords)
      .where(eq(performanceRecords.accountId, ACCOUNT_A));
    const last = actual.map((r) => r.date).sort().at(-1)!;
    const openFrom = Math.min(31, Number(last.slice(8, 10)) + 1);
    expect((await editBudgetMonth(edit({ openFrom, keep: "spent", allocations: [] }))).ok).toBe(true);
    const cells = (await getBudgetMonth(MONTH)).planDays.filter((c) => c.day < openFrom);
    for (const platform of new Set(actual.map((r) => r.platform))) {
      const horizon = actual.filter((r) => r.platform === platform).map((r) => r.date).sort().at(-1)!;
      const real = actual
        .filter((r) => r.platform === platform && r.date >= "2026-01-01" && Number(r.date.slice(8, 10)) < openFrom)
        .reduce((s, r) => s + Number(r.spend), 0);
      const kept = cells
        .filter((c) => c.platform === platform && c.day <= Number(horizon.slice(8, 10)))
        .reduce((s, c) => s + c.plannedSpend, 0);
      expect(kept).toBeCloseTo(real, 1);
    }
  });

  it("MOVE with past days kept: only the remaining days change, on a sheet month too", async () => {
    await saveBudgetMonth(upload(DAYS));
    const move = { month: MONTH, from: { kind: "platform", platform: "tiktok" }, to: "instagram", openFrom: 3 };
    // Tiktok has $49.70 left from day 3 on.
    expect((await moveBudgetMoney({ ...move, amount: 60 })).ok).toBe(false);
    expect((await moveBudgetMoney({ ...move, amount: 40 })).ok).toBe(true);
    const cells = (await getBudgetMonth(MONTH)).planDays;
    expect(sortCells(cells.filter((c) => c.day < 3))).toEqual(sortCells(DAYS.filter((c) => c.day < 3)));
    const left = cells.filter((c) => c.day >= 3 && c.platform === "tiktok");
    expect(left.reduce((s, c) => s + c.plannedSpend, 0)).toBeCloseTo(9.7, 2);
  });

  it("CONFLICT: a month saved since the page loaded is not overwritten without a yes", async () => {
    await saveBudgetMonth(PLAN_A);
    const base = (await listPlanRevisions(MONTH))[0]!.id;
    await saveBudgetMonth({ ...PLAN_B, note: "colleague" });
    const refused = await editBudgetMonth(edit({ baseRevisionId: base }));
    expect(refused).toMatchObject({ ok: false, conflict: { savedBy: "Harness", note: "colleague" } });
    expect((await getBudgetMonth(MONTH)).allocations).toHaveLength(1);
    expect((await editBudgetMonth(edit({ baseRevisionId: base, overwrite: true }))).ok).toBe(true);
    // A first save on an empty month, and one from the latest, are no conflict.
    const latest = (await listPlanRevisions(MONTH))[0]!.id;
    expect((await editBudgetMonth(edit({ baseRevisionId: latest }))).ok).toBe(true);
    expect((await editBudgetMonth(edit({ month: "2026-05", baseRevisionId: null }))).ok).toBe(true);
  });

  it("RESTORE across modes: a daily revision comes back daily; a curve one, curve", async () => {
    await saveBudgetMonth(upload(DAYS));
    await editBudgetMonth(edit({ curveChanged: true }));
    const [curveRev, dailyRev] = await listPlanRevisions(MONTH);

    expect((await restorePlanRevision({ revisionId: dailyRev!.id })).ok).toBe(true);
    let data = await getBudgetMonth(MONTH);
    expect(data.planMode).toBe("daily");
    expect(sortCells(data.planDays)).toEqual(sortCells(DAYS));
    expect(data.targetRoas).toBe(2);

    expect((await restorePlanRevision({ revisionId: curveRev!.id })).ok).toBe(true);
    data = await getBudgetMonth(MONTH);
    expect(data.planMode).toBe("curve");
    expect(data.planDays).toEqual([]);
  });

  it("a LEGACY snapshot (written before modes) restores as a curve month", async () => {
    await saveBudgetMonth(upload(DAYS));
    // Hand-write a pre-0048 snapshot: no mode, no days, no ROAS.
    await db.insert(budgetPlanRevisions).values({
      accountId: ACCOUNT_A,
      month: "2026-01-01",
      snapshot: {
        allocations: [{ platform: "facebook", objective: "Awareness", plannedSpend: 700 }],
        plannedRevenueSar: 9000,
        reserveSpendUsd: 0,
        dayWeights: { "3": 2 },
      },
      note: "legacy",
      savedBy: USER,
    });
    const legacy = (await listPlanRevisions(MONTH)).find((r) => r.note === "legacy")!;
    expect(legacy.mode).toBe("curve");
    expect((await restorePlanRevision({ revisionId: legacy.id })).ok).toBe(true);
    const data = await getBudgetMonth(MONTH);
    expect(data.planMode).toBe("curve");
    expect(data.planDays).toEqual([]);
    expect(data.dayWeightOverrides).toEqual({ 3: 2 });
    expect(data.plannedRevenueSar).toBe(9000);
  });

  it("COPY of a daily month copies its days + mode (days past the end dropped)", async () => {
    await saveBudgetMonth(upload(DAYS)); // January: has a day-31 cell
    const res = await copyBudgetFromMonth({ month: "2026-02", from: MONTH });
    expect(res.ok).toBe(true);
    const feb = await getBudgetMonth("2026-02");
    expect(feb.planMode).toBe("daily");
    expect(feb.targetRoas).toBe(2);
    expect(sortCells(feb.planDays)).toEqual(sortCells(DAYS.filter((d) => d.day <= 28)));
    // Allocations re-derived from the days that SURVIVED (49.7 on day 31 is gone).
    expect(feb.allocations.find((a) => a.platform === "tiktok")!.plannedSpend).toBe(50);
    const revs = await listPlanRevisions("2026-02");
    expect(revs[0]!.mode).toBe("daily");
  });

  it("COPY of a curve month over a daily one makes it a curve month again", async () => {
    await saveBudgetMonth({ ...PLAN_A, month: "2026-03" });
    await saveBudgetMonth(upload(DAYS));
    expect((await copyBudgetFromMonth({ month: MONTH, from: "2026-03" })).ok).toBe(true);
    const data = await getBudgetMonth(MONTH);
    expect(data.planMode).toBe("curve");
    expect(data.planDays).toEqual([]);
  });

  it("budgetPlansForMonths carries the mode and cells for Pacing", async () => {
    await saveBudgetMonth(upload(DAYS));
    await saveBudgetMonth({ ...PLAN_A, month: "2026-02" });
    const [jan, feb] = await budgetPlansForMonths(["2026-01", "2026-02"]);
    expect(jan!.planMode).toBe("daily");
    expect(jan!.planDays).toHaveLength(4);
    expect(jan!.targetRoas).toBe(2);
    expect(feb!.planMode).toBe("curve");
    expect(feb!.planDays).toEqual([]);
  });
});

describe("DELETE plan — an empty full-replace through the one writer", () => {
  /** Exactly what the Plan tab's Delete sends. */
  const del = (over: Record<string, unknown> = {}) => ({
    month: MONTH,
    mode: "curve",
    source: "delete",
    allocations: [],
    plannedRevenueSar: null,
    reserveSpendUsd: 0,
    dayWeights: [],
    ...over,
  });
  const shape = (d: Awaited<ReturnType<typeof getBudgetMonth>>) => ({
    allocations: d.allocations.map((a) => `${a.platform}|${a.objective}|${a.plannedSpend}`).sort(),
    revenue: d.plannedRevenueSar,
    reserve: d.reserveSpendUsd,
    weights: d.dayWeightOverrides,
    mode: d.planMode,
    days: d.planDays.map((c) => `${c.day}|${c.platform}|${c.objective}|${c.plannedSpend}`).sort(),
    roas: d.targetRoas,
  });

  it("CURVE month: empty month + the prior plan in Revisions → restore round-trips it", async () => {
    await saveBudgetMonth(PLAN_A); // allocations, target, reserve, day 15 ×2
    const before = shape(await getBudgetMonth(MONTH));

    const res = await saveBudgetMonth(del());
    expect(res.ok).toBe(true);
    const after = await getBudgetMonth(MONTH);
    expect(shape(after)).toEqual({
      allocations: [],
      revenue: null,
      reserve: 0,
      weights: {},
      mode: "curve",
      days: [],
      roas: null,
    });
    // Gone from the planned months too — the tab shows its empty state.
    expect(await plannedMonths()).not.toContain(MONTH);

    const [deleted, prior] = await listPlanRevisions(MONTH);
    expect(deleted!.note).toBe("Plan deleted");
    expect(deleted!.allocationCount).toBe(0);
    // The save's own revision already held the plan, so no extra snapshot.
    expect(prior!.note).toBeNull();
    expect(await listPlanRevisions(MONTH)).toHaveLength(2);

    expect((await restorePlanRevision({ revisionId: prior!.id })).ok).toBe(true);
    expect(shape(await getBudgetMonth(MONTH))).toEqual(before);
  });

  it("DAILY month: mode, cells and ROAS all come back on restore", async () => {
    await saveBudgetMonth({
      month: MONTH,
      mode: "daily",
      source: "upload",
      days: [
        { day: 1, platform: "instagram", objective: "Awareness", plannedSpend: 120.5 },
        { day: 20, platform: "google", objective: "Other", plannedSpend: 80 },
      ],
      allocations: [],
      plannedRevenueSar: null,
      reserveSpendUsd: 50,
      targetRoas: 2.5,
      dayWeights: [],
    });
    const before = shape(await getBudgetMonth(MONTH));
    expect(before.mode).toBe("daily");

    expect((await saveBudgetMonth(del())).ok).toBe(true);
    const after = await getBudgetMonth(MONTH);
    // plan_mode back to curve (no targets row), target_roas null, cells gone.
    expect(after.planMode).toBe("curve");
    expect(after.targetRoas).toBeNull();
    expect(after.planDays).toEqual([]);
    expect(after.allocations).toEqual([]);

    const prior = (await listPlanRevisions(MONTH))[1]!;
    expect(prior.mode).toBe("daily");
    expect((await restorePlanRevision({ revisionId: prior.id })).ok).toBe(true);
    expect(shape(await getBudgetMonth(MONTH))).toEqual(before);
  });

  it("a plan with NO revision (written before revisions existed) gets one before it goes", async () => {
    // Straight through the query layer — the way pre-0040 plans exist.
    await replaceBudgetMonth(db, ACCOUNT_A, MONTH, {
      allocations: [{ platform: "tiktok", objective: "Retargeting", plannedSpend: 900 }],
      plannedRevenueSar: 12_000,
    });
    expect(await listPlanRevisions(MONTH)).toHaveLength(0);
    const before = shape(await getBudgetMonth(MONTH));

    expect((await saveBudgetMonth(del({ note: "Wrong month" }))).ok).toBe(true);
    const [deleted, snapshot] = await listPlanRevisions(MONTH);
    expect(deleted!.note).toBe("Wrong month");
    expect(snapshot!.note).toBe("Before deletion");
    expect((await restorePlanRevision({ revisionId: snapshot!.id })).ok).toBe(true);
    expect(shape(await getBudgetMonth(MONTH))).toEqual(before);
  });

  it("audits op:\"delete\"", async () => {
    await saveBudgetMonth(PLAN_A);
    await saveBudgetMonth(del());
    const rows = await db
      .select({ meta: auditEvents.meta })
      .from(auditEvents)
      .where(eq(auditEvents.accountId, ACCOUNT_A));
    const ops = rows.map((r) => (r.meta as { op?: string } | null)?.op);
    expect(ops).toContain("delete");
  });

  it("refuses a month with nothing to delete, and a 'delete' that carries a plan", async () => {
    const empty = await saveBudgetMonth(del());
    expect(empty.ok).toBe(false);
    expect(empty.error).toContain("no plan to delete");

    await saveBudgetMonth(PLAN_A);
    const smuggled = await saveBudgetMonth(
      del({ allocations: [{ platform: "instagram", objective: "Other", plannedSpend: 1 }] }),
    );
    expect(smuggled.ok).toBe(false);
    expect((await getBudgetMonth(MONTH)).allocations).toHaveLength(2);
  });
});

describe("plannedMonths()", () => {
  it("lists every month with a plan, newest first, and is account-scoped", async () => {
    await saveBudgetMonth(PLAN_A); // 2026-01 (allocations + target)
    await saveBudgetMonth({
      month: "2026-03",
      allocations: [],
      plannedRevenueSar: 9_000, // a target-only month still counts
      reserveSpendUsd: 0,
      dayWeights: [],
    });

    expect(await plannedMonths()).toEqual(["2026-03", "2026-01"]);
    setAccount(ACCOUNT_B);
    expect(await plannedMonths()).toEqual([]);
  });

  it("is ONE round trip — the two month lists are a UNION (2026-11)", async () => {
    await saveBudgetMonth(PLAN_A);
    // Count what reaches postgres.js, not query-builder calls (a UNION is
    // built from two `db.select`s but sent as one statement).
    const spy = vi.spyOn(db.$client, "unsafe");
    expect(await plannedMonths()).toEqual(["2026-01"]);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
