import { and, asc, desc, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { union } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  accounts,
  budgetAllocations,
  budgetDayWeights,
  budgetPlanDays,
  budgetPlanRevisions,
  budgetTargets,
  campaigns,
  performanceRecords,
  storeOrders,
  users,
} from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";
import { sumConversions, sumConversionValue } from "@/lib/metrics";
import { brandUsdToSar, parseUsdToSar } from "@/db/queries/fx";
import {
  dayRevenueSchema,
  storedSnapshotSchema,
  unplannedDaysSchema,
  type BudgetPlanSnapshot,
} from "@/validators/budget";
import {
  allocationsFromDays,
  budgetComboKey,
  daysInMonth,
  isoPlusDays,
  keptUnplanned,
  mapWeightsToMonth,
  monthEndIso,
  monthStartIso,
  nextMonthKey,
  revenueFromRoas,
  round2,
  toBudgetObjective,
  validateWeight,
  WEIGHT_DECIMALS,
  type BudgetObjective,
  type PlanDayCell,
  type PlanMode,
} from "@/lib/budget";

import type { SpentCells } from "@/lib/budget-edit";
import { platformHorizons } from "@/db/queries/series-bounds";
import { buildPastResults, pastSpan, pastWindows, type PastResults, type PastWindow } from "@/lib/budget-past-results";

/**
 * Budget module queries — monthly plan vs actual. STANDING DECISION: actuals
 * here are RAW totals with **no exclusion filtering** — `excluded_from_
 * aggregates` is deliberately ignored in this module (budget answers "what did
 * we actually spend", not "what counts for performance analysis"), so budget
 * actuals can differ slightly from dashboard aggregates. Do not "fix" this.
 * Account-scoped (§4.1). Spend USD; revenue SAR (store facts).
 */

type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface BudgetAllocationRow {
  id: string;
  platform: string;
  objective: string;
  plannedSpend: number;
}

export interface BudgetActualCombo {
  platform: string;
  /** Budget's own bucket, not the campaign's raw objective. */
  objective: BudgetObjective;
  actualSpend: number;
}

export interface BudgetMonthData {
  monthIso: string;
  allocations: BudgetAllocationRow[];
  plannedRevenueSar: number | null;
  /** The reserve (USD) — part of the total, not yet allocated; outside the curve. */
  reserveSpendUsd: number;
  /** Day-weight overrides (only non-1 days are stored; absent = 1). */
  dayWeightOverrides: Record<number, number>;
  /** Days not planned yet are left out: this is compared with the plan. */
  actualSpendByCombo: BudgetActualCombo[];
  actualRevenueSar: number;
  actualOrders: number;
  usdToSarRate: number;
  /** How the month is planned (absent targets row = curve). */
  planMode: PlanMode;
  /** Daily mode's cells, sparse; empty in curve mode. */
  planDays: PlanDayCell[];
  /** Daily mode's revenue link; null in curve mode. */
  targetRoas: number | null;
  /** Daily mode, edited in the planner: SAR per day. Wins over the ROAS. */
  dayRevenue: number[] | null;
  /** Days left for later: no plan, no verdict. */
  unplannedDays: number[];
}

/** Fold raw (platform, campaign objective) spend rows onto Budget's buckets. */
function bucketCombos(
  rows: Array<{ platform: string; objective: string; actualSpend: string | number }>,
): BudgetActualCombo[] {
  const merged = new Map<string, BudgetActualCombo>();
  for (const r of rows) {
    const objective = toBudgetObjective(r.objective);
    const key = budgetComboKey(r.platform, objective);
    const existing = merged.get(key);
    if (existing) existing.actualSpend += Number(r.actualSpend);
    else merged.set(key, { platform: r.platform, objective, actualSpend: Number(r.actualSpend) });
  }
  return [...merged.values()];
}

/** [start, end) date bounds for a month key/ISO. */
function monthBounds(month: string): { start: string; end: string } {
  const start = monthStartIso(month);
  return { start, end: monthStartIso(nextMonthKey(month.slice(0, 7))) };
}

export async function getBudgetMonth(month: string): Promise<BudgetMonthData> {
  const acct = await getActiveAccountId();
  const { start, end } = monthBounds(month);

  const [allocations, targetRows, weightRows, spendRows, revenueRow, rateRow, dayRows] =
    await Promise.all([
      db
        .select({
          id: budgetAllocations.id,
          platform: budgetAllocations.platform,
          objective: budgetAllocations.objective,
          plannedSpend: budgetAllocations.plannedSpend,
        })
        .from(budgetAllocations)
        .where(and(eq(budgetAllocations.accountId, acct), eq(budgetAllocations.month, start)))
        .orderBy(asc(budgetAllocations.platform), asc(budgetAllocations.objective)),
      db
        .select({
          planned: budgetTargets.plannedRevenueSar,
          reserve: budgetTargets.reserveSpendUsd,
          mode: budgetTargets.planMode,
          roas: budgetTargets.targetRoas,
          dayRevenue: budgetTargets.dayRevenueSar,
          unplannedDays: budgetTargets.unplannedDays,
        })
        .from(budgetTargets)
        .where(and(eq(budgetTargets.accountId, acct), eq(budgetTargets.month, start)))
        .limit(1),
      db
        .select({ day: budgetDayWeights.day, weight: budgetDayWeights.weight })
        .from(budgetDayWeights)
        .where(and(eq(budgetDayWeights.accountId, acct), eq(budgetDayWeights.month, start))),
      // Actual spend by platform × objective. RAW — no excluded filter, on purpose.
      // Per day, so spend on a day not planned yet can be told apart below.
      db
        .select({
          date: performanceRecords.date,
          platform: performanceRecords.platform,
          objective: campaigns.objective,
          actualSpend: sql<string>`COALESCE(SUM(${performanceRecords.spend}), 0)`,
        })
        .from(performanceRecords)
        .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
        .where(
          and(
            eq(performanceRecords.accountId, acct),
            gte(performanceRecords.date, start),
            lt(performanceRecords.date, end),
          ),
        )
        .groupBy(performanceRecords.date, performanceRecords.platform, campaigns.objective),
      db
        .select({
          revenue: sql<string>`COALESCE(SUM(${storeOrders.totalAmount}), 0)`,
          orders: sql<number>`count(*)::int`,
        })
        .from(storeOrders)
        .where(
          and(
            eq(storeOrders.accountId, acct),
            gte(storeOrders.orderDate, start),
            lt(storeOrders.orderDate, end),
          ),
        ),
      db
        .select({ rate: accounts.usdToSarRate })
        .from(accounts)
        .where(eq(accounts.id, acct))
        .limit(1),
      // Always read (a curve month simply has none) — knowing the mode first
      // would cost a serial round-trip on the max:1 connection.
      db
        .select({
          day: budgetPlanDays.day,
          platform: budgetPlanDays.platform,
          objective: budgetPlanDays.objective,
          plannedSpend: budgetPlanDays.plannedSpend,
        })
        .from(budgetPlanDays)
        .where(and(eq(budgetPlanDays.accountId, acct), eq(budgetPlanDays.month, start)))
        .orderBy(asc(budgetPlanDays.day)),
    ]);

  const planMode: PlanMode = targetRows[0]?.mode === "daily" ? "daily" : "curve";
  const usdToSarRate = parseUsdToSar(rateRow[0]?.rate);
  const planDays = planMode === "daily" ? dayRows.map(toDayCell) : [];
  const targetRoas =
    planMode === "daily" && targetRows[0]?.roas != null ? Number(targetRows[0].roas) : null;
  const dayRevenue = planMode === "daily" ? readDayRevenue(targetRows[0]?.dayRevenue) : null;
  const storedRevenue =
    targetRows[0] && Number(targetRows[0].planned) > 0 ? Number(targetRows[0].planned) : null;

  const unplannedDays = readUnplannedDays(targetRows[0]?.unplannedDays);

  return {
    monthIso: start,
    allocations: allocations.map((a) => ({
      id: a.id,
      platform: a.platform,
      objective: a.objective,
      plannedSpend: Number(a.plannedSpend),
    })),
    // A zero stored revenue target reads as "no target" (rows can exist for
    // the reserve alone, since planned_revenue_sar is NOT NULL). A DAILY
    // month's target is DERIVED — cells × target ROAS × the CURRENT rate — so
    // it agrees with its series (the rate applies retroactively, like every
    // other SAR figure in Budget); the stored column is a write-time echo.
    plannedRevenueSar:
      planMode === "daily"
        ? dailyRevenueTarget(planDays, targetRoas, usdToSarRate, dayRevenue)
        : storedRevenue,
    reserveSpendUsd: targetRows[0] ? Number(targetRows[0].reserve) : 0,
    dayWeightOverrides: Object.fromEntries(
      weightRows.map((w) => [w.day, Number(w.weight)]),
    ),
    // Campaign objectives are folded onto Budget's buckets HERE, so no
    // consumer has to remember to do it — and two campaign objectives that map
    // to the same bucket merge into one row rather than double-listing.
    actualSpendByCombo: bucketCombos(
      spendRows.filter((r) => !unplannedDays.includes(Number(r.date.slice(8, 10)))),
    ),
    actualRevenueSar: Number(revenueRow[0]?.revenue ?? 0),
    actualOrders: Number(revenueRow[0]?.orders ?? 0),
    usdToSarRate,
    planMode,
    planDays,
    targetRoas,
    dayRevenue,
    unplannedDays,
  };
}

/** The stored days left for later; anything unreadable is none. */
function readUnplannedDays(stored: unknown): number[] {
  const parsed = unplannedDaysSchema.safeParse(stored ?? []);
  return parsed.success ? parsed.data : [];
}

/** The stored per-day target, or null when absent or not a list of numbers. */
function readDayRevenue(stored: unknown): number[] | null {
  const parsed = dayRevenueSchema.safeParse(stored ?? null);
  return parsed.success ? parsed.data : null;
}

function toDayCell(r: {
  day: number;
  platform: string;
  objective: string;
  plannedSpend: string;
}): PlanDayCell {
  return {
    day: r.day,
    platform: r.platform,
    objective: r.objective,
    plannedSpend: Number(r.plannedSpend),
  };
}

/** A daily month's target: its own per-day figures, else Σ cells × ROAS × rate. */
function dailyRevenueTarget(
  days: ReadonlyArray<PlanDayCell>,
  roas: number | null,
  rate: number,
  dayRevenue: readonly number[] | null = null,
): number | null {
  if (dayRevenue) return round2(dayRevenue.reduce((s, v) => s + v, 0)) || null;
  if (roas === null || roas <= 0) return null;
  const spend = days.reduce((s, d) => s + d.plannedSpend, 0);
  return spend > 0 ? revenueFromRoas(roas, spend, rate) : null;
}

export interface BudgetPlanInput {
  allocations: Array<{ platform: string; objective: string; plannedSpend: number }>;
  plannedRevenueSar: number | null;
  /** The reserve (USD), carved out of the total (0 = none). */
  reserveSpendUsd?: number;
  /** Day-weight overrides; only non-1 valid weights are persisted. */
  dayWeights?: Record<number, number>;
  /** Plan mode (default curve). */
  mode?: PlanMode;
  /** Daily mode's cells — the truth; `allocations` is derived from them. */
  days?: PlanDayCell[];
  /** Daily mode's revenue link. */
  targetRoas?: number | null;
  /** Daily mode, edited in the planner: SAR per day. Wins over the ROAS. */
  dayRevenue?: number[] | null;
  /** Days left for later; the writer keeps only those that carry no money. */
  unplannedDays?: number[];
}

/**
 * THE plan writer: replace a month's whole plan, transactionally (the caller
 * owns the transaction). Every plan write — the editor's save, the sheet
 * upload, copy, restore, the daily→curve collapse — lands here, and it
 * returns the plan AS WRITTEN so the caller snapshots exactly that.
 *
 * - curve: allocations + target/reserve + day weights, as given; the month's
 *   day cells are CLEARED (the revision that preceded this write keeps them).
 * - daily: the day cells, verbatim (zero cells dropped, days past the month's
 *   length refused upstream); the allocations are REWRITTEN as the cells' sums
 *   — derived here, never trusted from the caller — so every monthly-total
 *   consumer keeps working; the targets row always exists (it carries the
 *   mode); day weights are left UNTOUCHED — dormant while the month is daily.
 */
export async function replaceBudgetMonth(
  exec: Exec,
  acct: string,
  month: string,
  input: BudgetPlanInput,
): Promise<BudgetPlanInput> {
  const start = monthStartIso(month);
  const mode: PlanMode = input.mode ?? "curve";
  const days =
    mode === "daily" ? (input.days ?? []).filter((d) => d.plannedSpend > 0) : [];
  const plan: BudgetPlanInput = {
    ...input,
    mode,
    days,
    allocations: mode === "daily" ? allocationsFromDays(days) : input.allocations,
    targetRoas: mode === "daily" && !input.dayRevenue ? (input.targetRoas ?? null) : null,
    dayRevenue: mode === "daily" ? (input.dayRevenue ?? null) : null,
    unplannedDays: keptUnplanned(input.unplannedDays, daysInMonth(start), (day) =>
      mode === "daily"
        ? days.some((d) => d.day === day) || (input.dayRevenue?.[day - 1] ?? 0) > 0
        : Number((input.dayWeights?.[day] ?? 1).toFixed(WEIGHT_DECIMALS)) !== 0,
    ),
  };

  await exec
    .delete(budgetAllocations)
    .where(and(eq(budgetAllocations.accountId, acct), eq(budgetAllocations.month, start)));
  if (plan.allocations.length > 0) {
    await exec.insert(budgetAllocations).values(
      plan.allocations.map((a) => ({
        accountId: acct,
        month: start,
        platform: a.platform as (typeof budgetAllocations.$inferInsert)["platform"],
        objective: a.objective as (typeof budgetAllocations.$inferInsert)["objective"],
        plannedSpend: a.plannedSpend.toFixed(2),
      })),
    );
  }

  await exec
    .delete(budgetPlanDays)
    .where(and(eq(budgetPlanDays.accountId, acct), eq(budgetPlanDays.month, start)));
  if (days.length > 0) {
    await exec.insert(budgetPlanDays).values(
      days.map((d) => ({
        accountId: acct,
        month: start,
        day: d.day,
        platform: d.platform as (typeof budgetPlanDays.$inferInsert)["platform"],
        objective: d.objective as (typeof budgetPlanDays.$inferInsert)["objective"],
        plannedSpend: d.plannedSpend.toFixed(2),
      })),
    );
  }

  await exec
    .delete(budgetTargets)
    .where(and(eq(budgetTargets.accountId, acct), eq(budgetTargets.month, start)));
  const reserve = plan.reserveSpendUsd ?? 0;
  const unplanned = plan.unplannedDays ?? [];
  if (mode === "daily" || plan.plannedRevenueSar !== null || reserve > 0 || unplanned.length > 0) {
    await exec.insert(budgetTargets).values({
      accountId: acct,
      month: start,
      plannedRevenueSar: (plan.plannedRevenueSar ?? 0).toFixed(2),
      reserveSpendUsd: reserve.toFixed(2),
      planMode: mode,
      targetRoas: plan.targetRoas != null ? plan.targetRoas.toFixed(8) : null,
      dayRevenueSar: plan.dayRevenue ?? null,
      unplannedDays: unplanned.length > 0 ? unplanned : null,
    });
  }

  // Daily months leave the curve alone: it is dormant, not deleted.
  if (mode === "curve") {
    await exec
      .delete(budgetDayWeights)
      .where(and(eq(budgetDayWeights.accountId, acct), eq(budgetDayWeights.month, start)));
    // Rounded to the stored precision BEFORE the "is it 1?" test, so a weight
    // that would be stored as 1.000000 is not stored at all (absent = 1).
    const weightEntries = Object.entries(plan.dayWeights ?? {})
      .map(([d, w]) => ({ day: Number(d), weight: Number(w.toFixed(WEIGHT_DECIMALS)) }))
      .filter((e) => e.day >= 1 && e.day <= 31 && e.weight !== 1 && validateWeight(e.weight));
    if (weightEntries.length > 0) {
      await exec.insert(budgetDayWeights).values(
        weightEntries.map((e) => ({
          accountId: acct,
          month: start,
          day: e.day,
          weight: e.weight.toFixed(WEIGHT_DECIMALS),
        })),
      );
    }
  }
  return plan;
}

/**
 * What was really spent in a month, per day × platform × stage, and how far
 * each platform's uploads reach into it — for an edit that keeps past days as
 * they were SPENT. RAW, like every Budget actual.
 */
export async function spentCells(month: string): Promise<SpentCells> {
  const start = monthStartIso(month);
  const end = monthEndIso(month);
  const [series, horizons] = await Promise.all([budgetPacingSeries(start, end), platformHorizons()]);
  const coveredDay: Record<string, number> = {};
  for (const [platform, last] of Object.entries(horizons)) {
    if (!last || last < start) continue;
    coveredDay[platform] = last > end ? daysInMonth(start) : Number(last.slice(8, 10));
  }
  return {
    cells: series.spend
      .filter((r) => r.spend > 0)
      .map((r) => ({
        day: Number(r.date.slice(8, 10)),
        platform: r.platform,
        objective: r.objective,
        plannedSpend: round2(r.spend),
      })),
    coveredDay,
  };
}

/**
 * What each platform reported in the last full month and in the last 30 days,
 * for the planner's rows. ONE scan over both windows.
 */
export async function pastResults(month: string, today: string): Promise<Record<PastWindow, PastResults>> {
  const windows = pastWindows(month, today);
  const span = pastSpan(windows);
  const [series, coverage, rate] = await Promise.all([
    budgetPacingSeries(span.from, span.to),
    platformHorizons(),
    getUsdToSarRate(),
  ]);
  const build = (w: { from: string; to: string }) => buildPastResults({ ...w, series, coverage, rate, today });
  return { month: build(windows.month), "30d": build(windows["30d"]) };
}

/**
 * Copy a month's plan onto another month (both first-of-month ISO), replacing
 * whatever the destination had. Returns what was copied.
 */
export async function copyBudgetMonth(
  exec: Exec,
  acct: string,
  fromMonth: string,
  toMonth: string,
): Promise<{ allocations: number; hasTarget: boolean; plan: BudgetPlanInput }> {
  const from = monthStartIso(fromMonth);
  const src = await exec
    .select({
      platform: budgetAllocations.platform,
      objective: budgetAllocations.objective,
      plannedSpend: budgetAllocations.plannedSpend,
    })
    .from(budgetAllocations)
    .where(and(eq(budgetAllocations.accountId, acct), eq(budgetAllocations.month, from)));
  const srcTarget = await exec
    .select({
      planned: budgetTargets.plannedRevenueSar,
      reserve: budgetTargets.reserveSpendUsd,
      mode: budgetTargets.planMode,
      roas: budgetTargets.targetRoas,
      dayRevenue: budgetTargets.dayRevenueSar,
      unplannedDays: budgetTargets.unplannedDays,
    })
    .from(budgetTargets)
    .where(and(eq(budgetTargets.accountId, acct), eq(budgetTargets.month, from)))
    .limit(1);
  const srcWeights = await exec
    .select({ day: budgetDayWeights.day, weight: budgetDayWeights.weight })
    .from(budgetDayWeights)
    .where(and(eq(budgetDayWeights.accountId, acct), eq(budgetDayWeights.month, from)));

  // NOTHING to copy → touch NOTHING (W1-9, 2026-10-23). This used to call the
  // writer anyway, so copying from a month with no plan (a stale dialog, a
  // month someone just deleted) wiped the destination while the action
  // reported "has no plan to copy" — and wrote no revision to restore from.
  if (src.length === 0 && srcTarget.length === 0) {
    return {
      allocations: 0,
      hasTarget: false,
      plan: {
        allocations: [],
        plannedRevenueSar: null,
        reserveSpendUsd: 0,
        dayWeights: {},
        mode: "curve",
        days: [],
        targetRoas: null,
      },
    };
  }

  // A DAILY source copies its days and its mode: the destination becomes a
  // daily month too. Day numbers carry over; days past the destination's
  // length are dropped (like weights), and the allocations are re-derived
  // from the days that survive — by the writer, as always.
  const mode: PlanMode = srcTarget[0]?.mode === "daily" ? "daily" : "curve";
  const limit = daysInMonth(monthStartIso(toMonth));
  const srcDays =
    mode === "daily"
      ? (
          await exec
            .select({
              day: budgetPlanDays.day,
              platform: budgetPlanDays.platform,
              objective: budgetPlanDays.objective,
              plannedSpend: budgetPlanDays.plannedSpend,
            })
            .from(budgetPlanDays)
            .where(and(eq(budgetPlanDays.accountId, acct), eq(budgetPlanDays.month, from)))
        )
          .map(toDayCell)
          .filter((d) => d.day <= limit)
      : [];

  // The per-day target travels with its days, cut or zero-padded to the month.
  const srcDayRevenue = mode === "daily" ? readDayRevenue(srcTarget[0]?.dayRevenue) : null;
  const dayRevenue = srcDayRevenue
    ? Array.from({ length: limit }, (_, i) => srcDayRevenue[i] ?? 0)
    : null;

  const input: BudgetPlanInput = {
    allocations: src.map((a) => ({
      platform: a.platform,
      objective: a.objective,
      plannedSpend: Number(a.plannedSpend),
    })),
    plannedRevenueSar:
      srcTarget[0] && Number(srcTarget[0].planned) > 0 ? Number(srcTarget[0].planned) : null,
    reserveSpendUsd: srcTarget[0] ? Number(srcTarget[0].reserve) : 0,
    // Day numbers carry over; day 31 → dropped for shorter target months.
    dayWeights: mapWeightsToMonth(
      Object.fromEntries(srcWeights.map((w) => [w.day, Number(w.weight)])),
      toMonth,
    ),
    mode,
    days: srcDays,
    targetRoas:
      mode === "daily" && srcTarget[0]?.roas != null ? Number(srcTarget[0].roas) : null,
    dayRevenue,
    unplannedDays: readUnplannedDays(srcTarget[0]?.unplannedDays),
  };
  if (mode === "daily") {
    // The revenue echo follows the days that survived the copy.
    const [rateRow] = await exec
      .select({ rate: accounts.usdToSarRate })
      .from(accounts)
      .where(eq(accounts.id, acct))
      .limit(1);
    input.plannedRevenueSar = dailyRevenueTarget(
      srcDays,
      input.targetRoas ?? null,
      parseUsdToSar(rateRow?.rate),
      dayRevenue,
    );
  }
  const plan = await replaceBudgetMonth(exec, acct, toMonth, input);
  return { allocations: plan.allocations.length, hasTarget: srcTarget.length > 0, plan };
}

// ── Pacing + History (v2) ────────────────────────────────────────────────────

/** The active brand's USD→SAR rate (History needs just this, not a full month). */
export async function getUsdToSarRate(): Promise<number> {
  return brandUsdToSar(await getActiveAccountId());
}

export interface BudgetPacingDaySpend {
  date: string;
  platform: string;
  /** Budget's own bucket (see `toBudgetObjective`), not the raw campaign value. */
  objective: BudgetObjective;
  spend: number;
  /**
   * PLATFORM-REPORTED purchases and purchase value (USD, the dashboards' ROAS
   * convention) on the same rows the spend comes from — RAW, like the spend.
   * `null` = the platform never reported the field for this group, which is
   * not the same as reporting zero (the google-platforms NULL ≠ 0 rule).
   */
  purchases: number | null;
  purchaseValue: number | null;
}

/** NULL-preserving sum: an unreported side never turns a reported one into null. */
function addReported(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return a + b;
}

export interface BudgetPacingDayTotals {
  date: string;
  revenueSar: number;
  orders: number;
}

export interface BudgetPacingSeries {
  /** One row per (date, platform, bucket) that actually spent. */
  spend: BudgetPacingDaySpend[];
  /** One row per day of the range, revenue/orders zero-filled. */
  days: BudgetPacingDayTotals[];
}

/**
 * The raw material for Pacing over an arbitrary date range: per-day spend by
 * platform × budget objective, plus per-day store revenue and order counts.
 * RAW spend (no exclusion filter — the module's standing decision).
 *
 * TWO scans for the whole range, whatever the page is showing. Every scope the
 * UI offers (totals, a platform subset, the objective breakdown) and every
 * bucket size (day, week, month) is folded from these rows in JS — `lib/db.ts`
 * runs one connection, so a query per scope would be a serial round-trip each.
 * Spend rows are sparse (only real combos); the day list is dense so the UI can
 * tell a genuine zero from a day past the horizon.
 */
export async function budgetPacingSeries(
  from: string,
  to: string,
  /** Another brand's, for a caller that has already checked it may read it (Home's table, the alerts). */
  brand?: string,
): Promise<BudgetPacingSeries> {
  const acct = brand ?? (await getActiveAccountId());
  const [spendRows, revRows] = await Promise.all([
    db
      .select({
        date: performanceRecords.date,
        platform: performanceRecords.platform,
        objective: campaigns.objective,
        spend: sql<string>`COALESCE(SUM(${performanceRecords.spend}), 0)`,
        // No COALESCE: an all-NULL group must stay NULL (unreported ≠ 0).
        purchases: sql<string | null>`${sumConversions}`,
        purchaseValue: sql<string | null>`${sumConversionValue}`,
      })
      .from(performanceRecords)
      .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
      .where(
        and(
          eq(performanceRecords.accountId, acct),
          gte(performanceRecords.date, from),
          lte(performanceRecords.date, to),
        ),
      )
      .groupBy(performanceRecords.date, performanceRecords.platform, campaigns.objective),
    db
      .select({
        date: storeOrders.orderDate,
        revenue: sql<string>`COALESCE(SUM(${storeOrders.totalAmount}), 0)`,
        orders: sql<number>`count(*)::int`,
      })
      .from(storeOrders)
      .where(
        and(
          eq(storeOrders.accountId, acct),
          gte(storeOrders.orderDate, from),
          lte(storeOrders.orderDate, to),
        ),
      )
      .groupBy(storeOrders.orderDate),
  ]);

  // Two campaign objectives can fold onto the same bucket on the same day and
  // platform — sum them rather than emitting two rows.
  const byKey = new Map<string, BudgetPacingDaySpend>();
  for (const r of spendRows) {
    const objective = toBudgetObjective(r.objective);
    const key = `${r.date}|${budgetComboKey(r.platform, objective)}`;
    const purchases = r.purchases === null ? null : Number(r.purchases);
    const purchaseValue = r.purchaseValue === null ? null : Number(r.purchaseValue);
    const existing = byKey.get(key);
    if (existing) {
      existing.spend += Number(r.spend);
      existing.purchases = addReported(existing.purchases, purchases);
      existing.purchaseValue = addReported(existing.purchaseValue, purchaseValue);
    } else
      byKey.set(key, {
        date: r.date,
        platform: r.platform,
        objective,
        spend: Number(r.spend),
        purchases,
        purchaseValue,
      });
  }

  const revByDate = new Map(
    revRows.map((r) => [r.date, { revenue: Number(r.revenue), orders: Number(r.orders) }]),
  );
  const days: BudgetPacingDayTotals[] = [];
  for (let iso = from; iso <= to; iso = isoPlusDays(iso)) {
    const rev = revByDate.get(iso);
    days.push({ date: iso, revenueSar: rev?.revenue ?? 0, orders: rev?.orders ?? 0 });
  }

  return { spend: [...byKey.values()], days };
}

export interface MonthPlanRow {
  /** YYYY-MM */
  month: string;
  allocations: Array<{ platform: string; objective: BudgetObjective; plannedSpend: number }>;
  /** Stored target — for a DAILY month, the write-time echo; the series
   *  (ROAS × the current rate) is the truth, which is why rows are consumed
   *  through `buildPlanSeries` with the caller's rate. */
  plannedRevenueSar: number | null;
  reserveSpendUsd: number;
  dayWeights: Record<number, number>;
  planMode: PlanMode;
  planDays: PlanDayCell[];
  targetRoas: number | null;
  /** Daily mode, edited in the planner: SAR per day. Wins over the ROAS. */
  dayRevenue?: number[] | null;
  /** Days left for later: no plan, no verdict. */
  unplannedDays?: number[];
}

/**
 * The plans for every month a Pacing range touches — FOUR queries total, one
 * per table with an `inArray` over the months, never a round-trip per month
 * (`lib/db.ts` is `max: 1`, so those would run serially). Months with no plan
 * simply come back empty, which the caller reads as "no plan", not "zero".
 */
export async function budgetPlansForMonths(months: string[], brand?: string): Promise<MonthPlanRow[]> {
  if (months.length === 0) return [];
  const acct = brand ?? (await getActiveAccountId());
  const starts = months.map((m) => monthStartIso(m));

  const [allocRows, targetRows, weightRows, dayRows] = await Promise.all([
    db
      .select({
        month: budgetAllocations.month,
        platform: budgetAllocations.platform,
        objective: budgetAllocations.objective,
        plannedSpend: budgetAllocations.plannedSpend,
      })
      .from(budgetAllocations)
      .where(
        and(eq(budgetAllocations.accountId, acct), inArray(budgetAllocations.month, starts)),
      ),
    db
      .select({
        month: budgetTargets.month,
        planned: budgetTargets.plannedRevenueSar,
        reserve: budgetTargets.reserveSpendUsd,
        mode: budgetTargets.planMode,
        roas: budgetTargets.targetRoas,
        dayRevenue: budgetTargets.dayRevenueSar,
        unplannedDays: budgetTargets.unplannedDays,
      })
      .from(budgetTargets)
      .where(and(eq(budgetTargets.accountId, acct), inArray(budgetTargets.month, starts))),
    db
      .select({
        month: budgetDayWeights.month,
        day: budgetDayWeights.day,
        weight: budgetDayWeights.weight,
      })
      .from(budgetDayWeights)
      .where(
        and(eq(budgetDayWeights.accountId, acct), inArray(budgetDayWeights.month, starts)),
      ),
    db
      .select({
        month: budgetPlanDays.month,
        day: budgetPlanDays.day,
        platform: budgetPlanDays.platform,
        objective: budgetPlanDays.objective,
        plannedSpend: budgetPlanDays.plannedSpend,
      })
      .from(budgetPlanDays)
      .where(and(eq(budgetPlanDays.accountId, acct), inArray(budgetPlanDays.month, starts))),
  ]);

  const byMonth = new Map<string, MonthPlanRow>(
    months.map((m) => [
      m,
      {
        month: m,
        allocations: [],
        plannedRevenueSar: null,
        reserveSpendUsd: 0,
        dayWeights: {},
        planMode: "curve",
        planDays: [],
        targetRoas: null,
        dayRevenue: null,
      },
    ]),
  );
  for (const r of allocRows) {
    byMonth.get(r.month.slice(0, 7))?.allocations.push({
      platform: r.platform,
      objective: toBudgetObjective(r.objective),
      plannedSpend: Number(r.plannedSpend),
    });
  }
  for (const r of targetRows) {
    const row = byMonth.get(r.month.slice(0, 7));
    if (!row) continue;
    row.plannedRevenueSar = Number(r.planned) > 0 ? Number(r.planned) : null;
    row.reserveSpendUsd = Number(r.reserve);
    row.planMode = r.mode === "daily" ? "daily" : "curve";
    row.targetRoas = row.planMode === "daily" && r.roas != null ? Number(r.roas) : null;
    row.dayRevenue = row.planMode === "daily" ? readDayRevenue(r.dayRevenue) : null;
    row.unplannedDays = readUnplannedDays(r.unplannedDays);
  }
  for (const r of dayRows) {
    const row = byMonth.get(r.month.slice(0, 7));
    // Cells only count in a month that is actually daily.
    if (row?.planMode === "daily") row.planDays.push(toDayCell(r));
  }
  for (const r of weightRows) {
    const row = byMonth.get(r.month.slice(0, 7));
    if (row) row.dayWeights[r.day] = Number(r.weight);
  }
  return [...byMonth.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}

// ── Plan revisions + month list (2026-09) ────────────────────────────────────

/**
 * Every month the brand has ever planned — allocations OR a target row (a
 * month can carry only a reserve or a revenue target). Newest first; ONE
 * month-grain UNION (2026-11 — it was two GROUP BYs, two round trips on the
 * `max: 1` connection), keyed by month in JS as before.
 */
export async function plannedMonths(): Promise<string[]> {
  const acct = await getActiveAccountId();
  const rows = await union(
    db
      .select({ month: budgetAllocations.month })
      .from(budgetAllocations)
      .where(eq(budgetAllocations.accountId, acct)),
    db
      .select({ month: budgetTargets.month })
      .from(budgetTargets)
      .where(eq(budgetTargets.accountId, acct)),
  );
  const keys = new Set<string>();
  for (const r of rows) keys.add(r.month.slice(0, 7));
  return [...keys].sort((a, b) => (a < b ? 1 : -1));
}

export interface PlanRevisionRow {
  id: string;
  createdAt: string;
  note: string | null;
  /** Display label for the author — name, else email, else "Unknown". */
  savedBy: string;
  /** Their photo, when they have one. */
  savedByAvatar: string | null;
  /** Derived from the snapshot so the list needs no second read. */
  allocationCount: number;
  plannedTotal: number;
  plannedRevenueSar: number | null;
  reserveSpendUsd: number;
  weightOverrides: number;
  /** How the plan was planned at that point (legacy snapshots = curve). */
  mode: PlanMode;
  /** Day cells in the snapshot (0 for a curve plan). */
  dayCells: number;
  /**
   * The full snapshot, so the drawer can render the plan AND diff it against
   * the current one without a second round-trip. NULL when the stored shape no
   * longer parses — the row still lists, it just can't be restored.
   */
  snapshot: BudgetPlanSnapshot | null;
}

/**
 * A month's revisions, newest first, bounded at 50 — the drawer is a recent
 * history, not an archive. Summary numbers are derived from each snapshot in
 * JS; a snapshot that no longer parses is still listed (with zeroes) so the
 * row can be inspected rather than vanishing.
 */
export async function listPlanRevisions(
  month: string,
  limit = 50,
): Promise<PlanRevisionRow[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      id: budgetPlanRevisions.id,
      createdAt: budgetPlanRevisions.createdAt,
      note: budgetPlanRevisions.note,
      snapshot: budgetPlanRevisions.snapshot,
      name: users.name,
      email: users.email,
      avatarUrl: users.avatarUrl,
    })
    .from(budgetPlanRevisions)
    .leftJoin(users, eq(users.id, budgetPlanRevisions.savedBy))
    .where(
      and(
        eq(budgetPlanRevisions.accountId, acct),
        eq(budgetPlanRevisions.month, monthStartIso(month)),
      ),
    )
    .orderBy(desc(budgetPlanRevisions.createdAt))
    .limit(limit);

  return rows.map((r) => {
    const parsed = storedSnapshotSchema.safeParse(r.snapshot);
    const snap = parsed.success ? parsed.data : null;
    return {
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      note: r.note,
      savedBy: r.name ?? r.email ?? "Unknown",
      savedByAvatar: r.avatarUrl,
      allocationCount: snap?.allocations.length ?? 0,
      plannedTotal: snap?.allocations.reduce((s, a) => s + a.plannedSpend, 0) ?? 0,
      plannedRevenueSar: snap?.plannedRevenueSar ?? null,
      reserveSpendUsd: snap?.reserveSpendUsd ?? 0,
      weightOverrides: snap ? Object.keys(snap.dayWeights).length : 0,
      mode: snap?.mode ?? "curve",
      dayCells: snap?.days.length ?? 0,
      snapshot: snap,
    };
  });
}

/**
 * A revision as the Plan page's drawer LISTS it (D14, 2026-10): the summary
 * numbers and whether it can be shown or restored — WITHOUT the snapshot. The
 * page used to ship every revision's full snapshot (up to 50; a daily-mode one
 * is ~31 days × platforms × objectives) to view one at a time; the drawer now
 * loads the picked one (`loadPlanRevision`).
 */
export type PlanRevisionSummary = Omit<PlanRevisionRow, "snapshot"> & {
  /** The stored snapshot still parses — it can be shown and restored. */
  readable: boolean;
};

/** `listPlanRevisions` without the snapshots, for the client. */
export async function listPlanRevisionSummaries(
  month: string,
  limit = 50,
): Promise<PlanRevisionSummary[]> {
  return (await listPlanRevisions(month, limit)).map(({ snapshot, ...rest }) => ({
    ...rest,
    readable: snapshot !== null,
  }));
}

/**
 * The month's FIRST plan — the oldest revision with money in it — as a summary,
 * so its history can mark it however many saves came after.
 */
export async function firstPlanRevision(month: string): Promise<PlanRevisionSummary | null> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      id: budgetPlanRevisions.id,
      createdAt: budgetPlanRevisions.createdAt,
      note: budgetPlanRevisions.note,
      snapshot: budgetPlanRevisions.snapshot,
      name: users.name,
      email: users.email,
      avatarUrl: users.avatarUrl,
    })
    .from(budgetPlanRevisions)
    .leftJoin(users, eq(users.id, budgetPlanRevisions.savedBy))
    .where(
      and(eq(budgetPlanRevisions.accountId, acct), eq(budgetPlanRevisions.month, monthStartIso(month))),
    )
    .orderBy(asc(budgetPlanRevisions.createdAt))
    .limit(3);
  return rows.map(revisionSummary).find((r) => r.allocationCount > 0) ?? null;
}

/** A revision in the cross-month log: its summary plus the month it belongs to. */
export type PlanRevisionLogRow = PlanRevisionSummary & { month: string };

function revisionSummary(r: {
  id: string;
  createdAt: Date;
  note: string | null;
  snapshot: unknown;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
}): PlanRevisionSummary {
  const parsed = storedSnapshotSchema.safeParse(r.snapshot);
  const snap = parsed.success ? parsed.data : null;
  return {
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    note: r.note,
    savedBy: r.name ?? r.email ?? "Unknown",
    savedByAvatar: r.avatarUrl,
    allocationCount: snap?.allocations.length ?? 0,
    plannedTotal: snap?.allocations.reduce((s, a) => s + a.plannedSpend, 0) ?? 0,
    plannedRevenueSar: snap?.plannedRevenueSar ?? null,
    reserveSpendUsd: snap?.reserveSpendUsd ?? 0,
    weightOverrides: snap ? Object.keys(snap.dayWeights).length : 0,
    mode: snap?.mode ?? "curve",
    dayCells: snap?.days.length ?? 0,
    readable: snap !== null,
  };
}

/**
 * WHO CHANGED WHAT, across months (2026-11-14; the MCP review reads it): the newest
 * plan revisions over a set of months, as summaries — never a snapshot (the
 * D14 rule; a daily-mode one is large). Bounded: this is a recent log, the
 * Plan page's drawer is where one month's history is opened and restored.
 */
export async function listPlanRevisionLog(
  months: string[],
  limit = 40,
): Promise<PlanRevisionLogRow[]> {
  if (months.length === 0) return [];
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      id: budgetPlanRevisions.id,
      month: budgetPlanRevisions.month,
      createdAt: budgetPlanRevisions.createdAt,
      note: budgetPlanRevisions.note,
      snapshot: budgetPlanRevisions.snapshot,
      name: users.name,
      email: users.email,
      avatarUrl: users.avatarUrl,
    })
    .from(budgetPlanRevisions)
    .leftJoin(users, eq(users.id, budgetPlanRevisions.savedBy))
    .where(
      and(
        eq(budgetPlanRevisions.accountId, acct),
        inArray(budgetPlanRevisions.month, months.map(monthStartIso)),
      ),
    )
    .orderBy(desc(budgetPlanRevisions.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...revisionSummary(r), month: r.month.slice(0, 7) }));
}

export interface MonthRevisionStats {
  /** YYYY-MM */
  month: string;
  /** How many times the month's plan was saved. */
  count: number;
  /**
   * The FIRST plan on record for the month — the earliest revision that
   * carries allocations — or null when none does (a month planned before
   * revisions existed, or never planned).
   */
  first: { plannedTotal: number; plannedRevenueSar: number | null; createdAt: string } | null;
}

/**
 * Per month: how often its plan changed, and what it FIRST said — the
 * baseline Review's plan accuracy needs (a month revised on its last day
 * scores perfectly against its final plan). TWO queries whatever the number
 * of months: the counts, and each month's earliest revisions (the first few,
 * so a leading "before deletion" or empty snapshot doesn't hide the plan).
 */
export async function planRevisionStats(months: string[]): Promise<MonthRevisionStats[]> {
  if (months.length === 0) return [];
  const acct = await getActiveAccountId();
  const scope = and(
    eq(budgetPlanRevisions.accountId, acct),
    inArray(budgetPlanRevisions.month, months.map(monthStartIso)),
  );
  const counts = await db
    .select({ month: budgetPlanRevisions.month, count: sql<number>`count(*)::int` })
    .from(budgetPlanRevisions)
    .where(scope)
    .groupBy(budgetPlanRevisions.month);
  // The earliest three per month, ranked in SQL so the read stays small.
  const ranked = db
    .select({
      month: budgetPlanRevisions.month,
      createdAt: budgetPlanRevisions.createdAt,
      snapshot: budgetPlanRevisions.snapshot,
      rank: sql<number>`row_number() over (partition by ${budgetPlanRevisions.month} order by ${budgetPlanRevisions.createdAt} asc)`.as(
        "rank",
      ),
    })
    .from(budgetPlanRevisions)
    .where(scope)
    .as("ranked");
  const earliest = await db
    .select()
    .from(ranked)
    .where(lte(ranked.rank, 3))
    .orderBy(asc(ranked.month), asc(ranked.rank));

  const first = new Map<string, MonthRevisionStats["first"]>();
  for (const r of earliest) {
    const month = r.month.slice(0, 7);
    if (first.has(month)) continue;
    const parsed = storedSnapshotSchema.safeParse(r.snapshot);
    if (!parsed.success || parsed.data.allocations.length === 0) continue;
    first.set(month, {
      plannedTotal: parsed.data.allocations.reduce((s, a) => s + a.plannedSpend, 0),
      plannedRevenueSar: parsed.data.plannedRevenueSar ?? null,
      createdAt: r.createdAt.toISOString(),
    });
  }
  const countByMonth = new Map(counts.map((c) => [c.month.slice(0, 7), Number(c.count)]));
  return months.map((month) => ({
    month,
    count: countByMonth.get(month) ?? 0,
    first: first.get(month) ?? null,
  }));
}

export interface PlanRevisionDetail {
  id: string;
  /** YYYY-MM — the month the revision belongs to, NOT the caller's guess. */
  month: string;
  createdAt: string;
  note: string | null;
  snapshot: BudgetPlanSnapshot;
}

/**
 * One revision, ACCOUNT-SCOPED — a revision id from another brand simply is not
 * found. Returns null when the snapshot no longer matches the stored shape;
 * the restore action turns that into a loud error rather than applying half.
 */
export async function getPlanRevision(id: string): Promise<PlanRevisionDetail | null> {
  const acct = await getActiveAccountId();
  const [row] = await db
    .select({
      id: budgetPlanRevisions.id,
      month: budgetPlanRevisions.month,
      createdAt: budgetPlanRevisions.createdAt,
      note: budgetPlanRevisions.note,
      snapshot: budgetPlanRevisions.snapshot,
    })
    .from(budgetPlanRevisions)
    .where(and(eq(budgetPlanRevisions.accountId, acct), eq(budgetPlanRevisions.id, id)))
    .limit(1);
  if (!row) return null;
  const parsed = storedSnapshotSchema.safeParse(row.snapshot);
  if (!parsed.success) return null;
  return {
    id: row.id,
    month: row.month.slice(0, 7),
    createdAt: row.createdAt.toISOString(),
    note: row.note,
    snapshot: parsed.data,
  };
}

/**
 * Append a revision. ALWAYS called inside the same transaction as the write it
 * records, so a plan can never change without leaving a trace.
 */
export async function insertPlanRevision(
  exec: Exec,
  acct: string,
  month: string,
  snapshot: BudgetPlanSnapshot,
  note: string | null,
  savedBy: string | null,
): Promise<void> {
  await exec.insert(budgetPlanRevisions).values({
    accountId: acct,
    month: monthStartIso(month),
    snapshot,
    note: note && note.length > 0 ? note : null,
    savedBy,
    // clock_timestamp(), not the column's now(): now() is the TRANSACTION's
    // start, so two revisions written in one transaction (Delete's "Before
    // deletion" + "Plan deleted") tied and the drawer's newest-first order
    // was arbitrary. Real insert time keeps them in the order written.
    createdAt: sql`clock_timestamp()`,
  });
}
