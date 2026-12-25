import {
  allocationsFromDays,
  buildPlanSeries,
  daysInMonth,
  monthKey,
  monthStartIso,
  nextMonthKey,
  round2,
  splitByWeights,
  type PlanDayCell,
  type PlanMode,
  type PlanSeriesSource,
} from "@/lib/budget";
import { composeEdit } from "@/lib/budget-edit";
import type { PlanResult } from "@/price-structure/engine/plan";

/**
 * PRICING'S PLAN → BUDGET (2026-12-25). Pressing "Commit to Budget" writes a
 * revenue target and a spend target over the plan's dates, month by month:
 *
 *  · each month takes the plan's money for its own days (31 December days and
 *    12 January days are two commits of one plan);
 *  · the split between platforms, the reserve's share and the shape of the days
 *    stay the month's own — only the totals change. A month with no plan takes
 *    the split it is given; with none anywhere, the money waits in the reserve;
 *  · the month's OTHER days are kept as they are, or left not planned.
 *
 * Pure: the preview and the write both run it, so what was shown is what is saved.
 */

/** What happens to the days of the month the plan doesn't cover. */
export const REST_CHOICES = ["keep", "empty"] as const;
export type RestChoice = (typeof REST_CHOICES)[number];

export interface CommitSpan {
  /** YYYY-MM */
  month: string;
  fromDay: number;
  toDay: number;
  totalDays: number;
}

/** The months a plan's dates touch, and its days in each. */
export function commitSpans(from: string, to: string): CommitSpan[] {
  const out: CommitSpan[] = [];
  for (let month = monthKey(from); month <= monthKey(to); month = nextMonthKey(month)) {
    const totalDays = daysInMonth(monthStartIso(month));
    out.push({
      month,
      fromDay: month === monthKey(from) ? Number(from.slice(8, 10)) : 1,
      toDay: month === monthKey(to) ? Number(to.slice(8, 10)) : totalDays,
      totalDays,
    });
  }
  return out;
}

/** The plan's money over its months, by days, cents-exact. */
export function splitOverSpans(amount: number, spans: readonly CommitSpan[]): number[] {
  return splitByWeights(round2(amount), spans.map((s) => s.toDay - s.fromDay + 1));
}

/** A stored month, as `getBudgetMonth` gives it. */
export interface CommitBase {
  source: PlanSeriesSource;
  reserveSpendUsd: number;
}

/** A month's plan row (`budgetPlansForMonths`) as a commit reads it. */
export function commitBaseOf(
  row: Omit<PlanSeriesSource, "usdToSarRate"> & { reserveSpendUsd: number },
  usdToSarRate: number,
): CommitBase {
  return { source: { ...row, usdToSarRate }, reserveSpendUsd: row.reserveSpendUsd };
}

/** How money divides when the month has no plan of its own. */
export interface CommitSplit {
  lines: ReadonlyArray<{ platform: string; objective: string; plannedSpend: number }>;
  /** 0–1 of the total. */
  reserveShare: number;
}

const sumLines = (lines: ReadonlyArray<{ plannedSpend: number }>) => lines.reduce((s, l) => s + l.plannedSpend, 0);

/** The month's split, or null when it plans no platform. */
export function splitOf(base: CommitBase): CommitSplit | null {
  const spend = sumLines(base.source.allocations);
  if (spend <= 0) return null;
  return { lines: base.source.allocations, reserveShare: base.reserveSpendUsd / (spend + base.reserveSpendUsd) };
}

export interface BudgetDay {
  /** YYYY-MM-DD */
  date: string;
  /** USD, the reserve's part included: the reserve is inside the total. */
  spendUsd: number;
  /** SAR, incl. VAT. */
  revenueSar: number;
}

/** A month's targets day by day. A reserve with no platform beside it spreads over the days that are planned. */
export function budgetDaysOf(base: CommitBase): BudgetDay[] {
  const series = buildPlanSeries(base.source);
  const spend = series.spendDays();
  const total = spend.reduce((s, v) => s + v, 0);
  const left = new Set(base.source.unplannedDays ?? []);
  const planned = series.totalDays - left.size;
  const revenue = series.revenueDays();
  return spend.map((v, i) => ({
    date: `${series.month}-${String(i + 1).padStart(2, "0")}`,
    spendUsd: v + (total > 0 ? (base.reserveSpendUsd * v) / total : left.has(i + 1) || planned <= 0 ? 0 : base.reserveSpendUsd / planned),
    revenueSar: revenue?.[i] ?? 0,
  }));
}

export interface BudgetTotals {
  spendUsd: number;
  revenueSar: number;
}

export function totalsOver(days: readonly BudgetDay[], from: string, to: string): BudgetTotals {
  const out = { spendUsd: 0, revenueSar: 0 };
  for (const d of days) {
    if (d.date < from || d.date > to) continue;
    out.spendUsd += d.spendUsd;
    out.revenueSar += d.revenueSar;
  }
  return { spendUsd: round2(out.spendUsd), revenueSar: round2(out.revenueSar) };
}

/** What a Pricing plan asks of Budget over its dates: revenue incl. VAT, and its ad money. */
export function planTotals(result: PlanResult, usdToSar: number): BudgetTotals {
  return {
    spendUsd: round2((result.total.adSpend * result.days) / usdToSar),
    revenueSar: round2(result.total.gross * result.days),
  };
}

/** Two targets that differ only by a split's cents are the same target. */
export function sameTotals(a: BudgetTotals, b: BudgetTotals): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) <= Math.max(1, Math.max(Math.abs(x), Math.abs(y)) * 0.0005);
  return near(a.spendUsd, b.spendUsd) && near(a.revenueSar, b.revenueSar);
}

/** Do the days outside the span hold money or a target? */
export function hasRest(base: CommitBase, span: CommitSpan): boolean {
  return budgetDaysOf(base).some((d, i) => (i + 1 < span.fromDay || i + 1 > span.toDay) && (d.spendUsd > 0 || d.revenueSar > 0));
}

export interface CommitPlan {
  allocations: Array<{ platform: string; objective: string; plannedSpend: number }>;
  plannedRevenueSar: number | null;
  reserveSpendUsd: number;
  dayWeights: Record<number, number>;
  mode: PlanMode;
  days: PlanDayCell[];
  targetRoas: null;
  dayRevenue: number[] | null;
  unplannedDays: number[];
}

/** One month with the plan's money on its days. */
export function commitToMonth(input: {
  base: CommitBase;
  span: CommitSpan;
  spendUsd: number;
  revenueSar: number;
  rest: RestChoice;
  /** Used only when the month plans no platform. */
  fallback: CommitSplit | null;
}): CommitPlan {
  const { base, span } = input;
  const { source } = base;
  const inside = (day: number) => day >= span.fromDay && day <= span.toDay;
  const allDays = Array.from({ length: span.totalDays }, (_, i) => i + 1);
  const outside = allDays.filter((d) => !inside(d));
  const wasUnplanned = new Set(source.unplannedDays ?? []);

  const split = splitOf(base) ?? input.fallback;
  const reserve = split ? round2(input.spendUsd * split.reserveShare) : round2(input.spendUsd);
  const amounts = split ? splitByWeights(round2(input.spendUsd - reserve), split.lines.map((l) => l.plannedSpend)) : [];
  const lines = (split?.lines ?? []).flatMap((l, i) =>
    (amounts[i] ?? 0) > 0 ? [{ platform: l.platform, objective: l.objective, plannedSpend: amounts[i]! }] : [],
  );
  const revenue = input.revenueSar > 0 ? round2(input.revenueSar) : null;
  const keeps = input.rest === "keep" && hasRest(base, span);

  // One curve holds it: the plan's days follow the month's own shape, the others carry nothing.
  if (!keeps && source.planMode === "curve") {
    const weight = (day: number) => (!inside(day) ? 0 : wasUnplanned.has(day) ? 1 : (source.dayWeights[day] ?? 1));
    const anyOn = allDays.some((d) => weight(d) > 0);
    return {
      allocations: lines,
      plannedRevenueSar: revenue,
      reserveSpendUsd: reserve,
      dayWeights: Object.fromEntries(allDays.map((d) => [d, inside(d) && !anyOn ? 1 : weight(d)] as const).filter(([, w]) => w !== 1)),
      mode: "curve",
      days: [],
      targetRoas: null,
      dayRevenue: null,
      unplannedDays: outside,
    };
  }

  // Two levels in one month, or a month planned day by day: day cells.
  const composed = composeEdit({
    base: keeps
      ? source
      : {
          ...source,
          planDays: source.planDays.filter((c) => inside(c.day)),
          dayRevenue: (buildPlanSeries(source).revenueDays() ?? []).map((v, i) => (inside(i + 1) ? v : 0)),
        },
    openFrom: span.fromDay,
    openTo: span.toDay,
    keep: "planned",
    open: lines,
    openRevenueSar: revenue,
    weights: null,
    fill: wasUnplanned,
  });
  const before = sumLines(source.allocations);
  const kept = round2(sumLines(composed.days.filter((c) => !inside(c.day))));
  const keptReserve = !keeps ? 0 : before > 0 ? (base.reserveSpendUsd * kept) / before : base.reserveSpendUsd;
  return {
    allocations: allocationsFromDays(composed.days),
    plannedRevenueSar: composed.plannedRevenueSar,
    reserveSpendUsd: round2(reserve + keptReserve),
    dayWeights: {},
    mode: "daily",
    days: composed.days,
    targetRoas: null,
    dayRevenue: composed.dayRevenue,
    unplannedDays: keeps ? [...wasUnplanned].filter((d) => !inside(d)) : outside,
  };
}
