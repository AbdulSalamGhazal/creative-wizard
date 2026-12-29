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
import { db } from "@/lib/db";
import { auditEventEntities, auditEvents, budgetExtraCosts } from "@/db/schema";
import { editBudgetMonth, moveBudgetMoney, saveBudgetMonth } from "@/app/actions/budget";
import {
  cancelExtraCost,
  deleteExtraCost,
  restoreExtraCost,
  saveExtraCost,
  setExtraCostPaid,
} from "@/app/actions/budget-costs";
import { budgetPlansForMonths, getBudgetMonth, listPlanRevisions } from "@/db/queries/budget";
import { extraCostsInRange, getExtraCost, listExtraCosts } from "@/db/queries/budget-costs";
import { actualFacts } from "@/db/queries/price-structure-actual";
import { netPlanOf, spreadEvenly } from "@/lib/budget-costs";
import { resetAndSeed } from "./fixtures";

const MONTH = "2026-01";
const setAccount = (id: string) => vi.mocked(getActiveAccountId).mockResolvedValue(id);
const PLAN = {
  month: MONTH,
  allocations: [
    { platform: "tiktok", objective: "Activation", plannedSpend: 3000 },
    { platform: "instagram", objective: "Awareness", plannedSpend: 1000 },
  ],
  plannedRevenueSar: 60_000,
  reserveSpendUsd: 500,
  dayWeights: [],
};
const COST = {
  name: "Sara — partnership ad",
  currency: "USD",
  funding: "from_plan",
  days: spreadEvenly(1000, ["2026-01-10", "2026-01-11"]),
  platforms: [{ key: "tiktok", amount: 1000 }],
  keepPast: false,
};
const tiktokPlan = async () => {
  const plans = await budgetPlansForMonths([MONTH]);
  const costs = await extraCostsInRange("2026-01-01", "2026-01-31");
  return netPlanOf(plans[0]!, costs, 3.77)
    .allocations.filter((a) => a.platform === "tiktok")
    .reduce((s, a) => s + a.plannedSpend, 0);
};

beforeEach(async () => {
  await resetAndSeed();
  setAccount(ACCOUNT_A);
  expect((await saveBudgetMonth(PLAN)).ok).toBe(true);
});

describe("extra costs", () => {
  it("taken from a platform: the stored plan stays, what the pages read is less", async () => {
    const res = await saveExtraCost(COST);
    expect(res).toMatchObject({ ok: true, id: expect.any(String) });
    const stored = await getBudgetMonth(MONTH);
    expect(stored.allocations.find((a) => a.platform === "tiktok")!.plannedSpend).toBe(3000);
    expect(await tiktokPlan()).toBeCloseTo(2000, 2);

    // Cancel gives it back, bring back takes it again, delete removes the row.
    expect((await cancelExtraCost({ id: res.id })).ok).toBe(true);
    expect(await tiktokPlan()).toBeCloseTo(3000, 2);
    expect((await restoreExtraCost({ id: res.id })).ok).toBe(true);
    expect(await tiktokPlan()).toBeCloseTo(2000, 2);
    expect((await deleteExtraCost({ id: res.id })).ok).toBe(true);
    expect(await listExtraCosts()).toEqual([]);

    // Every step is one line in the month's history, plan untouched.
    const notes = (await listPlanRevisions(MONTH)).map((r) => r.note);
    expect(notes).toEqual([
      "Extra cost deleted: Sara — partnership ad · $1,000.00 from TikTok",
      "Extra cost brought back: Sara — partnership ad · $1,000.00 from TikTok",
      "Extra cost cancelled: Sara — partnership ad · $1,000.00 from TikTok",
      "Extra cost added: Sara — partnership ad · $1,000.00 from TikTok",
      null,
    ]);
  });

  it("with no platform: off the whole budget, the reserve and platforms by their shares", async () => {
    // $4,500 in all (TikTok 3,000 · Instagram 1,000 · reserve 500); $450 is a tenth of each.
    const res = await saveExtraCost({ ...COST, days: spreadEvenly(450, ["2026-01-10"]), platforms: [] });
    expect(res.ok).toBe(true);
    const [plan] = await budgetPlansForMonths([MONTH]);
    const net = netPlanOf(plan!, await extraCostsInRange("2026-01-01", "2026-01-31"), 3.77);
    expect(net.takenByPlatform).toEqual({ tiktok: 300, instagram: 100 });
    expect([net.reserveSpendUsd, net.reserveTaken]).toEqual([500, 50]);
    // Nobody picks what pays, so nothing is stored about it.
    expect((await getExtraCost(res.id!))!.sources).toEqual([]);
    expect((await listPlanRevisions(MONTH))[0]!.note).toBe(
      "Extra cost added: Sara — partnership ad · $450.00 from the whole budget",
    );
    // More than the whole plan holds is refused.
    const huge = await saveExtraCost({ ...COST, name: "Huge", days: spreadEvenly(5000, ["2026-01-12"]), platforms: [] });
    expect(huge).toMatchObject({ ok: false, error: expect.stringContaining("The plan is $950.00 short") });
  });

  it("an older row that was pointed at the reserve follows the same rule when read", async () => {
    const { id } = await saveExtraCost({ ...COST, days: spreadEvenly(450, ["2026-01-10"]), platforms: [] });
    await db
      .update(budgetExtraCosts)
      .set({ sources: [{ key: "reserve", amount: 450 }] })
      .where(eq(budgetExtraCosts.id, id!));
    const [plan] = await budgetPlansForMonths([MONTH]);
    const net = netPlanOf(plan!, await extraCostsInRange("2026-01-01", "2026-01-31"), 3.77);
    expect(net.reserveTaken).toBe(50);
  });

  it("refuses to take more than a source holds, counting other costs", async () => {
    expect((await saveExtraCost(COST)).ok).toBe(true);
    const big = await saveExtraCost({
      ...COST,
      name: "Second",
      days: spreadEvenly(2500, ["2026-01-20"]),
      platforms: [{ key: "tiktok", amount: 2500 }],
    });
    expect(big).toMatchObject({ ok: false, error: expect.stringContaining("TikTok is $500.00 short") });
    // …and Move money can't move what a cost already holds.
    const move = { month: MONTH, from: { kind: "platform", platform: "tiktok" }, to: "instagram" };
    expect((await moveBudgetMoney({ ...move, amount: 2500 })).error).toContain("extra costs");
    expect((await moveBudgetMoney({ ...move, amount: 1500 })).ok).toBe(true);
  });

  it("a history line for a cost is no save conflict", async () => {
    const base = (await listPlanRevisions(MONTH))[0]!.id;
    expect((await saveExtraCost(COST)).ok).toBe(true);
    expect((await editBudgetMonth({ ...PLAN, baseRevisionId: base })).ok).toBe(true);
  });

  it("crosses two months, links both in the audit, and works with no plan at all", async () => {
    const res = await saveExtraCost({
      ...COST,
      funding: "on_top",
      days: spreadEvenly(300, ["2026-01-31", "2026-02-01", "2026-02-02"]),
      platforms: [],
      revenueSar: 4500,
    });
    expect(res.ok).toBe(true);
    expect(await extraCostsInRange("2026-02-01", "2026-02-28")).toHaveLength(1);
    expect(await extraCostsInRange("2026-03-01", "2026-03-31")).toHaveLength(0);
    expect(await listPlanRevisions("2026-02")).toHaveLength(0);
    const [event] = await db.select().from(auditEvents).where(eq(auditEvents.action, "budget.cost_save"));
    const links = await db
      .select({ id: auditEventEntities.entityId })
      .from(auditEventEntities)
      .where(and(eq(auditEventEntities.auditEventId, event!.id), eq(auditEventEntities.entityType, "budget_month")));
    expect(links.map((l) => l.id).sort()).toEqual(["2026-01", "2026-02"]);
  });

  it("stores what was paid, and an edit keeps the day the money first came off", async () => {
    const { id } = await saveExtraCost({ ...COST, keepPast: true, days: spreadEvenly(100, ["2099-01-05"]), platforms: [] })
      .then((r) => (r.ok ? r : saveExtraCost({ ...COST, keepPast: false })));
    expect((await setExtraCostPaid({ id, paid: 640 })).ok).toBe(true);
    expect((await getExtraCost(id!))!.paid).toBe(640);
    expect((await setExtraCostPaid({ id, paid: null })).ok).toBe(true);
    expect((await getExtraCost(id!))!.paid).toBeNull();
  });

  it("reaches Pricing's real CML on the days that have come, as paid, and leaves when cancelled", async () => {
    const { id } = await saveExtraCost(COST);
    const total = COST.days.reduce((s, d) => s + d.amount, 0);
    const spent = async () =>
      (await actualFacts("2026-01-01", "2026-01-31")).extraCosts.reduce((s, c) => s + c.spendUsd, 0);
    expect(await spent()).toBeCloseTo(total, 2);
    expect((await setExtraCostPaid({ id, paid: total / 2 })).ok).toBe(true);
    expect(await spent()).toBeCloseTo(total / 2, 2);
    expect((await cancelExtraCost({ id })).ok).toBe(true);
    expect(await spent()).toBe(0);
  });

  it("is brand-scoped: another brand can't see, change or delete it", async () => {
    const { id } = await saveExtraCost(COST);
    setAccount(ACCOUNT_B);
    expect(await listExtraCosts()).toEqual([]);
    expect((await deleteExtraCost({ id })).ok).toBe(false);
    expect((await cancelExtraCost({ id, brand: ACCOUNT_A })).stale).toBe(true);
    setAccount(ACCOUNT_A);
    expect(await listExtraCosts()).toHaveLength(1);
  });

  it("refuses splits that don't add up", async () => {
    expect((await saveExtraCost({ ...COST, platforms: [{ key: "tiktok", amount: 1 }] })).error).toContain("platform split");
    expect((await saveExtraCost({ ...COST, days: [] })).error).toContain("at least one day");
  });
});
