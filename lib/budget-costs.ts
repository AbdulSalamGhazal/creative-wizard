import {
  allocationsFromDays,
  buildPlanSeries,
  isoDaysBetween,
  monthStartIso,
  round2,
  splitByWeights,
  type BudgetObjective,
  type PlanDayCell,
  type PlanMode,
} from "@/lib/budget";
import { openDayFor, planCellsOf, splitPlanAt } from "@/lib/budget-edit";

/**
 * EXTRA COSTS (2026-12-24, the Budget rebuild): marketing money no platform
 * upload reports — an influencer deal, a partnership ad. A cost is its OWN
 * record beside the month's plan, never a rewrite of it:
 *
 * - WHEN it counts is its days (one, a range or picked ones, any month);
 * - WHERE is one platform, several, or none;
 * - it is paid ON TOP of the plan (the total grows, and the revenue target
 *   with it) or taken FROM the plan: off the platforms it names, or, naming
 *   none, off the whole budget before the reserve and the platforms take
 *   their shares. The plan as stored is unchanged and `netPlanOf` carves the
 *   money out at read time. So cancelling or editing a cost gives the money back by
 *   itself, and restoring an old plan can't lose or double a cost.
 *
 * It is SPENT on its days, since nothing else will say so, and joins the spend
 * total and ROAS. It never enters a platform's PACE, which is ad money only.
 *
 * Amounts are in the cost's own currency — a deal agreed in SAR stays the
 * SAR figure that was paid — and become USD at the brand's one rate.
 */

export const COST_FUNDINGS = ["on_top", "from_plan"] as const;
export type CostFunding = (typeof COST_FUNDINGS)[number];

export const COST_CURRENCIES = ["USD", "SAR"] as const;
export type CostCurrency = (typeof COST_CURRENCIES)[number];

/** Where a cost stands (`costStatus`). */
export const COST_STATUSES = ["upcoming", "running", "done", "cancelled"] as const;
export type CostStatus = (typeof COST_STATUSES)[number];

/** "No platform", beside the platform keys in the Extra costs page's filter. */
export const COST_NO_PLATFORM = "none";

/** The reserve, as a place money is taken from (beside the platform keys). */
export const RESERVE_SOURCE = "reserve";

export interface CostDay {
  /** ISO date. */
  date: string;
  amount: number;
}

export interface CostPart {
  /** A platform key — or, in `sources` only, `RESERVE_SOURCE`. */
  key: string;
  amount: number;
}

export interface ExtraCost {
  id: string;
  name: string;
  note: string | null;
  currency: CostCurrency;
  funding: CostFunding;
  /** Ascending; the sum is the planned amount. */
  days: CostDay[];
  /** Where it ran; empty = no platform. Sums to the planned amount. */
  platforms: CostPart[];
  /**
   * NOT READ since 2026-12-29: the per-source picks older rows carry. What a
   * `from_plan` cost is taken from is `platforms`, or the whole budget.
   */
  sources: CostPart[];
  /**
   * `from_plan` only: the first plan day the money may come off (the day it
   * was added, when past days are kept). Null = the whole month.
   */
  takeFrom: string | null;
  /** `on_top` only: what the cost adds to the revenue target, SAR. */
  revenueSar: number;
  /** What was really paid, when it differs from the plan. Null = as planned. */
  paid: number | null;
  cancelledAt: string | null;
}

export const costTotal = (cost: Pick<ExtraCost, "days">): number =>
  round2(cost.days.reduce((s, d) => s + d.amount, 0));

/**
 * Sheds float noise and keeps the cents' fractions: a SAR cost held in USD to
 * the cent comes back 0.02 SAR short of itself. The formatter rounds.
 */
export const exact = (v: number): number => Math.round(v * 1e6) / 1e6;

/** The cost's own currency → USD. */
export function costUsd(cost: Pick<ExtraCost, "currency">, amount: number, rate: number): number {
  if (cost.currency === "USD") return amount;
  return rate > 0 ? amount / rate : 0;
}

/** What it really cost: the paid figure, else the plan; a cancelled one, 0. */
export function costPaid(cost: ExtraCost): number {
  if (cost.cancelledAt) return 0;
  return cost.paid ?? costTotal(cost);
}

const isLive = (cost: ExtraCost) => cost.cancelledAt === null;

/** The share of a cost that falls on the given platforms (empty = all of it). */
function scopeShare(cost: ExtraCost, platforms: readonly string[]): number {
  if (platforms.length === 0) return 1;
  const total = costTotal(cost);
  if (total <= 0) return 0;
  const inScope = cost.platforms
    .filter((p) => platforms.includes(p.key))
    .reduce((s, p) => s + p.amount, 0);
  return inScope / total;
}

export interface CostSeries {
  /** Planned USD per ISO date. */
  plan: Map<string, number>;
  /** USD that counts as spent per ISO date, through today only. */
  actual: Map<string, number>;
  /** SAR an on-top cost adds to that date's revenue target. */
  revenue: Map<string, number>;
  byPlatform: Map<string, { plan: number; planToDate: number; actual: number }>;
  /** Costs with no platform. */
  unassigned: { plan: number; planToDate: number; actual: number };
  total: { plan: number; planToDate: number; actual: number };
}

const add = (map: Map<string, number>, key: string, value: number) =>
  map.set(key, (map.get(key) ?? 0) + value);

/**
 * Every live cost over a range, per day. A cost has no upload to wait for, so
 * its horizon is TODAY: a day that has come is spent, a day ahead is planned.
 */
export function buildCostSeries(input: {
  costs: readonly ExtraCost[];
  from: string;
  to: string;
  today: string;
  rate: number;
  /** Empty = every platform, unassigned costs included. */
  platforms?: readonly string[];
}): CostSeries {
  const { costs, from, to, today, rate, platforms = [] } = input;
  const zero = () => ({ plan: 0, planToDate: 0, actual: 0 });
  const out: CostSeries = {
    plan: new Map(),
    actual: new Map(),
    revenue: new Map(),
    byPlatform: new Map(),
    unassigned: zero(),
    total: zero(),
  };
  for (const cost of costs) {
    if (!isLive(cost)) continue;
    const total = costTotal(cost);
    if (total <= 0) continue;
    const share = scopeShare(cost, platforms);
    if (share <= 0) continue;
    const paidRatio = costPaid(cost) / total;
    let plan = 0;
    let planToDate = 0;
    for (const day of cost.days) {
      if (day.date < from || day.date > to) continue;
      const usd = costUsd(cost, day.amount, rate);
      plan += usd;
      add(out.plan, day.date, usd * share);
      if (day.date <= today) {
        planToDate += usd;
        add(out.actual, day.date, usd * share * paidRatio);
      }
      // Revenue has no platform: the target is the brand's, whatever is in scope.
      if (cost.funding === "on_top" && cost.revenueSar > 0) {
        add(out.revenue, day.date, (cost.revenueSar * day.amount) / total);
      }
    }
    const credit = (row: { plan: number; planToDate: number; actual: number }, part: number) => {
      row.plan += plan * part;
      row.planToDate += planToDate * part;
      row.actual += planToDate * part * paidRatio;
    };
    credit(out.total, share);
    if (cost.platforms.length === 0) credit(out.unassigned, 1);
    for (const p of cost.platforms) {
      if (platforms.length > 0 && !platforms.includes(p.key)) continue;
      const row = out.byPlatform.get(p.key) ?? zero();
      credit(row, p.amount / total);
      out.byPlatform.set(p.key, row);
    }
  }
  for (const row of [out.total, out.unassigned, ...out.byPlatform.values()]) {
    row.plan = exact(row.plan);
    row.planToDate = exact(row.planToDate);
    row.actual = exact(row.actual);
  }
  return out;
}

// ── Taking the money from the plan ───────────────────────────────────────────

/** A month's plan, structurally — `MonthPlanRow` and `getBudgetMonth` both fit. */
export interface CostablePlan {
  /** YYYY-MM */
  month: string;
  allocations: Array<{ platform: string; objective: BudgetObjective; plannedSpend: number }>;
  plannedRevenueSar: number | null;
  reserveSpendUsd: number;
  dayWeights: Record<number, number>;
  planMode: PlanMode;
  planDays: PlanDayCell[];
  targetRoas: number | null;
  dayRevenue?: number[] | null;
  unplannedDays?: number[];
}

/** The whole budget, as what a cost with no platform is taken from. */
export const PLAN_SOURCE = "plan";

export interface PlanTake {
  costId: string;
  /** A platform key — or `PLAN_SOURCE`: the whole budget, by share. */
  source: string;
  /** USD out of this month. */
  amount: number;
  /** First day of the month it may come off (1 = the whole month). */
  fromDay: number;
}

/**
 * What the live `from_plan` costs take out of one month (2026-12-29, user
 * rule). A cost that names platforms comes off THOSE platforms, by its split;
 * a cost that names none comes off the WHOLE budget, and the reserve and every
 * platform then take their shares of what is left. Nothing else decides who
 * pays: the per-source picks stored on older rows (`sources`) are not read.
 */
export function takesInMonth(costs: readonly ExtraCost[], month: string, rate: number): PlanTake[] {
  const start = monthStartIso(month);
  const key = start.slice(0, 7);
  return costs.flatMap((cost) => {
    if (!isLive(cost) || cost.funding !== "from_plan") return [];
    const total = costTotal(cost);
    const here = cost.days
      .filter((d) => d.date.slice(0, 7) === key)
      .reduce((s, d) => s + d.amount, 0);
    if (total <= 0 || here <= 0) return [];
    const fromDay =
      cost.takeFrom && cost.takeFrom.slice(0, 7) === key ? Number(cost.takeFrom.slice(8, 10)) : 1;
    const parts: CostPart[] =
      cost.platforms.length > 0 ? cost.platforms : [{ key: PLAN_SOURCE, amount: total }];
    return parts.flatMap((s) => {
      const amount = round2(costUsd(cost, (s.amount * here) / total, rate));
      return amount > 0 ? [{ costId: cost.id, source: s.key, amount, fromDay }] : [];
    });
  });
}

/** One cost's part in a platform or the reserve this month. */
export interface SourceCostLine {
  costId: string;
  name: string;
  /** USD out of this month. */
  amount: number;
  cancelled: boolean;
}

/**
 * What each platform and the reserve give to which cost this month, for the
 * line under a row ("Plan − extra costs = for ads"). A cancelled cost is
 * listed with what it WOULD have taken, so the page can say the money is back;
 * it takes nothing.
 */
export function costLinesBySource(
  plan: CostablePlan,
  costs: readonly ExtraCost[],
  rate: number,
): Record<string, SourceCostLine[]> {
  const names = new Map(costs.map((c) => [c.id, c.name]));
  const out: Record<string, SourceCostLine[]> = {};
  const push = (given: NetPlan<CostablePlan>["given"], cancelled: boolean) => {
    for (const g of given) {
      (out[g.source] ??= []).push({ costId: g.costId, name: names.get(g.costId) ?? "", amount: g.amount, cancelled });
    }
  };
  push(netPlanOf(plan, costs, rate).given, false);
  push(
    netPlanOf(
      plan,
      costs.filter((c) => c.cancelledAt !== null).map((c) => ({ ...c, cancelledAt: null })),
      rate,
    ).given,
    true,
  );
  return out;
}

export type NetPlan<P extends CostablePlan> = P & {
  /** The reserve's part of the costs taken off the whole budget, USD. */
  reserveTaken: number;
  /** Taken out of each platform by costs, USD. */
  takenByPlatform: Record<string, number>;
  /** What each platform and the reserve gave to each cost, USD. */
  given: Array<{ costId: string; source: string; amount: number }>;
  /** Where the costs ask for more than is there (a platform, or `PLAN_SOURCE`). */
  short: Array<{ source: string; amount: number }>;
};

interface Holder {
  key: string;
  /** Its stored plan: the share it pays by. */
  weight: number;
  /** What it can still give. */
  cap: number;
}

/**
 * One amount over the reserve and the platforms, by their shares of the
 * stored plan. Platforms round to the cent and the reserve keeps the odd one.
 * A holder with less than its part gives what it has, and the others share
 * the rest; `short` is what nobody could give.
 */
function shareOut(amount: number, holders: readonly Holder[]): { parts: Map<string, number>; short: number } {
  const parts = new Map<string, number>();
  let left = round2(amount);
  let active = holders.filter((h) => h.weight > 0 && h.cap > 0.005);
  while (left > 0.005 && active.length > 0) {
    const total = active.reduce((s, h) => s + h.weight, 0);
    const over = active.filter((h) => (left * h.weight) / total > h.cap + 0.005);
    if (over.length > 0) {
      for (const h of over) {
        parts.set(h.key, round2(h.cap));
        left = round2(left - h.cap);
      }
      active = active.filter((h) => !over.includes(h));
      continue;
    }
    const reserve = active.find((h) => h.key === RESERVE_SOURCE);
    const platforms = active.filter((h) => h !== reserve);
    const amounts = reserve
      ? platforms.map((h) => round2((left * h.weight) / total))
      : splitByWeights(left, platforms.map((h) => h.weight));
    let given = 0;
    platforms.forEach((h, i) => {
      const part = Math.min(round2(h.cap), amounts[i] ?? 0);
      parts.set(h.key, part);
      given = round2(given + part);
    });
    if (reserve) {
      const part = Math.min(round2(reserve.cap), round2(left - given));
      parts.set(reserve.key, part);
      given = round2(given + part);
    }
    left = round2(left - given);
    break;
  }
  return { parts, short: left > 0.005 ? left : 0 };
}

/**
 * The month's AD plan: the plan as stored, less what the costs take from it —
 * the ONE place that carve-out happens, so every page, the board and the MCP
 * pace ad money against ad money. A cost with no platform comes off the whole
 * budget (reserve included, by share); a cost that names platforms comes off
 * those. The reserve stays as planned, with what was taken beside it. A month
 * nothing is taken from comes back unchanged.
 */
export function netPlanOf<P extends CostablePlan>(
  plan: P,
  costs: readonly ExtraCost[],
  rate: number,
): NetPlan<P> {
  const takes = takesInMonth(costs, plan.month, rate);
  if (takes.length === 0) {
    return { ...plan, reserveTaken: 0, takenByPlatform: {}, given: [], short: [] };
  }

  const source = { ...plan, usdToSarRate: rate };
  const cells = planCellsOf(source);
  const stored = new Map<string, number>();
  for (const a of plan.allocations) stored.set(a.platform, (stored.get(a.platform) ?? 0) + a.plannedSpend);
  const takenByPlatform: Record<string, number> = {};
  const given: Array<{ costId: string; source: string; amount: number }> = [];
  const shortBy = new Map<string, number>();
  let reserveTaken = 0;

  const openCells = (platform: string, fromDay: number) =>
    cells.filter((c) => c.platform === platform && c.day >= fromDay);
  const heldIn = (open: ReadonlyArray<{ plannedSpend: number }>) =>
    round2(open.reduce((s, c) => s + c.plannedSpend, 0));
  /** Take from one platform's open days, each day keeping its share. */
  const takeFromPlatform = (costId: string, platform: string, amount: number, fromDay: number): number => {
    const open = openCells(platform, fromDay);
    const held = heldIn(open);
    const taken = Math.min(held, round2(amount));
    if (taken <= 0) return 0;
    takenByPlatform[platform] = round2((takenByPlatform[platform] ?? 0) + taken);
    given.push({ costId, source: platform, amount: taken });
    const left = splitByWeights(round2(held - taken), open.map((c) => c.plannedSpend));
    open.forEach((c, i) => (c.plannedSpend = left[i] ?? 0));
    return taken;
  };
  const lack = (key: string, amount: number) => {
    if (amount > 0.005) shortBy.set(key, round2((shortBy.get(key) ?? 0) + amount));
  };

  // Off the whole budget first, so a platform's own cost meets what is left.
  for (const take of takes.filter((t) => t.source === PLAN_SOURCE)) {
    const holders: Holder[] = [...stored].map(([key, weight]) => ({
      key,
      weight,
      cap: heldIn(openCells(key, take.fromDay)),
    }));
    holders.push({
      key: RESERVE_SOURCE,
      weight: plan.reserveSpendUsd,
      cap: round2(plan.reserveSpendUsd - reserveTaken),
    });
    const { parts, short } = shareOut(take.amount, holders);
    for (const [key, amount] of parts) {
      if (amount <= 0) continue;
      if (key === RESERVE_SOURCE) {
        reserveTaken = round2(reserveTaken + amount);
        given.push({ costId: take.costId, source: key, amount });
      } else takeFromPlatform(take.costId, key, amount, take.fromDay);
    }
    lack(PLAN_SOURCE, short);
  }
  for (const take of takes.filter((t) => t.source !== PLAN_SOURCE)) {
    lack(take.source, take.amount - takeFromPlatform(take.costId, take.source, take.amount, take.fromDay));
  }

  const short = [...shortBy].map(([key, amount]) => ({ source: key, amount }));
  const planDays = cells.filter((c) => c.plannedSpend > 0);
  return {
    ...plan,
    allocations: allocationsFromDays(planDays),
    planMode: "daily",
    planDays,
    // The revenue target is the month's; taking money for a deal keeps it.
    dayRevenue: buildPlanSeries(source).revenueDays(),
    targetRoas: null,
    reserveTaken,
    takenByPlatform,
    given,
    short,
  };
}

/** Is there enough left in each source, once every OTHER cost has taken its part? */
export function costShortfalls(
  plans: readonly CostablePlan[],
  others: readonly ExtraCost[],
  cost: ExtraCost,
  rate: number,
): Array<{ month: string; source: string; amount: number }> {
  if (cost.funding !== "from_plan") return [];
  return plans.flatMap((plan) => {
    const before = new Map(netPlanOf(plan, others, rate).short.map((s) => [s.source, s.amount]));
    return netPlanOf(plan, [...others, cost], rate)
      .short.map((s) => ({
        month: plan.month,
        source: s.source,
        amount: round2(s.amount - (before.get(s.source) ?? 0)),
      }))
      .filter((s) => s.amount > 0);
  });
}

// ── Writing one ──────────────────────────────────────────────────────────────

/** Split an amount evenly over days, cents-exact. */
export function spreadEvenly(amount: number, dates: readonly string[]): CostDay[] {
  const parts = splitByWeights(round2(amount), dates.map(() => 1));
  return dates.map((date, i) => ({ date, amount: parts[i] ?? 0 }));
}

export type CostDaysChoice =
  | { kind: "one"; date: string }
  | { kind: "range"; from: string; to: string }
  | { kind: "picked"; dates: readonly string[] };

export function datesOf(choice: CostDaysChoice): string[] {
  if (choice.kind === "one") return [choice.date];
  if (choice.kind === "range") {
    return choice.from <= choice.to ? isoDaysBetween(choice.from, choice.to) : [];
  }
  return [...new Set(choice.dates)].sort();
}

/**
 * What a cost form needs to know about one planned month — the size of its
 * sources once the costs already there have taken theirs, and its ROAS. Small
 * on purpose: the browser never needs a month's day cells to add a cost (the
 * server checks the days and answers with the shortfall).
 */
export interface CostMonth {
  /** YYYY-MM */
  month: string;
  /** SAR of target revenue per $1 of ad money; null = no target. */
  revenuePerUsd: number | null;
  /** Platforms (biggest first) then the reserve, with what is left in each. */
  sources: CostSourceLeft[];
}

export interface CostSourceLeft {
  key: string;
  /** Left over the whole month, USD. */
  amount: number;
  /** Left on the days still to come (the whole month unless it is running). */
  open: number;
}

export function costMonthOf(
  plan: CostablePlan,
  costs: readonly ExtraCost[],
  rate: number,
  today: string,
): CostMonth {
  const spend = plan.allocations.reduce((s, a) => s + a.plannedSpend, 0);
  const target = buildPlanSeries({ ...plan, usdToSarRate: rate }).plannedRevenueSar;
  const net = netPlanOf(plan, costs, rate);
  const sumBy = (rows: ReadonlyArray<{ platform: string; plannedSpend: number }>) => {
    const out = new Map<string, number>();
    for (const a of rows) out.set(a.platform, round2((out.get(a.platform) ?? 0) + a.plannedSpend));
    return out;
  };
  const left = sumBy(net.allocations);
  const openDay = openDayFor(plan.month, today);
  const open = openDay
    ? sumBy(splitPlanAt({ ...net, usdToSarRate: rate }, openDay).openAllocations)
    : left;
  const sources: CostSourceLeft[] = [...left]
    .map(([key, amount]) => ({ key, amount, open: open.get(key) ?? 0 }))
    .sort((a, b) => b.amount - a.amount);
  const reserve = round2(plan.reserveSpendUsd - net.reserveTaken);
  if (reserve > 0) sources.push({ key: RESERVE_SOURCE, amount: reserve, open: reserve });
  return {
    month: plan.month,
    // target ÷ (spend × rate) is the ROAS; × rate again puts it back in SAR.
    revenuePerUsd: spend > 0 && target !== null ? target / spend : null,
    sources,
  };
}

/**
 * The revenue an on-top cost has to bring to keep the plan's ROAS: per month,
 * its USD × that month's target. A month with no target yet takes the ROAS of
 * the months that have one, because the cost's revenue is spread over all its
 * days. No target anywhere adds nothing.
 */
export function revenueToKeepRoas(
  days: readonly CostDay[],
  currency: CostCurrency,
  months: ReadonlyArray<Pick<CostMonth, "month" | "revenuePerUsd">>,
  rate: number,
): number {
  const per = new Map(months.map((m) => [m.month, m.revenuePerUsd]));
  let revenue = 0;
  let targeted = 0;
  let untargeted = 0;
  for (const d of days) {
    const amount = costUsd({ currency }, d.amount, rate);
    const perUsd = per.get(d.date.slice(0, 7)) ?? null;
    if (perUsd === null) untargeted += amount;
    else {
      targeted += amount;
      revenue += amount * perUsd;
    }
  }
  return targeted > 0 ? round2(revenue * (1 + untargeted / targeted)) : 0;
}

/**
 * How the form splits a cost over the platforms (or sources) picked: evenly
 * until someone types, then by percentage or by amount.
 */
export interface SplitDraft {
  keys: string[];
  unit: "pct" | "amount";
  /** What was typed per key; null = an even split. */
  typed: Record<string, string> | null;
}

const typedNumber = (raw: string | undefined): number => {
  const n = Number(raw ?? "");
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** What the typed split adds up to, in its own unit. */
export function splitSum(split: SplitDraft): number {
  return round2(split.keys.reduce((s, k) => s + typedNumber(split.typed?.[k]), 0));
}

/** The split as amounts that sum to `total`, or null while it doesn't add up. */
export function resolveSplit(split: SplitDraft, total: number): CostPart[] | null {
  const { keys, typed, unit } = split;
  if (keys.length === 0) return [];
  const even = typed === null || keys.length === 1;
  if (!even) {
    const off = Math.abs(splitSum(split) - (unit === "pct" ? 100 : total));
    if (off > (unit === "pct" ? 0.05 : 0.01)) return null;
  }
  const amounts = splitByWeights(
    round2(total),
    keys.map((k) => (even ? 1 : typedNumber(typed[k]))),
  );
  return keys.map((key, i) => ({ key, amount: amounts[i] ?? 0 }));
}

/** Stored parts back into a draft: an even split reopens as an even split. */
export function splitDraftOf(parts: readonly CostPart[]): SplitDraft {
  const amounts = parts.map((p) => p.amount);
  const even = Math.max(0, ...amounts) - Math.min(...amounts, Infinity) <= 0.011;
  return {
    keys: parts.map((p) => p.key),
    unit: "amount",
    typed: even ? null : Object.fromEntries(parts.map((p) => [p.key, String(p.amount)])),
  };
}

/** Where a cost stands on a day: ahead, on its days, behind us, or cancelled. */
export function costStatus(
  cost: Pick<ExtraCost, "days" | "cancelledAt">,
  today: string,
): CostStatus {
  if (cost.cancelledAt) return "cancelled";
  const span = costSpan(cost);
  if (!span || span.first > today) return "upcoming";
  return span.last < today ? "done" : "running";
}

/** "Dec 5" · "Dec 5 – 9" · "5 days, Dec 5 – Jan 2": the parts a label needs. */
export function costSpan(cost: Pick<ExtraCost, "days">): {
  first: string;
  last: string;
  count: number;
  contiguous: boolean;
} | null {
  const first = cost.days[0]?.date;
  const last = cost.days[cost.days.length - 1]?.date;
  if (!first || !last) return null;
  return {
    first,
    last,
    count: cost.days.length,
    contiguous: isoDaysBetween(first, last).length === cost.days.length,
  };
}

// ── The Extra costs page ─────────────────────────────────────────────────────

/** Planned against really paid, USD. `spent` + `toCome` = what it costs in all. */
export interface CostFigures {
  planned: number;
  /** On the days through today. */
  spent: number;
  /** On the days still ahead. */
  toCome: number;
  /** Paid − planned; 0 until a paid amount is entered. */
  difference: number;
}

const NO_FIGURES: CostFigures = { planned: 0, spent: 0, toCome: 0, difference: 0 };

const sumFigures = (rows: readonly CostFigures[]): CostFigures => ({
  planned: exact(rows.reduce((s, r) => s + r.planned, 0)),
  spent: exact(rows.reduce((s, r) => s + r.spent, 0)),
  toCome: exact(rows.reduce((s, r) => s + r.toCome, 0)),
  difference: exact(rows.reduce((s, r) => s + r.difference, 0)),
});

/** A cost's figures over its days (or only a month's). A cancelled cost is 0. */
export function costFigures(cost: ExtraCost, today: string, rate: number, month?: string): CostFigures {
  const total = costTotal(cost);
  if (!isLive(cost) || total <= 0) return NO_FIGURES;
  const paidRatio = costPaid(cost) / total;
  const sum = (test: (date: string) => boolean) =>
    costUsd(
      cost,
      cost.days
        .filter((d) => (!month || d.date.slice(0, 7) === month) && test(d.date))
        .reduce((s, d) => s + d.amount, 0),
      rate,
    );
  const past = sum((date) => date <= today);
  const ahead = sum((date) => date > today);
  return {
    planned: exact(past + ahead),
    spent: exact(past * paidRatio),
    toCome: exact(ahead * paidRatio),
    difference: exact((past + ahead) * (paidRatio - 1)),
  };
}

export const costTotals = (costs: readonly ExtraCost[], today: string, rate: number): CostFigures =>
  sumFigures(costs.map((c) => costFigures(c, today, rate)));

export interface CostMonthRow extends CostFigures {
  /** YYYY-MM. */
  month: string;
  /** Live costs with a day in the month. */
  count: number;
  /** `planned`, by what pays for it. */
  onTop: number;
  fromPlan: number;
}

/** The same costs per month, newest first; one that crosses months is split by its days. */
export function costsByMonth(costs: readonly ExtraCost[], today: string, rate: number): CostMonthRow[] {
  const live = costs.filter(isLive);
  const months = [...new Set(live.flatMap((c) => c.days.map((d) => d.date.slice(0, 7))))];
  return months.sort().reverse().map((month) => {
    const rows = live.flatMap((cost) =>
      cost.days.some((d) => d.date.slice(0, 7) === month)
        ? [{ cost, figures: costFigures(cost, today, rate, month) }]
        : [],
    );
    const planned = (funding: CostFunding) =>
      sumFigures(rows.filter((r) => r.cost.funding === funding).map((r) => r.figures)).planned;
    return {
      month,
      count: rows.length,
      ...sumFigures(rows.map((r) => r.figures)),
      onTop: planned("on_top"),
      fromPlan: planned("from_plan"),
    };
  });
}

/** One cost's part of one day (USD); `spent` is null while the day is ahead. */
export interface DayCost {
  id: string;
  name: string;
  planned: number;
  spent: number | null;
}

/** The live costs with money on a day, in the given platforms (empty = all). */
export function costsOnDay(
  costs: readonly ExtraCost[],
  date: string,
  today: string,
  rate: number,
  platforms: readonly string[] = [],
): DayCost[] {
  return costs.flatMap((cost) => {
    const { total } = buildCostSeries({ costs: [cost], from: date, to: date, today, rate, platforms });
    if (total.plan <= 0) return [];
    return [{ id: cost.id, name: cost.name, planned: total.plan, spent: date <= today ? total.actual : null }];
  });
}

/** One cost's spend on one day that has come (Pricing's real CML reads these). */
export interface CostDaySpend {
  id: string;
  name: string;
  day: string;
  spendUsd: number;
}

/** What the live costs spent, per cost and day, over a range through today. */
export function costSpendByDay(
  costs: readonly ExtraCost[],
  from: string,
  to: string,
  today: string,
  rate: number,
): CostDaySpend[] {
  return costs.flatMap((cost) =>
    [...buildCostSeries({ costs: [cost], from, to, today, rate }).actual]
      .filter(([, usd]) => usd > 0)
      .map(([day, usd]) => ({ id: cost.id, name: cost.name, day, spendUsd: usd })),
  );
}
