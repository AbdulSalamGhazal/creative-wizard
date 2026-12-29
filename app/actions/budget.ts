"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { brandUsdToSar } from "@/db/queries/fx";
import { requirePermission } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { brandChanged } from "@/lib/action-failure";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import {
  daysInMonth,
  monthEndIso,
  monthLabel,
  monthStartIso,
  planSeriesSourceOf,
  revenueFromRoas,
  round2,
  toBudgetObjective,
  validateWeight,
  type PlanDayCell,
  type PlanMode,
} from "@/lib/budget";
import {
  type BudgetPlanSnapshot,
  COMMIT_MAX_MONTHS,
  commitPlanSchema,
  copyPlanSchema,
  editPlanSchema,
  movePlanMoneySchema,
  planInputToSnapshot,
  planSchema,
  previewCommitSchema,
  restoreRevisionSchema,
  savePlanSchema,
  snapshotToPlanInput,
} from "@/validators/budget";
import {
  budgetPlansForMonths,
  copyBudgetMonth,
  getBudgetMonth,
  getPlanRevision,
  getUsdToSarRate,
  listPlanRevisions,
  insertPlanRevision,
  plannedMonths,
  replaceBudgetMonth,
  spentCells,
  type BudgetPlanInput,
} from "@/db/queries/budget";
import { actionError } from "@/lib/action-error";
import { composeEdit, splitPlanAt, type KeepMode, type OpenAmount } from "@/lib/budget-edit";
import { PLAN_SOURCE, netPlanOf, type CostablePlan } from "@/lib/budget-costs";
import { extraCostsInRange } from "@/db/queries/budget-costs";
import { applyPlanMove } from "@/lib/budget-move";
import {
  budgetDaysOf,
  commitBaseOf,
  commitSpans,
  commitToMonth,
  hasRest,
  planTotals,
  sameTotals,
  splitOf,
  splitOverSpans,
  totalsOver,
  type BudgetTotals,
  type CommitPlan,
  type CommitSpan,
  type CommitSplit,
  type RestChoice,
} from "@/lib/budget-commit";
import { requirePriceStructureAccess } from "@/lib/price-structure-access";
import { getVersion, markCommitted, type VersionRow } from "@/db/queries/price-structure";
import { plannedExtraDays } from "@/db/queries/price-structure-actual";
import { computePlan, planDates, planExtraPerDay, planOf } from "@/price-structure/engine/plan";
import { VERSION_GONE_MESSAGE } from "@/price-structure/messages";
import { PLATFORM_LABEL } from "@/lib/palette";
import { notifyRoutes } from "@/db/queries/notifications";
import { isolate } from "@/lib/bidi";
import { usd } from "@/lib/format";

/**
 * Budget mutations — permission `budget.manage`, all audited `budget.update`
 * with the month + a compact diff summary. Any month is editable (no locking —
 * a deliberate decision; the audit trail is the guard).
 */

export interface BudgetActionResult {
  ok: boolean;
  error?: string;
  copied?: number;
  /** The tab is out of step (its brand moved) — only a reload fixes it. */
  stale?: boolean;
  /** Someone else saved this month since the page loaded (nothing was written). */
  conflict?: PlanConflict;
}

/** Who saved the month in between, and the plan as they left it. */
export interface PlanConflict {
  savedBy: string;
  savedAt: string;
  note: string | null;
  snapshot: BudgetPlanSnapshot | null;
}

const CONFLICT_MESSAGE = "Someone else saved this month while you were editing.";

/**
 * The plan moved since the page loaded? Compared by CONTENT: a history line
 * that left the plan as it was (an extra cost added beside it) is no conflict.
 */
async function conflictSince(
  month: string,
  baseRevisionId: string | null | undefined,
): Promise<PlanConflict | null> {
  if (baseRevisionId === undefined) return null; // the caller doesn't track it
  const [latest] = await listPlanRevisions(month, 1);
  if (!latest || latest.id === baseRevisionId) return null;
  const base = baseRevisionId ? await getPlanRevision(baseRevisionId) : null;
  if (base && latest.snapshot && sameSnapshot(base.snapshot, latest.snapshot)) return null;
  return {
    savedBy: latest.savedBy,
    savedAt: latest.createdAt,
    note: latest.note,
    snapshot: latest.snapshot,
  };
}

/**
 * The write every planner action ends in: ONE transaction holding the plan
 * (`replaceBudgetMonth`), its revision and its notification, then the
 * revalidation and the audit line.
 */
async function persistPlan(input: PlanWrite): Promise<void> {
  const written = await db.transaction((tx) => writePlan(tx, input));
  revalidateBudget();
  await auditPlan(input, written);
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface PlanWrite {
  acct: string;
  userId: string;
  month: string;
  plan: BudgetPlanInput;
  note: string | null;
  source: "editor" | "upload" | "delete" | "pricing";
  beforeDelete?: BudgetPlanSnapshot | null;
  /** What the audit line says beyond the plan's own figures. */
  meta?: Record<string, unknown>;
}

/** The plan, its revision and its notification, inside the caller's transaction. */
async function writePlan(tx: Tx, input: PlanWrite): Promise<BudgetPlanInput> {
  const { acct, userId, month, plan: toWrite, note, source, beforeDelete = null } = input;
  if (beforeDelete) {
    await insertPlanRevision(tx, acct, month, beforeDelete, "Before deletion", userId);
  }
  const plan = await replaceBudgetMonth(tx, acct, month, toWrite);
  await insertPlanRevision(tx, acct, month, planInputToSnapshot(plan), note, userId);
  // Inside the save's own transaction — see the notifications module rule.
  await notifyRoutes(tx, acct, "budget.plan_saved", {
    title: `${monthLabel(month)}'s budget plan was ${
      source === "upload" ? "uploaded" : source === "delete" ? "deleted" : source === "pricing" ? "set from Pricing" : "saved"
    }`,
    body:
      source === "delete"
        ? `${note} — the previous plan is in the history of plan changes.`
        : note?.trim()
          ? note.trim()
          : `${plan.allocations.length} ${
              plan.allocations.length === 1 ? "allocation" : "allocations"
            }, ${usd(plan.allocations.reduce((sum, a) => sum + a.plannedSpend, 0))} planned${
              plan.mode === "daily" ? ", day by day" : ""
            }`,
    href: `/budget/plan?month=${month}`,
    actorUserId: userId,
    entity: { type: "budget", id: monthStartIso(month) },
    // A commit is one act over several months: "committed to Budget" says it.
    unlessTold: source === "pricing" ? "pricing.committed" : undefined,
  });
  return plan;
}

async function auditPlan(input: PlanWrite, written: BudgetPlanInput): Promise<void> {
  const { userId, month, note, source, beforeDelete = null } = input;
  await logAudit({
    action: AUDIT_ACTIONS.BUDGET_UPDATE,
    entityType: "budget",
    entityId: monthStartIso(month),
    entityLabel: `Plan for ${monthLabel(month)}`,
    actorUserId: userId,
    meta: {
      // The upload shares this writer — `op` is what keeps the two apart in
      // the trail (see planSourceSchema).
      op: source === "editor" ? "save" : source,
      month,
      mode: written.mode ?? "curve",
      allocations: written.allocations.length,
      plannedSpendTotal: written.allocations.reduce((sum, a) => sum + a.plannedSpend, 0),
      plannedRevenueSar: written.plannedRevenueSar,
      reserveSpendUsd: written.reserveSpendUsd ?? 0,
      weightOverrides:
        written.mode === "daily"
          ? 0
          : Object.values(written.dayWeights ?? {}).filter((w) => w !== 1).length,
      dayCells: written.days?.length ?? 0,
      targetRoas: written.targetRoas ?? null,
      note,
      ...(source === "delete" ? { snapshotBeforeDelete: beforeDelete !== null } : {}),
      ...input.meta,
    },
  });
}

export async function saveBudgetMonth(input: unknown): Promise<BudgetActionResult> {
  try {
    const user = await requirePermission("budget.manage");
    const parsed = savePlanSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid plan" };
    }
    const {
      month,
      allocations,
      plannedRevenueSar,
      reserveSpendUsd,
      dayWeights,
      note,
      source,
      mode,
      days,
      targetRoas,
    } = parsed.data;

    const problem = planShapeProblem(month, parsed.data);
    if (problem) return { ok: false, error: problem };

    const acct = await getActiveAccountId();
    // Pinned to the brand the page rendered under: a brand switched in
    // another tab would save this plan into the OTHER brand (2026-11-01).
    const moved = brandChanged(parsed.data.brand, acct);
    if (moved) return moved;

    if (!parsed.data.overwrite) {
      const conflict = await conflictSince(month, parsed.data.baseRevisionId);
      if (conflict) return { ok: false, error: CONFLICT_MESSAGE, conflict };
    }

    // DELETE: refuse a month with nothing to delete, and make sure the plan
    // being removed is IN Revisions — the confirm dialog promises that. Every
    // plan written since 0040 already has its revision; one that predates
    // revisions (or whose latest revision no longer matches it) gets a
    // "Before deletion" snapshot in the same transaction, first.
    let beforeDelete: BudgetPlanSnapshot | null = null;
    if (source === "delete") {
      const current = await getBudgetMonth(month);
      const hasPlan =
        current.allocations.length > 0 ||
        current.plannedRevenueSar !== null ||
        current.reserveSpendUsd > 0 ||
        current.planMode === "daily";
      if (!hasPlan) return { ok: false, error: `${monthLabel(month)} has no plan to delete.` };
      const snapshot = planInputToSnapshot({
        allocations: current.allocations,
        plannedRevenueSar: current.plannedRevenueSar,
        reserveSpendUsd: current.reserveSpendUsd,
        dayWeights: current.dayWeightOverrides,
        mode: current.planMode,
        days: current.planDays,
        targetRoas: current.targetRoas,
        dayRevenue: current.dayRevenue,
        unplannedDays: current.unplannedDays,
      });
      const [latest] = await listPlanRevisions(month, 1);
      if (!latest?.snapshot || !sameSnapshot(latest.snapshot, snapshot)) beforeDelete = snapshot;
    }

    const rate = mode === "daily" ? await brandRate(acct) : 0;
    const toWrite: BudgetPlanInput = {
      allocations,
      // A daily month's target is DERIVED from its ROAS (the client's figure
      // is only what it showed); the writer stores this echo.
      plannedRevenueSar:
        mode === "daily"
          ? targetRoas === null
            ? null
            : revenueFromRoas(
                targetRoas,
                days.reduce((sum, d) => sum + d.plannedSpend, 0),
                rate,
              ) || null
          : plannedRevenueSar,
      reserveSpendUsd,
      dayWeights: Object.fromEntries(dayWeights.map((w) => [w.day, w.weight])),
      mode,
      days,
      targetRoas,
      dayRevenue: null,
      unplannedDays: parsed.data.unplannedDays,
    };
    await persistPlan({
      acct,
      userId: user.id,
      month,
      plan: toWrite,
      note: source === "delete" ? note?.trim() || "Plan deleted" : (note ?? null),
      source,
      beforeDelete,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

/**
 * Two snapshots describe the same plan — compared on a canonical form (rows
 * sorted, money to the cent, weight-1 days dropped), so storage order and
 * float dust never count as a difference.
 */
function sameSnapshot(a: BudgetPlanSnapshot, b: BudgetPlanSnapshot): boolean {
  const canon = (s: BudgetPlanSnapshot) =>
    JSON.stringify({
      allocations: s.allocations
        .map((x) => `${x.platform}|${x.objective}|${x.plannedSpend.toFixed(2)}`)
        .sort(),
      days: s.days
        .map((x) => `${x.day}|${x.platform}|${x.objective}|${x.plannedSpend.toFixed(2)}`)
        .sort(),
      revenue: s.plannedRevenueSar === null ? null : s.plannedRevenueSar.toFixed(2),
      reserve: s.reserveSpendUsd.toFixed(2),
      weights: Object.entries(s.dayWeights)
        .filter(([, w]) => w !== 1)
        .map(([d, w]) => `${Number(d)}:${w}`)
        .sort(),
      mode: s.mode,
      roas: s.targetRoas,
      dayRevenue: s.dayRevenue?.map((v) => v.toFixed(2)) ?? null,
      unplanned: [...s.unplannedDays].sort((x, y) => x - y),
    });
  return canon(a) === canon(b);
}

/**
 * What `planSchema` can't see: the month's real length, and duplicates. Shared
 * by save and restore, so a snapshot is held to the same rules as a typed plan.
 */
function planShapeProblem(
  month: string,
  plan: {
    allocations: Array<{ platform: string; objective: string }>;
    dayWeights: Array<{ day: number; weight: number }>;
    mode: "curve" | "daily";
    days: Array<{ day: number; platform: string; objective: string }>;
  },
): string | null {
  // Weights: within the month's real length and the allowed bounds. Weight 1
  // rows are simply not persisted (absent = 1).
  const monthDays = daysInMonth(monthStartIso(month));
  for (const w of plan.dayWeights) {
    if (w.day > monthDays) return `Day ${w.day} doesn't exist in ${monthLabel(month)}.`;
    if (w.weight !== 1 && !validateWeight(w.weight)) {
      return "A day can be anything from off (0) to 1,000 times a normal day.";
    }
  }
  if (new Set(plan.dayWeights.map((w) => w.day)).size !== plan.dayWeights.length) {
    return "Duplicate day weight.";
  }
  // One row per platform×objective (the unique index would refuse anyway —
  // catch it here with a friendlier message). Daily plans derive theirs.
  if (plan.mode === "curve") {
    const combos = new Set(plan.allocations.map((a) => `${a.platform}|${a.objective}`));
    if (combos.size !== plan.allocations.length) return "Duplicate platform × objective row.";
  }
  for (const d of plan.days) {
    if (d.day > monthDays) return `Day ${d.day} doesn't exist in ${monthLabel(month)}.`;
  }
  const cells = new Set(plan.days.map((d) => `${d.day}|${d.platform}|${d.objective}`));
  if (cells.size !== plan.days.length) return "Duplicate day × platform × objective cell.";
  return null;
}

/** The brand's one USD→SAR rate (Admin → Brands). */
const brandRate = (acct: string): Promise<number> => brandUsdToSar(acct);

/**
 * THE PLANNER'S SAVE (2026-12-24, the Budget rebuild). The page posts the
 * money of the days it may change — the whole month, or the days from
 * `openFrom` when past days are kept — and the kept days are read from the
 * STORED plan here, so no browser can rewrite them.
 *
 * A whole-month edit of a curve month (or one that redraws the curve) stays a
 * curve month; anything a single curve can't hold is stored as day cells
 * (`composeEdit`), which every reader already understands.
 */
export async function editBudgetMonth(input: unknown): Promise<BudgetActionResult> {
  try {
    const user = await requirePermission("budget.manage");
    const parsed = editPlanSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid plan" };
    }
    const edit = parsed.data;
    const problem = planShapeProblem(edit.month, {
      allocations: edit.allocations,
      dayWeights: edit.dayWeights,
      mode: "curve",
      days: [],
    });
    if (problem) return { ok: false, error: problem };
    const acct = await getActiveAccountId();
    const moved = brandChanged(edit.brand, acct);
    if (moved) return moved;
    if (!edit.overwrite) {
      const conflict = await conflictSince(edit.month, edit.baseRevisionId);
      if (conflict) return { ok: false, error: CONFLICT_MESSAGE, conflict };
    }
    const composed = await planFromEdit(edit);
    if (!composed.ok) return composed;
    await persistPlan({
      acct,
      userId: user.id,
      month: edit.month,
      plan: composed.plan,
      note: edit.note ?? null,
      source: "editor",
      meta:
        edit.openFrom > 1 ? { keptDaysBefore: edit.openFrom, keptAs: edit.keep } : undefined,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

/** An edit applied to the stored month → the plan the one writer is given. */
async function planFromEdit(edit: {
  month: string;
  openFrom: number;
  keep: KeepMode;
  allocations: OpenAmount[];
  plannedRevenueSar: number | null;
  reserveSpendUsd: number;
  dayWeights: Array<{ day: number; weight: number }>;
  curveChanged: boolean;
  unplannedDays: number[];
}): Promise<{ ok: true; plan: BudgetPlanInput } | { ok: false; error: string }> {
  const { month, openFrom, keep } = edit;
  const monthDays = daysInMonth(monthStartIso(month));
  if (openFrom > monthDays) {
    return { ok: false, error: `${monthLabel(month)} has no day ${openFrom}.` };
  }
  const weights = Object.fromEntries(edit.dayWeights.map((w) => [w.day, w.weight]));
  const current = await getBudgetMonth(month);
  if (openFrom === 1 && (current.planMode === "curve" || edit.curveChanged)) {
    return {
      ok: true,
      plan: {
        allocations: edit.allocations,
        plannedRevenueSar: edit.plannedRevenueSar,
        reserveSpendUsd: edit.reserveSpendUsd,
        dayWeights: weights,
        mode: "curve",
        unplannedDays: edit.unplannedDays,
      },
    };
  }
  let anyOpen = false;
  for (let day = openFrom; day <= monthDays; day++) anyOpen ||= (weights[day] ?? 1) > 0;
  if (edit.curveChanged && !anyOpen) {
    return { ok: false, error: "Every remaining day is off — leave at least one day on." };
  }
  const composed = composeEdit({
    base: planSeriesSourceOf(current, month),
    openFrom,
    keep,
    spent: openFrom > 1 && keep === "spent" ? await spentCells(month) : undefined,
    open: edit.allocations,
    openRevenueSar: edit.plannedRevenueSar,
    weights: edit.curveChanged ? weights : null,
  });
  return {
    ok: true,
    plan: {
      allocations: [],
      plannedRevenueSar: composed.plannedRevenueSar,
      reserveSpendUsd: edit.reserveSpendUsd,
      mode: "daily",
      days: composed.days,
      targetRoas: null,
      dayRevenue: composed.dayRevenue,
      unplannedDays: [
        ...current.unplannedDays.filter((d) => d < openFrom),
        ...edit.unplannedDays.filter((d) => d >= openFrom),
      ],
    },
  };
}

/**
 * Copy a plan from ANY month that has one — not just the previous month. The
 * destination is replaced entirely (allocations, target, reserve, weights) and
 * the result is recorded as a revision inside the same transaction.
 */
export async function copyBudgetFromMonth(input: unknown): Promise<BudgetActionResult> {
  try {
    const user = await requirePermission("budget.manage");
    const parsed = copyPlanSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid month." };
    }
    const { month, from } = parsed.data;
    const acct = await getActiveAccountId();
    // Pinned to the brand the page rendered under (2026-11-01).
    const moved = brandChanged(parsed.data.brand, acct);
    if (moved) return moved;

    const copied = await db.transaction(async (tx) => {
      const result = await copyBudgetMonth(tx, acct, from, month);
      if (result.allocations === 0 && !result.hasTarget) return result;
      await insertPlanRevision(
        tx,
        acct,
        month,
        planInputToSnapshot(result.plan),
        `Copied from ${monthLabel(from)}`,
        user.id,
      );
      // A copy CHANGES the month's plan, so it is a plan_saved event like any
      // other — missed when the spine shipped. Same in-transaction rule.
      await notifyRoutes(tx, acct, "budget.plan_saved", {
        title: `${monthLabel(month)}'s plan was copied from ${monthLabel(from)}`,
        body: `${result.allocations} ${
          result.allocations === 1 ? "allocation" : "allocations"
        } replaced${result.hasTarget ? ", revenue target included" : ""}${
          result.plan.mode === "daily" ? " — planned day by day, like the source" : ""
        }.`,
        href: `/budget/plan?month=${month}`,
        actorUserId: user.id,
        entity: { type: "budget", id: monthStartIso(month) },
      });
      return result;
    });
    if (copied.allocations === 0 && !copied.hasTarget) {
      return { ok: false, error: `${monthLabel(from)} has no plan to copy.` };
    }

    revalidateBudget();
    await logAudit({
      action: AUDIT_ACTIONS.BUDGET_UPDATE,
      entityType: "budget",
      entityId: monthStartIso(month),
      entityLabel: `Plan for ${monthLabel(month)}`,
      actorUserId: user.id,
      meta: {
        op: "copy_from",
        from,
        mode: copied.plan.mode ?? "curve",
        allocations: copied.allocations,
        dayCells: copied.plan.days?.length ?? 0,
        hasTarget: copied.hasTarget,
      },
    });
    return { ok: true, copied: copied.allocations };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

/**
 * Restore a past revision onto its own month. The snapshot is re-validated
 * through `planSchema` FIRST: one written before a vocabulary change (a retired
 * objective, say) fails loudly here rather than being half-applied. The restore
 * is itself a plan write, so it records a new revision of its own.
 */
/**
 * ONE revision's snapshot, for the Plan drawer to show when it is picked (D14,
 * 2026-10) — READ-ONLY: no revalidation, no audit, nothing written. Reading
 * the history needs what opening Plan needs, and the read is account-scoped: another brand's id is simply not found.
 */
export async function loadPlanRevision(
  input: unknown,
): Promise<{ ok: true; snapshot: BudgetPlanSnapshot } | { ok: false; error: string }> {
  try {
    await requirePermission("open.budget_plan");
    const parsed = restoreRevisionSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid revision." };
    const revision = await getPlanRevision(parsed.data.revisionId);
    if (!revision) return { ok: false, error: "That revision no longer exists, or can't be read." };
    return { ok: true, snapshot: revision.snapshot };
  } catch (err) {
    return { ok: false, error: actionError(err, "budget") };
  }
}

/**
 * MOVE MONEY from Today (2026-11-14): shift part of a month's plan from one
 * platform — or the reserve — to another. The page posts the MOVE; this reads
 * the STORED plan, applies it (`applyPlanMove`), and hands the result to
 * `saveBudgetMonth`, so it is validated, written by the one writer with its
 * revision in the same transaction, notified, audited and revalidated exactly
 * like an editor save. A stale tab therefore can't overwrite a colleague's
 * edit: only the move itself is its own.
 *
 * With past days kept (the page's default on a running month) the money moves
 * between the REMAINING days only, on whichever kind of month this is.
 */
export async function moveBudgetMoney(input: unknown): Promise<BudgetActionResult> {
  try {
    const user = await requirePermission("budget.manage");
    const parsed = movePlanMoneySchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Enter an amount to move." };
    const { month, from, to, amount, note, brand, openFrom } = parsed.data;
    const acct = await getActiveAccountId();
    const moved = brandChanged(brand, acct);
    if (moved) return moved;

    const current = await getBudgetMonth(month);
    const split = splitPlanAt(planSeriesSourceOf(current, month), openFrom);
    const result = applyPlanMove(
      { allocations: split.openAllocations, reserveSpendUsd: current.reserveSpendUsd },
      { from, to, amount },
      current.allocations.map((a) => ({ ...a, objective: toBudgetObjective(a.objective) })),
    );
    if (!result.ok) return { ok: false, error: result.error };

    const composed = await planFromEdit({
      month,
      openFrom,
      keep: "planned",
      allocations: [...result.allocations],
      plannedRevenueSar: split.openRevenueSar,
      reserveSpendUsd: result.reserveSpendUsd,
      dayWeights: Object.entries(current.dayWeightOverrides).map(([day, weight]) => ({
        day: Number(day),
        weight,
      })),
      curveChanged: false,
      unplannedDays: current.unplannedDays,
    });
    if (!composed.ok) return composed;

    // Money an extra cost already takes from the plan isn't there to move.
    const [costs, rate] = await Promise.all([
      extraCostsInRange(monthStartIso(month), monthEndIso(month)),
      brandRate(acct),
    ]);
    const shortOf = (plan: CostablePlan) =>
      new Map(netPlanOf(plan, costs, rate).short.map((x) => [x.source, x.amount]));
    const before = shortOf(costable(month, current));
    const after = shortOf(
      costable(month, {
        ...composed.plan,
        reserveSpendUsd: composed.plan.reserveSpendUsd ?? 0,
        dayWeightOverrides: composed.plan.dayWeights ?? {},
        planMode: composed.plan.mode ?? "curve",
        planDays: composed.plan.days ?? [],
        targetRoas: null,
      }),
    );
    for (const [key, amount] of after) {
      if (amount <= (before.get(key) ?? 0)) continue;
      const name = key === PLAN_SOURCE ? "The plan" : (PLATFORM_LABEL[key as keyof typeof PLATFORM_LABEL] ?? key);
      return {
        ok: false,
        error: `${name} pays for extra costs — moving this would leave it ${usd(amount)} short.`,
      };
    }
    const source = from.kind === "reserve" ? "the reserve" : PLATFORM_LABEL[from.platform];
    const what = `Moved ${usd(amount)} from ${source} to ${PLATFORM_LABEL[to]}`;
    await persistPlan({
      acct,
      userId: user.id,
      month,
      plan: composed.plan,
      // The move is always in the history, with the reason beside it.
      note: note ? `${what} — ${note}` : what,
      source: "editor",
      meta: openFrom > 1 ? { keptDaysBefore: openFrom, keptAs: "planned" } : undefined,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "budget") };
  }
}

/** A month's plan in the shape the extra-cost rules read. */
function costable(
  month: string,
  plan: {
    allocations: ReadonlyArray<{ platform: string; objective: string; plannedSpend: number }>;
    plannedRevenueSar: number | null;
    reserveSpendUsd: number;
    dayWeightOverrides: Record<number, number>;
    planMode: PlanMode;
    planDays: PlanDayCell[];
    targetRoas: number | null;
  },
): CostablePlan {
  return {
    month,
    allocations: plan.allocations.map((a) => ({ ...a, objective: toBudgetObjective(a.objective) })),
    plannedRevenueSar: plan.plannedRevenueSar,
    reserveSpendUsd: plan.reserveSpendUsd,
    dayWeights: plan.dayWeightOverrides,
    planMode: plan.planMode,
    planDays: plan.planDays,
    targetRoas: plan.targetRoas,
  };
}

export async function restorePlanRevision(input: unknown): Promise<BudgetActionResult> {
  try {
    const user = await requirePermission("budget.manage");
    const parsed = restoreRevisionSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid revision." };
    // Pinned to the brand the page rendered under — before the revision is
    // looked up in the cookie's brand (2026-11-01).
    const moved = brandChanged(parsed.data.brand, await getActiveAccountId());
    if (moved) return moved;

    // Account-scoped read: a revision id from another brand is simply not found.
    const revision = await getPlanRevision(parsed.data.revisionId);
    if (!revision) {
      return { ok: false, error: "That revision no longer exists, or can't be read." };
    }

    const plan = planSchema.safeParse(snapshotToPlanInput(revision.snapshot, revision.month));
    if (!plan.success) {
      return {
        ok: false,
        error: `This revision can't be restored — ${plan.error.issues[0]?.message ?? "it no longer matches the current plan format"}.`,
      };
    }

    const shape = planShapeProblem(revision.month, plan.data);
    if (shape) return { ok: false, error: `This revision can't be restored — ${shape}` };

    const acct = await getActiveAccountId();
    const savedAt = new Date(revision.createdAt).toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    });
    // The snapshot's MODE comes back with it: a daily revision restores as a
    // daily month (its cells, its ROAS), a curve one — including every
    // snapshot from before modes existed — as a curve month.
    const restoredMode = plan.data.mode;
    const rate = restoredMode === "daily" ? await brandRate(acct) : 0;
    const restored: BudgetPlanInput = {
      allocations: plan.data.allocations,
      plannedRevenueSar:
        restoredMode === "daily" && !plan.data.dayRevenue
          ? plan.data.targetRoas === null
            ? null
            : revenueFromRoas(
                plan.data.targetRoas,
                plan.data.days.reduce((sum, d) => sum + d.plannedSpend, 0),
                rate,
              ) || null
          : plan.data.plannedRevenueSar,
      reserveSpendUsd: plan.data.reserveSpendUsd,
      dayWeights: Object.fromEntries(plan.data.dayWeights.map((w) => [w.day, w.weight])),
      mode: restoredMode,
      days: plan.data.days,
      targetRoas: plan.data.targetRoas,
      dayRevenue: plan.data.dayRevenue,
      unplannedDays: plan.data.unplannedDays,
    };
    await db.transaction(async (tx) => {
      const written = await replaceBudgetMonth(tx, acct, revision.month, restored);
      await insertPlanRevision(
        tx,
        acct,
        revision.month,
        planInputToSnapshot(written),
        `Restored from ${savedAt} UTC`,
        user.id,
      );
      await notifyRoutes(tx, acct, "budget.plan_restored", {
        title: `${monthLabel(revision.month)}'s plan was restored to the ${savedAt} UTC revision`,
        body: revision.note ?? null,
        href: `/budget/plan?month=${revision.month}`,
        actorUserId: user.id,
        entity: { type: "budget", id: monthStartIso(revision.month) },
      });
    });

    revalidateBudget();
    await logAudit({
      action: AUDIT_ACTIONS.BUDGET_UPDATE,
      entityType: "budget",
      entityId: monthStartIso(revision.month),
      entityLabel: `Plan for ${monthLabel(revision.month)}`,
      actorUserId: user.id,
      meta: {
        op: "restore",
        month: revision.month,
        revisionId: revision.id,
        restoredFrom: revision.createdAt,
        mode: restoredMode,
        allocations: plan.data.allocations.length,
      },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

/** One month of a commit: its targets now, and after either choice for its other days. */
export interface CommitMonthPreview extends CommitSpan {
  /** The whole month in Budget today; null = no plan. */
  now: BudgetTotals | null;
  keep: BudgetTotals;
  empty: BudgetTotals;
  /** The days outside the plan hold a plan of their own, so there is a choice to make. */
  hasRest: boolean;
  /** Whose platform split it takes when it has none (YYYY-MM); null with none anywhere. */
  splitFrom: string | null;
  /** No split to take: the money waits in the reserve. */
  toReserve: boolean;
  baseRevisionId: string | null;
}

export interface CommitPreview {
  from: string;
  to: string;
  total: BudgetTotals;
  months: CommitMonthPreview[];
}

type CommitWork =
  | { ok: false; error: string }
  | { ok: true; version: VersionRow; from: string; to: string; total: BudgetTotals; months: Array<{ span: CommitSpan; write: (rest: RestChoice) => CommitPlan; preview: CommitMonthPreview }> };

/** Everything a commit needs, read from what is SAVED: the setup's plan and Budget as it stands. */
async function commitWork(acct: string, versionId: string): Promise<CommitWork> {
  const version = await getVersion(acct, versionId);
  if (!version) return { ok: false, error: VERSION_GONE_MESSAGE };
  const plan = planOf(version.data);
  const dates = plan && planDates(plan);
  if (!plan || !dates) return { ok: false, error: "Choose the plan's dates first." };
  // A plan that starts from a CML target spends what the extra costs leave.
  const extras = await plannedExtraDays(acct, dates.from, dates.to);
  const result = computePlan(plan, version.data.products, version.data.settings, planExtraPerDay(plan, extras));
  if (result.outOfReach) return { ok: false, error: "This plan's CML target is out of reach." };
  const total = planTotals(result, version.data.settings.usdToSar);
  if (!(total.revenueSar > 0)) return { ok: false, error: "This plan sells nothing yet." };

  const spans = commitSpans(dates.from, dates.to);
  if (spans.length > COMMIT_MAX_MONTHS) return { ok: false, error: `A plan of more than ${COMMIT_MAX_MONTHS} months can't be committed.` };
  const spend = splitOverSpans(total.spendUsd, spans);
  const revenue = splitOverSpans(total.revenueSar, spans);
  const [planned, rate] = await Promise.all([plannedMonths(), getUsdToSarRate()]);
  const rows = await budgetPlansForMonths([...new Set([...planned, ...spans.map((s) => s.month)])]);
  const bases = new Map(rows.map((r) => [r.month, commitBaseOf(r, rate)]));
  /** The nearest month with a platform split: the latest before it, else the first after. */
  const fallbackFor = (month: string): { split: CommitSplit; month: string } | null => {
    const before = planned.filter((m) => m < month);
    const after = planned.filter((m) => m > month).reverse();
    for (const m of [...before, ...after]) {
      const base = bases.get(m);
      const split = base ? splitOf(base) : null;
      if (split) return { split, month: m };
    }
    return null;
  };

  const months = [];
  for (const [i, span] of spans.entries()) {
    const base = bases.get(span.month)!;
    const own = splitOf(base) !== null;
    const fallback = own ? null : fallbackFor(span.month);
    const write = (rest: RestChoice) =>
      commitToMonth({ base, span, spendUsd: spend[i] ?? 0, revenueSar: revenue[i] ?? 0, rest, fallback: fallback?.split ?? null });
    const wholeMonth = (p: CommitPlan): BudgetTotals => ({
      spendUsd: round2(p.allocations.reduce((s, a) => s + a.plannedSpend, 0) + p.reserveSpendUsd),
      revenueSar: p.plannedRevenueSar ?? 0,
    });
    const [latest] = await listPlanRevisions(span.month, 1);
    months.push({
      span,
      write,
      preview: {
        ...span,
        now: planned.includes(span.month) ? totalsOver(budgetDaysOf(base), monthStartIso(span.month), monthEndIso(span.month)) : null,
        keep: wholeMonth(write("keep")),
        empty: wholeMonth(write("empty")),
        hasRest: hasRest(base, span),
        splitFrom: own ? null : (fallback?.month ?? null),
        toReserve: !own && !fallback,
        baseRevisionId: latest?.id ?? null,
      },
    });
  }
  return { ok: true, version, ...dates, total, months };
}

/** What "Commit to Budget" would change — READ-ONLY, for the window that asks. */
export async function previewBudgetCommit(
  input: unknown,
): Promise<{ ok: true; preview: CommitPreview } | { ok: false; error: string }> {
  try {
    await requirePermission("budget.manage");
    await requirePriceStructureAccess();
    const parsed = previewCommitSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid setup." };
    const acct = await getActiveAccountId();
    const moved = brandChanged(parsed.data.brand, acct);
    if (moved) return moved;
    const work = await commitWork(acct, parsed.data.versionId);
    if (!work.ok) return work;
    return { ok: true, preview: { from: work.from, to: work.to, total: work.total, months: work.months.map((m) => m.preview) } };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

/**
 * COMMIT TO BUDGET (2026-12-25): the saved plan of one Pricing setup becomes
 * the revenue and spend targets of the months it touches — every month in ONE
 * transaction, through the one plan writer, each with its revision. The page
 * posts only the choices; the money is worked out here from what is saved, and
 * a plan or a month that moved since the preview is refused, not overwritten.
 */
export async function commitPlanToBudget(input: unknown): Promise<BudgetActionResult> {
  try {
    const user = await requirePermission("budget.manage");
    await requirePriceStructureAccess();
    const parsed = commitPlanSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid commit." };
    const acct = await getActiveAccountId();
    const moved = brandChanged(parsed.data.brand, acct);
    if (moved) return moved;
    const work = await commitWork(acct, parsed.data.versionId);
    if (!work.ok) return work;
    const seen = parsed.data;
    const asked = new Map(seen.months.map((m) => [m.month, m]));
    const same =
      sameTotals(work.total, seen.total) &&
      asked.size === work.months.length &&
      work.months.every((m) => asked.get(m.span.month)?.baseRevisionId === m.preview.baseRevisionId);
    if (!same) return { ok: false, error: "The plan or Budget changed since this preview. Look at it again." };

    const note = `From Pricing: ${work.version.name}`.slice(0, 200);
    const writes: PlanWrite[] = work.months.map((m) => ({
      acct,
      userId: user.id,
      month: m.span.month,
      plan: m.write(asked.get(m.span.month)!.rest),
      note,
      source: "pricing",
      meta: { setup: work.version.name, setupId: work.version.id, days: `${m.span.fromDay}-${m.span.toDay}`, rest: asked.get(m.span.month)!.rest },
    }));
    const written = await db.transaction(async (tx) => {
      const out: BudgetPlanInput[] = [];
      for (const w of writes) out.push(await writePlan(tx, w));
      await markCommitted(tx, acct, work.version.id);
      await notifyRoutes(tx, acct, "pricing.committed", {
        title: `${isolate(work.version.name)} was committed to Budget`,
        body: work.months.map((m) => monthLabel(m.span.month)).join(", "),
        href: `/budget/plan?month=${work.months[0]!.span.month}`,
        actorUserId: user.id,
        entity: { type: "budget", id: monthStartIso(work.months[0]!.span.month) },
      });
      return out;
    });
    revalidateBudget();
    for (const [i, w] of writes.entries()) await auditPlan(w, written[i]!);
    await logAudit({
      action: AUDIT_ACTIONS.PS_COMMIT,
      entityType: "price_structure",
      entityId: work.version.id,
      entityLabel: work.version.name,
      actorUserId: user.id,
      accountId: acct,
      meta: { from: work.from, to: work.to, ...work.total },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

function revalidateBudget() {
  try {
    revalidatePath("/budget");
    revalidatePath("/budget/plan");
    revalidatePath("/budget/costs");
    // A committed plan says whether Budget still matches it.
    revalidatePath("/price-structure/plan");
  } catch (err) {
    console.warn("revalidatePath after budget change failed:", err);
  }
}

function errMsg(err: unknown): string {
  return actionError(err, "budget");
}
