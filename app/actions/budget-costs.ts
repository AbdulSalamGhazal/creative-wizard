"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { brandUsdToSar } from "@/db/queries/fx";
import { requirePermission } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { brandChanged } from "@/lib/action-failure";
import { actionError } from "@/lib/action-error";
import { AUDIT_ACTIONS, writeAudit, type AuditAction } from "@/lib/audit";
import { todayIso } from "@/lib/date-presets";
import { monthEndIso, monthLabel, monthStartIso } from "@/lib/budget";
import {
  RESERVE_SOURCE,
  costPaid,
  costShortfalls,
  costTotal,
  type CostPart,
  type ExtraCost,
} from "@/lib/budget-costs";
import { PLATFORM_LABEL } from "@/lib/palette";
import { sar, usd } from "@/lib/format";
import {
  extraCostPaidSchema,
  extraCostRefSchema,
  saveExtraCostSchema,
} from "@/validators/budget-costs";
import {
  extraCostsInRange,
  getExtraCost,
  patchExtraCost,
  removeExtraCost,
  writeExtraCost,
} from "@/db/queries/budget-costs";
import {
  budgetPlansForMonths,
  insertPlanRevision,
  type MonthPlanRow,
} from "@/db/queries/budget";
import { planInputToSnapshot } from "@/validators/budget";
import { notifyRoutes } from "@/db/queries/notifications";

/**
 * Extra costs — permission `budget.manage`, audited on every month they touch.
 * A cost never rewrites a plan (lib/budget-costs.ts); each write leaves one
 * line in the history of every PLANNED month it touches, so the Plan page's
 * history says when the money was committed and what paid for it.
 */

export interface CostActionResult {
  ok: boolean;
  error?: string;
  stale?: boolean;
  id?: string;
}

const money = (cost: Pick<ExtraCost, "currency">, amount: number) =>
  cost.currency === "USD" ? usd(amount) : sar(amount);

const sourceLabel = (key: string) =>
  key === RESERVE_SOURCE ? "the reserve" : (PLATFORM_LABEL[key as keyof typeof PLATFORM_LABEL] ?? key);

const listSources = (sources: readonly CostPart[]) => sources.map((s) => sourceLabel(s.key)).join(", ");

const monthsOf = (cost: Pick<ExtraCost, "days"> | null): string[] => [
  ...new Set((cost?.days ?? []).map((d) => d.date.slice(0, 7))),
];

/** "Sara, partnership · $1,000 from TikTok" / "… on top of the plan". */
function describe(cost: Pick<ExtraCost, "name" | "currency" | "days" | "funding" | "sources">) {
  const amount = money(cost, costTotal(cost));
  return cost.funding === "from_plan"
    ? `${cost.name} · ${amount} from ${listSources(cost.sources)}`
    : `${cost.name} · ${amount} on top of the plan`;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The history line, notification and audit row every cost write leaves. */
async function recordCostChange(
  tx: Tx,
  input: {
    acct: string;
    userId: string;
    plans: MonthPlanRow[];
    months: string[];
    action: AuditAction;
    note: string;
    costId: string;
    label: string;
    meta: Record<string, unknown>;
  },
): Promise<void> {
  const { acct, userId, plans, months, note } = input;
  for (const plan of plans) {
    if (plan.allocations.length === 0 && plan.reserveSpendUsd <= 0) continue;
    await insertPlanRevision(
      tx,
      acct,
      plan.month,
      planInputToSnapshot({
        ...plan,
        mode: plan.planMode,
        days: plan.planDays,
      }),
      note,
      userId,
    );
  }
  await notifyRoutes(tx, acct, "budget.plan_saved", {
    title: note,
    body: months.map(monthLabel).join(", "),
    href: "/budget/costs",
    actorUserId: userId,
    entity: { type: "budget", id: monthStartIso(months[0]!) },
  });
  await writeAudit(tx, {
    accountId: acct,
    action: input.action,
    entityType: "budget",
    entityId: monthStartIso(months[0]!),
    entityLabel: input.label,
    actorUserId: userId,
    meta: { costId: input.costId, note, ...input.meta },
    touches: { budget_month: months },
  });
}

function revalidateCosts() {
  try {
    revalidatePath("/budget");
    revalidatePath("/budget/plan");
    revalidatePath("/budget/costs");
    revalidatePath("/price-structure");
  } catch (err) {
    console.warn("revalidatePath after an extra-cost change failed:", err);
  }
}

export async function saveExtraCost(input: unknown): Promise<CostActionResult> {
  try {
    const user = await requirePermission("budget.manage");
    const parsed = saveExtraCostSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the cost's details." };
    }
    const form = parsed.data;
    const acct = await getActiveAccountId();
    const moved = brandChanged(form.brand, acct);
    if (moved) return moved;

    const before = form.id ? await getExtraCost(form.id) : null;
    if (form.id && !before) return { ok: false, error: "That cost no longer exists." };
    if (before?.cancelledAt) {
      return { ok: false, error: "This cost is cancelled — bring it back before editing it." };
    }

    const fromPlan = form.funding === "from_plan";
    const cost: ExtraCost = {
      id: before?.id ?? "new",
      name: form.name,
      note: form.note === "" ? null : form.note,
      currency: form.currency,
      funding: form.funding,
      days: [...form.days].sort((a, b) => (a.date < b.date ? -1 : 1)),
      platforms: form.platforms.filter((p) => p.amount > 0),
      sources: fromPlan ? form.sources.filter((p) => p.amount > 0) : [],
      // An edit keeps the day the money first came off, so days already gone
      // don't move because someone fixed a name.
      takeFrom: fromPlan && form.keepPast ? (before?.takeFrom ?? todayIso()) : null,
      revenueSar: fromPlan ? 0 : form.revenueSar,
      paid: form.paid,
      cancelledAt: null,
    };

    const months = monthsOf(cost);
    const allMonths = [...new Set([...months, ...monthsOf(before)])].sort();
    const [plans, others, rate] = await Promise.all([
      budgetPlansForMonths(allMonths),
      extraCostsInRange(monthStartIso(months[0]!), monthEndIso(months[months.length - 1]!)),
      brandUsdToSar(acct),
    ]);
    const [short] = costShortfalls(
      plans,
      others.filter((c) => c.id !== cost.id),
      cost,
      rate,
    );
    if (short) {
      const where = short.source === RESERVE_SOURCE ? "The reserve" : sourceLabel(short.source);
      return {
        ok: false,
        error: `${where} is ${usd(short.amount)} short of this in ${monthLabel(short.month)}. Take less from it, or add the cost on top.`,
      };
    }

    const { id: _placeholder, cancelledAt: _live, ...values } = cost;
    const id = await db.transaction(async (tx) => {
      const written = await writeExtraCost(tx, acct, { ...values, id: before?.id }, user.id);
      if (!written) return null;
      await recordCostChange(tx, {
        acct,
        userId: user.id,
        plans,
        months: allMonths,
        action: AUDIT_ACTIONS.BUDGET_COST_SAVE,
        note: `Extra cost ${before ? "edited" : "added"}: ${describe(cost)}`,
        costId: written,
        label: cost.name,
        meta: {
          op: before ? "edit" : "add",
          amount: costTotal(cost),
          currency: cost.currency,
          funding: cost.funding,
          days: cost.days.length,
          paid: cost.paid,
          ...(before ? { amountBefore: costTotal(before) } : {}),
        },
      });
      return written;
    });
    if (!id) return { ok: false, error: "That cost no longer exists." };
    revalidateCosts();
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: actionError(err, "budget") };
  }
}

/** The shared half of paid / cancel / bring back / delete. */
async function changeCost(
  input: { id: string; brand?: string },
  change: (cost: ExtraCost) => {
    write: (tx: Tx, acct: string) => Promise<boolean>;
    action: AuditAction;
    note: string;
    meta: Record<string, unknown>;
    /** The cost as it will stand — checked against the plan when it takes money. */
    after?: ExtraCost;
  },
): Promise<CostActionResult> {
  const user = await requirePermission("budget.manage");
  const acct = await getActiveAccountId();
  const moved = brandChanged(input.brand, acct);
  if (moved) return moved;
  const cost = await getExtraCost(input.id);
  if (!cost) return { ok: false, error: "That cost no longer exists." };
  const months = monthsOf(cost);
  const plans = await budgetPlansForMonths(months);
  const { write, action, note, meta, after } = change(cost);
  if (after) {
    const [others, rate] = await Promise.all([
      extraCostsInRange(monthStartIso(months[0]!), monthEndIso(months[months.length - 1]!)),
      brandUsdToSar(acct),
    ]);
    const [short] = costShortfalls(plans, others.filter((c) => c.id !== cost.id), after, rate);
    if (short) {
      const where = short.source === RESERVE_SOURCE ? "The reserve" : sourceLabel(short.source);
      return {
        ok: false,
        error: `${where} no longer has the money for this in ${monthLabel(short.month)} — it is ${usd(short.amount)} short.`,
      };
    }
  }
  const done = await db.transaction(async (tx) => {
    if (!(await write(tx, acct))) return false;
    await recordCostChange(tx, {
      acct,
      userId: user.id,
      plans,
      months,
      action,
      note,
      costId: cost.id,
      label: cost.name,
      meta,
    });
    return true;
  });
  if (!done) return { ok: false, error: "That cost no longer exists." };
  revalidateCosts();
  return { ok: true, id: cost.id };
}

/** What was really paid — or null, back to "as planned". */
export async function setExtraCostPaid(input: unknown): Promise<CostActionResult> {
  try {
    const parsed = extraCostPaidSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Enter what was paid." };
    const { paid } = parsed.data;
    return await changeCost(parsed.data, (cost) => ({
      write: (tx, acct) => patchExtraCost(tx, acct, cost.id, { paid }),
      action: AUDIT_ACTIONS.BUDGET_COST_SAVE,
      note:
        paid === null
          ? `Extra cost ${cost.name}: paid as planned, ${money(cost, costTotal(cost))}`
          : `Extra cost ${cost.name}: paid ${money(cost, paid)} of ${money(cost, costTotal(cost))}`,
      meta: { op: "paid", paid, paidBefore: cost.paid, currency: cost.currency },
    }));
  } catch (err) {
    return { ok: false, error: actionError(err, "budget") };
  }
}

/** Cancel: nothing is spent, and money taken from the plan goes back to it. */
export async function cancelExtraCost(input: unknown): Promise<CostActionResult> {
  try {
    const parsed = extraCostRefSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid cost." };
    return await changeCost(parsed.data, (cost) => ({
      write: (tx, acct) => patchExtraCost(tx, acct, cost.id, { cancelledAt: new Date() }),
      action: AUDIT_ACTIONS.BUDGET_COST_CANCEL,
      note: `Extra cost cancelled: ${describe(cost)}`,
      meta: { op: "cancel", amount: costPaid(cost), currency: cost.currency },
    }));
  } catch (err) {
    return { ok: false, error: actionError(err, "budget") };
  }
}

export async function restoreExtraCost(input: unknown): Promise<CostActionResult> {
  try {
    const parsed = extraCostRefSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid cost." };
    return await changeCost(parsed.data, (cost) => ({
      write: (tx, acct) => patchExtraCost(tx, acct, cost.id, { cancelledAt: null }),
      action: AUDIT_ACTIONS.BUDGET_COST_CANCEL,
      note: `Extra cost brought back: ${describe(cost)}`,
      meta: { op: "restore", amount: costTotal(cost), currency: cost.currency },
      after: { ...cost, cancelledAt: null },
    }));
  } catch (err) {
    return { ok: false, error: actionError(err, "budget") };
  }
}

/** Delete — for one added by mistake; the audit line keeps what it was. */
export async function deleteExtraCost(input: unknown): Promise<CostActionResult> {
  try {
    const parsed = extraCostRefSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid cost." };
    return await changeCost(parsed.data, (cost) => ({
      write: (tx, acct) => removeExtraCost(tx, acct, cost.id),
      action: AUDIT_ACTIONS.BUDGET_COST_DELETE,
      note: `Extra cost deleted: ${describe(cost)}`,
      meta: {
        op: "delete",
        amount: costTotal(cost),
        currency: cost.currency,
        funding: cost.funding,
        paid: cost.paid,
        days: cost.days,
        platforms: cost.platforms,
        sources: cost.sources,
      },
    }));
  } catch (err) {
    return { ok: false, error: actionError(err, "budget") };
  }
}
