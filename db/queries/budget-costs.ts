import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { budgetExtraCosts, users } from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";
import { extraCostPartsSchema } from "@/validators/budget-costs";
import { costMonthOf, type CostMonth, type ExtraCost } from "@/lib/budget-costs";
import { monthEndIso, monthStartIso } from "@/lib/budget";
import { brandUsdToSar } from "@/db/queries/fx";
import { budgetPlansForMonths, plannedMonths } from "@/db/queries/budget";

/**
 * Extra costs (2026-12-24) — see lib/budget-costs.ts for what one means. Reads
 * are account-scoped; every write takes the account and the transaction.
 */

type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A cost as the pages list it: the cost, plus who added it and when. */
export interface ExtraCostRow extends ExtraCost {
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = {
  id: budgetExtraCosts.id,
  name: budgetExtraCosts.name,
  note: budgetExtraCosts.note,
  currency: budgetExtraCosts.currency,
  funding: budgetExtraCosts.funding,
  days: budgetExtraCosts.days,
  platforms: budgetExtraCosts.platforms,
  sources: budgetExtraCosts.sources,
  takeFrom: budgetExtraCosts.takeFrom,
  revenueSar: budgetExtraCosts.revenueSar,
  paidAmount: budgetExtraCosts.paidAmount,
  cancelledAt: budgetExtraCosts.cancelledAt,
  createdAt: budgetExtraCosts.createdAt,
  updatedAt: budgetExtraCosts.updatedAt,
  userName: users.name,
  userEmail: users.email,
};

function toRow(r: {
  id: string;
  name: string;
  note: string | null;
  currency: ExtraCost["currency"];
  funding: ExtraCost["funding"];
  days: unknown;
  platforms: unknown;
  sources: unknown;
  takeFrom: string | null;
  revenueSar: string;
  paidAmount: string | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  userName: string | null;
  userEmail: string | null;
}): ExtraCostRow | null {
  const parts = extraCostPartsSchema.safeParse({
    days: r.days,
    platforms: r.platforms,
    sources: r.sources,
  });
  if (!parts.success) {
    console.error(`Extra cost ${r.id} can't be read:`, parts.error.issues[0]?.message);
    return null;
  }
  return {
    id: r.id,
    name: r.name,
    note: r.note,
    currency: r.currency,
    funding: r.funding,
    ...parts.data,
    takeFrom: r.takeFrom,
    revenueSar: Number(r.revenueSar),
    paid: r.paidAmount === null ? null : Number(r.paidAmount),
    cancelledAt: r.cancelledAt?.toISOString() ?? null,
    createdBy: r.userName ?? r.userEmail,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Every cost with a day inside [from, to], cancelled ones included. */
export async function extraCostsInRange(from: string, to: string, brand?: string): Promise<ExtraCostRow[]> {
  const acct = brand ?? (await getActiveAccountId());
  const rows = await db
    .select(COLUMNS)
    .from(budgetExtraCosts)
    .leftJoin(users, eq(users.id, budgetExtraCosts.createdBy))
    .where(
      and(
        eq(budgetExtraCosts.accountId, acct),
        lte(budgetExtraCosts.firstDay, to),
        gte(budgetExtraCosts.lastDay, from),
      ),
    )
    .orderBy(desc(budgetExtraCosts.firstDay), desc(budgetExtraCosts.createdAt));
  return rows.flatMap((r) => toRow(r) ?? []);
}

/** Every cost the brand has, newest days first — the Extra costs page. */
export async function listExtraCosts(): Promise<ExtraCostRow[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select(COLUMNS)
    .from(budgetExtraCosts)
    .leftJoin(users, eq(users.id, budgetExtraCosts.createdBy))
    .where(eq(budgetExtraCosts.accountId, acct))
    .orderBy(desc(budgetExtraCosts.firstDay), desc(budgetExtraCosts.createdAt));
  return rows.flatMap((r) => toRow(r) ?? []);
}

/** The planned months a cost form can speak about, from `from` (YYYY-MM) on. */
export interface CostWindow {
  from: string;
  months: CostMonth[];
}

/**
 * What each planned month from `from` on still holds, for the cost form — the
 * figures only, never a month's day cells (`costMonthOf`). A month before the
 * window is simply not described; the save checks it either way.
 */
export async function costWindow(from: string, today: string): Promise<CostWindow> {
  const months = (await plannedMonths()).filter((m) => m >= from).sort();
  const last = months[months.length - 1];
  if (!last) return { from, months: [] };
  const [plans, costs, rate] = await Promise.all([
    budgetPlansForMonths(months),
    extraCostsInRange(monthStartIso(from), monthEndIso(last)),
    getActiveAccountId().then(brandUsdToSar),
  ]);
  return { from, months: plans.map((p) => costMonthOf(p, costs, rate, today)) };
}

/** One cost, account-scoped: another brand's id is simply not found. */
export async function getExtraCost(id: string): Promise<ExtraCostRow | null> {
  const acct = await getActiveAccountId();
  const [row] = await db
    .select(COLUMNS)
    .from(budgetExtraCosts)
    .leftJoin(users, eq(users.id, budgetExtraCosts.createdBy))
    .where(and(eq(budgetExtraCosts.accountId, acct), eq(budgetExtraCosts.id, id)))
    .limit(1);
  return row ? toRow(row) : null;
}

/** Insert (no `id`) or replace one cost. Returns its id, or null when gone. */
export async function writeExtraCost(
  exec: Exec,
  acct: string,
  cost: Omit<ExtraCost, "id" | "cancelledAt"> & { id?: string },
  userId: string,
): Promise<string | null> {
  const values = {
    name: cost.name,
    note: cost.note,
    currency: cost.currency,
    funding: cost.funding,
    days: cost.days,
    firstDay: cost.days[0]!.date,
    lastDay: cost.days[cost.days.length - 1]!.date,
    platforms: cost.platforms,
    sources: cost.sources,
    takeFrom: cost.takeFrom,
    revenueSar: cost.revenueSar.toFixed(2),
    paidAmount: cost.paid === null ? null : cost.paid.toFixed(2),
  };
  if (cost.id === undefined) {
    const [row] = await exec
      .insert(budgetExtraCosts)
      .values({ ...values, accountId: acct, createdBy: userId })
      .returning({ id: budgetExtraCosts.id });
    return row?.id ?? null;
  }
  const [row] = await exec
    .update(budgetExtraCosts)
    .set({ ...values, updatedAt: new Date() })
    .where(and(eq(budgetExtraCosts.accountId, acct), eq(budgetExtraCosts.id, cost.id)))
    .returning({ id: budgetExtraCosts.id });
  return row?.id ?? null;
}

export async function patchExtraCost(
  exec: Exec,
  acct: string,
  id: string,
  patch: { paid?: number | null; cancelledAt?: Date | null },
): Promise<boolean> {
  const rows = await exec
    .update(budgetExtraCosts)
    .set({
      ...(patch.paid !== undefined
        ? { paidAmount: patch.paid === null ? null : patch.paid.toFixed(2) }
        : {}),
      ...(patch.cancelledAt !== undefined ? { cancelledAt: patch.cancelledAt } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(budgetExtraCosts.accountId, acct), eq(budgetExtraCosts.id, id)))
    .returning({ id: budgetExtraCosts.id });
  return rows.length > 0;
}

export async function removeExtraCost(exec: Exec, acct: string, id: string): Promise<boolean> {
  const rows = await exec
    .delete(budgetExtraCosts)
    .where(and(eq(budgetExtraCosts.accountId, acct), eq(budgetExtraCosts.id, id)))
    .returning({ id: budgetExtraCosts.id });
  return rows.length > 0;
}
