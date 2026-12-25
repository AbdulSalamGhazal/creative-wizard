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
vi.mock("@/lib/auth", () => ({
  requirePermission: vi.fn(async () => ({ id: USER, role: "admin" })),
  requireAuth: vi.fn(async () => ({ id: USER, role: "admin" })),
  auth: vi.fn(async () => ({ id: USER, role: "admin" })),
  can: vi.fn(() => true),
}));

import { getActiveAccountId } from "@/lib/tenant";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { auditEvents, budgetPlanRevisions } from "@/db/schema";
import { commitPlanToBudget, copyBudgetFromMonth, editBudgetMonth, loadPlanRevision, previewBudgetCommit, saveBudgetMonth, type CommitPreview } from "@/app/actions/budget";
import { budgetPlansForMonths, getBudgetMonth, getUsdToSarRate, listPlanRevisions } from "@/db/queries/budget";
import { committedSetups, insertVersion, updateVersionIfRevision } from "@/db/queries/price-structure";
import { budgetDaysOf, commitBaseOf, sameTotals, totalsOver, type RestChoice } from "@/lib/budget-commit";
import { evenPlan, sampleVersionData } from "@/price-structure/engine/sample";
import type { VersionData } from "@/price-structure/engine/types";
import { resetAndSeed } from "./fixtures";

// Pricing's "Commit to Budget" and Budget's days "not planned" (2026-12-25).

const planned = (from?: string, to?: string): VersionData => {
  const data = sampleVersionData();
  const plan = { ...evenPlan("Plan", data.products), from, to };
  return { ...data, plans: [plan], activePlanId: plan.id };
};
const setup = async (data: VersionData, acct = ACCOUNT_A) => (await insertVersion(db, acct, USER, { name: "New year", notes: "", data })).id;
const DEC = { month: "2026-12", allocations: [{ platform: "tiktok", objective: "Activation", plannedSpend: 3_000 }, { platform: "snapchat", objective: "Awareness", plannedSpend: 1_000 }], plannedRevenueSar: 310_000, reserveSpendUsd: 0, dayWeights: [] };

async function preview(versionId: string): Promise<CommitPreview> {
  const res = await previewBudgetCommit({ versionId });
  if (!res.ok) throw new Error(res.error);
  return res.preview;
}
const commit = (versionId: string, p: CommitPreview, rest: RestChoice) =>
  commitPlanToBudget({ versionId, total: p.total, months: p.months.map((m) => ({ month: m.month, rest, baseRevisionId: m.baseRevisionId })) });
async function budgetOver(from: string, to: string) {
  const rate = await getUsdToSarRate();
  const rows = await budgetPlansForMonths(["2026-12", "2027-01"]);
  return totalsOver(rows.flatMap((r) => budgetDaysOf(commitBaseOf(r, rate))), from, to);
}

beforeEach(async () => {
  await resetAndSeed();
  vi.mocked(getActiveAccountId).mockResolvedValue(ACCOUNT_A);
});

describe("Commit to Budget", () => {
  it("the preview is what the write leaves, over both months, and the other days stay", async () => {
    expect(await saveBudgetMonth(DEC)).toMatchObject({ ok: true });
    const id = await setup(planned("2026-12-12", "2027-01-12"));
    const p = await preview(id);
    expect(p.months).toMatchObject([
      { month: "2026-12", fromDay: 12, toDay: 31, hasRest: true, now: { spendUsd: 4_000, revenueSar: 310_000 }, splitFrom: null },
      { month: "2027-01", fromDay: 1, toDay: 12, hasRest: false, now: null, splitFrom: "2026-12" },
    ]);
    const firstDays = await budgetOver("2026-12-01", "2026-12-11");
    expect(await commit(id, p, "keep")).toEqual({ ok: true });

    expect(sameTotals(await budgetOver(p.from, p.to), p.total)).toBe(true);
    expect(sameTotals(await budgetOver("2026-12-01", "2026-12-11"), firstDays)).toBe(true);
    expect(sameTotals(await budgetOver("2026-12-01", "2026-12-31"), p.months[0]!.keep)).toBe(true);
    const jan = await getBudgetMonth("2027-01");
    expect(jan.unplannedDays).toEqual(Array.from({ length: 19 }, (_, i) => i + 13));
    expect(jan.allocations.map((a) => a.platform).sort()).toEqual(["snapchat", "tiktok"]);

    expect(await committedSetups(ACCOUNT_A)).toEqual([id]);
    expect((await listPlanRevisions("2026-12", 5))[0]).toMatchObject({ note: "From Pricing: New year" });
    const audits = await db.select().from(auditEvents).where(eq(auditEvents.action, "price_structure.commit"));
    expect(audits).toHaveLength(1);
  });

  it("the other days can be left not planned", async () => {
    await saveBudgetMonth(DEC);
    const id = await setup(planned("2026-12-12", "2026-12-31"));
    const p = await preview(id);
    await commit(id, p, "empty");
    expect(await budgetOver("2026-12-01", "2026-12-11")).toEqual({ spendUsd: 0, revenueSar: 0 });
    expect((await getBudgetMonth("2026-12")).unplannedDays).toHaveLength(11);
  });

  it("refuses a preview Budget or the plan has moved past, and writes nothing", async () => {
    await saveBudgetMonth(DEC);
    const id = await setup(planned("2026-12-12", "2027-01-12"));
    const p = await preview(id);
    await saveBudgetMonth({ ...DEC, plannedRevenueSar: 400_000 });
    expect(await commit(id, p, "keep")).toMatchObject({ ok: false });
    const again = await preview(id);
    const data = planned("2026-12-12", "2027-01-12");
    data.plans[0]!.ordersPerDay = 999;
    await updateVersionIfRevision(ACCOUNT_A, id, 1, { name: "New year", notes: "", data }, USER);
    expect(await commit(id, again, "keep")).toMatchObject({ ok: false });
    expect(await db.select().from(budgetPlanRevisions).where(eq(budgetPlanRevisions.month, "2027-01-01"))).toHaveLength(0);
    expect(await committedSetups(ACCOUNT_A)).toEqual([]);
  });

  it("needs dates, the brand's own setup and the Budget permission", async () => {
    expect(await previewBudgetCommit({ versionId: await setup(planned()) })).toEqual({ ok: false, error: "Choose the plan's dates first." });
    expect(await previewBudgetCommit({ versionId: await setup(planned("2026-12-12", "2026-12-31"), ACCOUNT_B) })).toMatchObject({ ok: false });
    vi.mocked(requirePermission).mockRejectedValueOnce(new Error("Missing permission: budget.manage"));
    expect(await commitPlanToBudget({})).toMatchObject({ ok: false });
  });
});

describe("days not planned", () => {
  const later = Array.from({ length: 21 }, (_, i) => i + 11);
  const tenDays = { ...DEC, dayWeights: later.map((day) => ({ day, weight: 0 })), unplannedDays: later };

  it("ten planned days: stored, read, copied and restorable", async () => {
    expect(await saveBudgetMonth(tenDays)).toMatchObject({ ok: true });
    expect((await getBudgetMonth("2026-12")).unplannedDays).toEqual(later);
    expect((await budgetPlansForMonths(["2026-12"]))[0]!.unplannedDays).toEqual(later);
    await copyBudgetFromMonth({ month: "2027-02", from: "2026-12" });
    expect((await getBudgetMonth("2027-02")).unplannedDays).toEqual(later.filter((d) => d <= 28));
    const [rev] = await db.select().from(budgetPlanRevisions).where(and(eq(budgetPlanRevisions.accountId, ACCOUNT_A), eq(budgetPlanRevisions.month, "2026-12-01")));
    const loaded = await loadPlanRevision({ revisionId: rev!.id });
    expect(loaded).toMatchObject({ ok: true, snapshot: { unplannedDays: later } });
  });

  it("a day that carries money is never one", async () => {
    await saveBudgetMonth({ ...tenDays, unplannedDays: [1, 2, ...later] });
    expect((await getBudgetMonth("2026-12")).unplannedDays).toEqual(later);
  });

  it("planning five more later keeps the first ten and leaves the rest", async () => {
    await saveBudgetMonth(tenDays);
    const next = later.filter((d) => d > 15);
    const res = await editBudgetMonth({
      month: "2026-12", openFrom: 11, keep: "planned", allocations: [{ platform: "tiktok", objective: "Activation", plannedSpend: 500 }],
      plannedRevenueSar: null, reserveSpendUsd: 0, curveChanged: true,
      dayWeights: [...Array.from({ length: 10 }, (_, i) => i + 1), ...next].map((day) => ({ day, weight: 0 })), unplannedDays: next,
    });
    expect(res).toMatchObject({ ok: true });
    expect((await getBudgetMonth("2026-12")).unplannedDays).toEqual(next);
    expect((await budgetOver("2026-12-01", "2026-12-10")).spendUsd).toBeCloseTo(4_000, 0);
    expect((await budgetOver("2026-12-11", "2026-12-15")).spendUsd).toBeCloseTo(500, 1);
  });
});
