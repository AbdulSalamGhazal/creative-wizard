import { ALL_PLATFORMS } from "@/lib/palette";

type PlatformKey = (typeof ALL_PLATFORMS)[number];
import {
  TOTAL_SERIES_KEY,
  buildPlanSeries,
  buildPlanSpendPerDay,
  buildRangeBoard,
  buildResultsPerDay,
  buildSpendPerDay,
  coveredThrough,
  expectedPlanPerDay,
  isoDaysBetween,
  lastDataIn,
  latestCoverage,
  pacingDeviation,
  reserveUsed,
  roasThroughOf,
  roasThroughRate,
  round2,
  stitchPlanByDay,
  type PerDayMaps,
  type PlanSeries,
  type PlatformCoverage,
  type RangeBoard,
  type ResultsPerDay,
  type TrackerBar,
} from "@/lib/budget";
import {
  buildCostSeries,
  netPlanOf,
  type CostSeries,
  type ExtraCost,
  type NetPlan,
  exact,
} from "@/lib/budget-costs";
import type { BudgetPacingSeries, MonthPlanRow } from "@/db/queries/budget";

/**
 * THE RANGE MODEL (2026-11-14, the Budget restructure) — everything a Budget
 * page derives from one range of actuals and the plans it touches, built ONCE
 * and read by every surface: Today (a month), Daily (a month, per day),
 * Analysis (any range) and the MCP. It replaces the month-only
 * `buildTrackerRows` and the math that used to live in the Pacing component's
 * render, so a number on one page can never be a second derivation of the
 * same number on another.
 *
 * The rules are the module's, unchanged: actuals are RAW; each platform is
 * judged through its OWN covered day and a total is the SUM of its rows'
 * expectations; revenue has no platform attribution, so ROAS cuts both sides
 * at the earliest of the store's and every reporting platform's day.
 *
 * EXTRA COSTS (2026-12-24) join the spend TOTAL and ROAS — they are money
 * spent — and nothing below it: the board, the per-day maps and the reserve
 * are AD money, against the plan less whatever the costs take from it.
 */

export type RangeState = "future" | "live" | "final";

export interface RangeSide {
  state: RangeState;
  /** The last covered day inside the range (null = none yet). */
  through: string | null;
  /** The day the data REALLY reaches (≤ `through`; earlier in a month that is over). */
  lastData: string | null;
  bar: TrackerBar;
  projected: number | null;
  /**
   * Months in the range with actuals but NO plan on this side, and what was
   * spent (or earned) in them through coverage. A range like Apr–Sep with one
   * planned month has a plan to show but no pace to judge, so the card says
   * this instead of a verdict.
   */
  unplanned: { months: number; amount: number };
  /**
   * What fell on days NOT PLANNED yet (2026-12-25), and how many such days the
   * range holds. Never inside `bar`: those days have nothing to be judged by.
   */
  outside: { days: number; amount: number };
}

export interface RangeCardData {
  spend: RangeSide;
  revenue: RangeSide;
  roas: {
    state: RangeState;
    through: string | null;
    lastData: string | null;
    actual: number | null;
    /** What `actual` divides, over the same days: so several brands add up before they divide. */
    parts: { revenueSar: number; spendUsd: number };
    /** The on-plan ROAS to date (over the whole range before it starts). */
    target: number | null;
    /**
     * The whole range's on-plan ROAS — what the Plan page prints. It parts
     * from `target` once money or revenue is uneven across the days (kept
     * days, an extra cost), and a PROJECTION is judged against this one.
     */
    rangeTarget: number | null;
    projected: number | null;
  };
}

export type RangeReserve =
  | { kind: "none" }
  | {
      kind: "month";
      /** Σ platforms max(0, actual − plan): what the overshoot draws. */
      used: number;
      reserve: number;
      /** Taken out of the reserve by extra costs. */
      taken: number;
      /** reserve − taken − used (negative = more drawn than was held). */
      left: number;
    };

export interface RangeModelInput {
  from: string;
  to: string;
  series: BudgetPacingSeries;
  plans: MonthPlanRow[];
  /** Extra costs with a day in the range. */
  costs?: readonly ExtraCost[];
  rate: number;
  /** Empty = every platform. */
  platforms: readonly string[];
  coverage: PlatformCoverage;
  storeHorizon: string | null;
  today: string;
}

export interface RangeModel {
  from: string;
  to: string;
  /** In scope, with a plan or any spend in the range — `ALL_PLATFORMS` order. */
  platformKeys: PlatformKey[];
  monthSeries: PlanSeries[];
  spendPerDay: PerDayMaps;
  resultsPerDay: ResultsPerDay;
  revenuePerDay: Map<string, number>;
  /** The store's own last day, as given; null = no orders ever. */
  storeHorizon: string | null;
  planSpendPerDay: PerDayMaps;
  planRevenuePerDay: Map<string, number>;
  /** Each platform's plan through ITS OWN covered day; totals re-summed. */
  expectedPerDay: PerDayMaps;
  throughByPlatform: Map<string, string | null>;
  /** The spend side's "data through": the latest any in-scope platform covers. */
  spendThrough: string | null;
  revenueThrough: string | null;
  roasThrough: string | null;
  /** What a footnote prints: the in-scope platforms' raw last upload. */
  horizon: string | null;
  /** The raw last uploaded day per platform, as given. */
  coverage: PlatformCoverage;
  board: RangeBoard;
  card: RangeCardData;
  reserve: RangeReserve;
  /** The month the range sits inside, when it sits inside ONE. */
  singleMonth: string | null;
  /** …and that month's AD plan (net of what costs take from it), if any. */
  monthPlan: NetPlan<MonthPlanRow> | undefined;
  /** The extra costs in scope: per day, per platform and in total. */
  costs: CostSeries;
  /** Dates of the range not planned yet. The per-day maps keep their actuals; every verdict leaves them out. */
  unplanned: ReadonlySet<string>;
}

/** The maps without some dates; the same maps back when there are none. */
function withoutDates(maps: PerDayMaps, dates: ReadonlySet<string>): PerDayMaps {
  if (dates.size === 0) return maps;
  return new Map([...maps].map(([key, days]) => [key, new Map([...days].filter(([d]) => !dates.has(d)))]));
}

function sumThrough(
  map: Map<string, number> | undefined,
  from: string,
  through: string | null,
): number {
  if (!map || !through) return 0;
  let total = 0;
  for (const iso of isoDaysBetween(from, through)) total += map.get(iso) ?? 0;
  return total;
}

export function buildRangeModel(input: RangeModelInput): RangeModel {
  const { from, to, series, rate, platforms, coverage, storeHorizon, today } = input;
  const extra = input.costs ?? [];
  // Ad money is judged against the ad plan: the costs' part comes off HERE,
  // once, so nothing below can compare the two.
  const plans = input.plans.map((p) => netPlanOf(p, extra, rate));
  const costs = buildCostSeries({ costs: extra, from, to, today, rate, platforms });
  const inScope = (platform: string) => platforms.length === 0 || platforms.includes(platform);

  const seen = new Set<string>();
  for (const r of series.spend) seen.add(r.platform);
  for (const p of plans) for (const a of p.allocations) seen.add(a.platform);
  const platformKeys = ALL_PLATFORMS.filter((p) => inScope(p) && seen.has(p));

  const spendPerDay = buildSpendPerDay(series.spend, inScope);
  const resultsPerDay = buildResultsPerDay(series.spend, inScope);
  const revenuePerDay = new Map<string, number>();
  for (const d of series.days) revenuePerDay.set(d.date, d.revenueSar);

  // Days not planned yet: every sum below reads the maps without them.
  const unplanned = new Set(
    plans
      .flatMap((p) => (p.unplannedDays ?? []).map((day) => `${p.month}-${String(day).padStart(2, "0")}`))
      .filter((d) => d >= from && d <= to),
  );
  // A range with no planned day at all judges nothing: its actuals are simply what happened.
  const left: ReadonlySet<string> = unplanned.size >= isoDaysBetween(from, to).length ? new Set() : unplanned;
  const judgedSpend = withoutDates(spendPerDay, left);
  const judgedResults: ResultsPerDay = {
    purchases: withoutDates(resultsPerDay.purchases, left),
    value: withoutDates(resultsPerDay.value, left),
  };
  const judgedRevenue = new Map([...revenuePerDay].filter(([d]) => !left.has(d)));
  const outsideOf = (map: Map<string, number> | undefined, through: string | null) => ({
    days: left.size,
    amount: round2([...left].reduce((s, d) => s + (through !== null && d <= through ? (map?.get(d) ?? 0) : 0), 0)),
  });

  const monthSeries = plans.map((p) =>
    buildPlanSeries({
      month: p.month,
      planMode: p.planMode,
      allocations: p.allocations,
      plannedRevenueSar: p.plannedRevenueSar,
      dayWeights: p.dayWeights,
      planDays: p.planDays,
      targetRoas: p.targetRoas,
      dayRevenue: p.dayRevenue,
      usdToSarRate: rate,
    }),
  );
  const planSpendPerDay = buildPlanSpendPerDay(monthSeries, platformKeys, inScope);
  const planRevenuePerDay = stitchPlanByDay(monthSeries, (m) => m.revenueDays());
  // An on-top cost raises the target on its own days.
  for (const [date, sar] of costs.revenue) {
    planRevenuePerDay.set(date, (planRevenuePerDay.get(date) ?? 0) + sar);
  }

  const throughByPlatform = new Map<string, string | null>(
    platformKeys.map((p) => [p, coveredThrough(coverage[p], from, to, today)]),
  );
  const spendThrough = latestCoverage(Object.fromEntries(throughByPlatform));
  const revenueThrough = coveredThrough(storeHorizon, from, to, today);
  const roasThrough = roasThroughOf(
    revenueThrough,
    platformKeys.map((p) => throughByPlatform.get(p) ?? null),
  );
  const horizon = latestCoverage(
    Object.fromEntries(ALL_PLATFORMS.filter(inScope).map((p) => [p, coverage[p]])),
  );
  const expectedPerDay = expectedPlanPerDay(
    planSpendPerDay,
    platformKeys,
    (p) => throughByPlatform.get(p) ?? null,
  );

  const board = buildRangeBoard({
    from,
    to,
    spendPerDay: judgedSpend,
    planSpendPerDay,
    resultsPerDay: judgedResults,
    platforms: platformKeys,
    coverage,
    today,
    unplanned: left,
  });

  // ── The cards ──────────────────────────────────────────────────────────────
  const roasOf = (revenueSar: number, spendUsd: number) =>
    roasThroughRate(revenueSar, spendUsd, rate);
  const stateOf = (through: string | null): RangeState =>
    through === null ? "future" : through >= to ? "final" : "live";
  const bar = (
    key: string,
    label: string,
    plan: number,
    actual: number,
    expected: number,
  ): TrackerBar => ({
    key,
    label,
    plan,
    actual,
    planToDate: expected,
    delta: round2(actual - expected),
    deviation: pacingDeviation(actual, expected),
  });
  // actual ÷ (expected ÷ plan): the coverage-fraction projection, only while
  // the range is still running.
  const project = (plan: number, actual: number, expected: number, state: RangeState) =>
    state === "live" && plan > 0 && expected > 0 ? round2((actual * plan) / expected) : null;
  const unplannedIn = (
    actualMap: Map<string, number> | undefined,
    through: string | null,
    planned: (month: string) => boolean,
  ) => {
    const byMonth = new Map<string, number>();
    if (actualMap && through) {
      for (const iso of isoDaysBetween(from, through)) {
        const v = actualMap.get(iso) ?? 0;
        if (v > 0) byMonth.set(iso.slice(0, 7), (byMonth.get(iso.slice(0, 7)) ?? 0) + v);
      }
    }
    let months = 0;
    let amount = 0;
    for (const [month, v] of byMonth) {
      if (planned(month)) continue;
      months += 1;
      amount += v;
    }
    return { months, amount: round2(amount) };
  };
  const spendPlanned = (month: string) =>
    plans.some((p) => p.month === month && p.allocations.length > 0);
  const revenuePlanned = (month: string) =>
    plans.some((p) => p.month === month && (p.plannedRevenueSar !== null || p.targetRoas !== null || !!p.dayRevenue));

  // The board's rows, summed. FINAL only once every planned platform is
  // covered to the range's end (a past month always is).
  const rows = board.platforms;
  const judged = rows.some((p) => p.plan > 0) ? rows.filter((p) => p.plan > 0) : rows;
  const adPlan = round2(rows.reduce((a, p) => a + p.plan, 0));
  const adActual = round2(rows.reduce((a, p) => a + p.actual, 0));
  const adExpected = round2(rows.reduce((a, p) => a + p.planToDate, 0));
  const spendPlan = exact(adPlan + costs.total.plan);
  const spendActual = exact(adActual + costs.total.actual);
  const spendExpected = exact(adExpected + costs.total.planToDate);
  const spendState: RangeState =
    spendThrough === null
      ? "future"
      : judged.length > 0 && judged.every((p) => p.through !== null && p.through >= to)
        ? "final"
        : "live";
  const spendUnplanned = unplannedIn(
    judgedSpend.get(TOTAL_SERIES_KEY),
    spendThrough,
    spendPlanned,
  );
  const spend: RangeSide = {
    state: spendState,
    through: spendThrough,
    lastData: lastDataIn(horizon, spendThrough),
    bar: bar("spend", "Spend", spendPlan, spendActual, spendExpected),
    // Ads land where their pace takes them; a cost lands on what is planned.
    projected: (() => {
      if (spendUnplanned.months > 0) return null;
      const ads = project(adPlan, adActual, adExpected, spendState);
      if (ads === null) return null;
      return round2(ads + costs.total.actual + costs.total.plan - costs.total.planToDate);
    })(),
    unplanned: spendUnplanned,
    outside: outsideOf(spendPerDay.get(TOTAL_SERIES_KEY), spendThrough),
  };

  const revenuePlan = sumThrough(planRevenuePerDay, from, to);
  const revenueActual = sumThrough(judgedRevenue, from, revenueThrough);
  const revenueExpected = sumThrough(planRevenuePerDay, from, revenueThrough);
  const revenueState = stateOf(revenueThrough);
  const revenueUnplanned = unplannedIn(judgedRevenue, revenueThrough, revenuePlanned);
  const revenue: RangeSide = {
    state: revenueState,
    through: revenueThrough,
    lastData: lastDataIn(storeHorizon, revenueThrough),
    bar: bar("revenue", "Revenue", revenuePlan, revenueActual, revenueExpected),
    projected:
      revenueUnplanned.months > 0
        ? null
        : project(revenuePlan, revenueActual, revenueExpected, revenueState),
    unplanned: revenueUnplanned,
    outside: outsideOf(revenuePerDay, revenueThrough),
  };

  const roasState = stateOf(roasThrough);
  const roasParts = {
    revenueSar: sumThrough(judgedRevenue, from, roasThrough),
    spendUsd:
      sumThrough(judgedSpend.get(TOTAL_SERIES_KEY), from, roasThrough) +
      sumThrough(costs.actual, from, roasThrough),
  };
  const roasActual = roasOf(roasParts.revenueSar, roasParts.spendUsd);
  const roasTarget = roasOf(
    sumThrough(planRevenuePerDay, from, roasThrough),
    sumThrough(planSpendPerDay.get(TOTAL_SERIES_KEY), from, roasThrough) +
      sumThrough(costs.plan, from, roasThrough),
  );
  const roasRangeTarget = roasOf(revenuePlan, spendPlan);
  const roasProjected =
    roasState === "live" && spend.projected !== null && revenue.projected !== null
      ? roasOf(revenue.projected, spend.projected)
      : null;

  const card: RangeCardData = {
    spend,
    revenue,
    roas: {
      state: roasState,
      through: roasThrough,
      lastData: lastDataIn(
        roasThroughOf(storeHorizon, platformKeys.map((p) => coverage[p] ?? null)),
        roasThrough,
      ),
      actual: roasActual,
      parts: roasParts,
      target: roasTarget ?? roasRangeTarget,
      rangeTarget: roasRangeTarget ?? roasTarget,
      projected: roasProjected,
    },
  };

  // The reserve is a MONTH's figure (the platform-level rule, `reserveUsed`):
  // read when the range sits inside one planned month. A reserve-only month
  // IS a plan (W1-13).
  const singleMonth = from.slice(0, 7) === to.slice(0, 7) ? from.slice(0, 7) : null;
  const monthPlan = singleMonth ? plans.find((p) => p.month === singleMonth) : undefined;
  const reserveOf = (plan: NetPlan<MonthPlanRow>): RangeReserve => {
    const used = reserveUsed(
      plan.allocations,
      board.platforms.map((p) => ({ platform: p.key, actualSpend: p.actual })),
    );
    return {
      kind: "month",
      used,
      reserve: plan.reserveSpendUsd,
      taken: plan.reserveTaken,
      left: round2(plan.reserveSpendUsd - plan.reserveTaken - used),
    };
  };
  const reserve: RangeReserve =
    monthPlan && (monthPlan.allocations.length > 0 || monthPlan.reserveSpendUsd > 0)
      ? reserveOf(monthPlan)
      : { kind: "none" };

  return {
    from,
    to,
    platformKeys,
    monthSeries,
    spendPerDay,
    resultsPerDay,
    revenuePerDay,
    storeHorizon,
    planSpendPerDay,
    planRevenuePerDay,
    expectedPerDay,
    throughByPlatform,
    spendThrough,
    revenueThrough,
    roasThrough,
    horizon,
    coverage,
    board,
    card,
    reserve,
    singleMonth,
    monthPlan,
    costs,
    unplanned,
  };
}
