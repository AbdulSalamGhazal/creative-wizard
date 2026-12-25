import { isoDaysBetween, monthEndIso, monthLabel, monthStartIso, platformSeriesKey, round2, TOTAL_SERIES_KEY } from "@/lib/budget";
import type { RangeModel } from "@/lib/budget-range";
import { BUSINESS_TZ, explicitRange, shiftIso, type DateRangeValue } from "@/lib/date-presets";
import { STRIP_FILTER_KEYS, VIEW_MARKER_PARAM } from "@/lib/filter-keys";
import { monthDay } from "@/lib/format";
import { PAGE_PERMS } from "@/lib/page-gates";
import type { Permission } from "@/lib/permissions";

/**
 * The brand's Home (2026-12-25, Admin list 6.1–6.12): what the page shows, and
 * to whom. No number is worked out here that another page works out: spend,
 * revenue and ROAS are Budget's range model, CML is Pricing · Results'.
 */

/** Params only the Overview reads: `/` was its address until Home took it. */
const OVERVIEW_PARAMS = [...STRIP_FILTER_KEYS, VIEW_MARKER_PARAM, "includeExcluded", "level", "dim", "changeSort"];
export function isOverviewLink(params: Record<string, unknown>): boolean {
  return OVERVIEW_PARAMS.some((k) => params[k] !== undefined);
}

/** This month so far: Home's dates until someone picks others. */
export function homeRange(
  from: string | null | undefined,
  to: string | null | undefined,
  today: string,
): DateRangeValue {
  return explicitRange(from, to) ?? { from: monthStartIso(today), to: today };
}

/**
 * The dates Budget's model runs over. "This month so far" is the WHOLE month,
 * so the pace, the verdict and the projection are the ones Budget · Daily
 * states; any other pick is judged as it is.
 */
export function budgetWindow(range: DateRangeValue, today: string): DateRangeValue & { month: string | null } {
  return range.from === monthStartIso(today) && range.to === today
    ? { from: range.from, to: monthEndIso(today), month: monthLabel(today.slice(0, 7)) }
    : { ...range, month: null };
}

/** "Dec 1 – Dec 24", with the years when they differ: twelve months without them read as nine days. */
export function rangeWords({ from, to }: DateRangeValue): string {
  if (from === to) return `${monthDay(from)}, ${from.slice(0, 4)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${monthDay(from)} – ${monthDay(to)}`;
  return `${monthDay(from)}, ${from.slice(0, 4)} – ${monthDay(to)}, ${to.slice(0, 4)}`;
}

/** "Good morning, Salma": Home's title, by the hour where the business is. */
export function greeting(name: string | null | undefined, now: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: BUSINESS_TZ, hour: "2-digit", hourCycle: "h23" }).format(now));
  const part = hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : "evening";
  const first = name?.trim().split(/\s+/)[0];
  return `Good ${part}${first ? `, ${first}` : ""}`;
}

/** What this person sees: each part opens with the page its number comes from. */
export interface HomeAccess {
  spend: boolean;
  revenue: boolean;
  /** The plan beside them. */
  plan: boolean;
  cml: boolean;
}

export function homeAccess(has: (p: Permission) => boolean): HomeAccess {
  const plan = has(PAGE_PERMS["/budget"]);
  return {
    plan,
    spend: plan || has(PAGE_PERMS["/overview"]) || has(PAGE_PERMS["/summary"]),
    revenue: plan || has(PAGE_PERMS["/store/insights"]) || has(PAGE_PERMS["/store/orders"]),
    cml: has(PAGE_PERMS["/price-structure/results"]),
  };
}

/** One part of the spend figure; `costs` = Budget's extra costs. */
export interface SpendPart {
  key: string;
  usd: number;
}

/**
 * What the three money cards state. With the plan it is Budget's own card,
 * which leaves days not planned yet out of every figure and says so; someone
 * who can't open Budget reads what really happened, every day in it, and the
 * plan never leaves the server.
 */
export interface HomeTotals {
  /** USD, extra costs included; null = nothing uploaded in these dates. */
  spend: number | null;
  /** SAR; null = the store's orders don't reach these dates. */
  revenue: number | null;
  roas: number | null;
  /** What `spend` is made of, largest first. */
  parts: SpendPart[];
}

export function homeTotals(model: RangeModel, plan: boolean): HomeTotals {
  const { spend, revenue, roas } = model.card;
  const outside = (p: string) =>
    plan || !model.spendThrough
      ? 0
      : [...model.unplanned]
          .filter((d) => d <= model.spendThrough!)
          .reduce((s, d) => s + (model.spendPerDay.get(platformSeriesKey(p))?.get(d) ?? 0), 0);
  const parts = model.board.platforms
    .map((r) => ({ key: r.key as string, usd: round2(r.actual + outside(r.key)) }))
    .concat({ key: "costs", usd: round2(model.costs.total.actual) })
    .filter((p) => p.usd > 0)
    .sort((a, b) => b.usd - a.usd);
  // Nothing uploaded that reaches these dates is no figure, never a zero.
  const reached = (last: string | null | undefined) => typeof last === "string" && last >= model.from;
  return {
    spend: Object.values(model.coverage).some(reached) || parts.length > 0 ? round2(spend.bar.actual + (plan ? 0 : spend.outside.amount)) : null,
    revenue: reached(model.storeHorizon) ? round2(revenue.bar.actual + (plan ? 0 : revenue.outside.amount)) : null,
    roas: roas.actual,
    parts,
  };
}

/** One day's ad money, and how much of it is in. */
export interface SpendDay {
  /** USD, without extra costs. Null = nobody uploaded that day yet, never zero. */
  spendUsd: number | null;
  /** Platforms uploaded for the day, of those running around it. */
  uploaded: number;
  running: number;
}

/** A platform runs on a day it was uploaded, is planned, or reached within a week before. */
export function spendOnDay(model: RangeModel, day: string): SpendDay {
  const reached = (p: string) => model.coverage[p] ?? "";
  const running = model.platformKeys.filter(
    (p) => reached(p) >= shiftIso(day, -7) || (model.planSpendPerDay.get(platformSeriesKey(p))?.get(day) ?? 0) > 0,
  );
  const uploaded = running.filter((p) => reached(p) >= day).length;
  return {
    spendUsd: uploaded > 0 ? round2(model.spendPerDay.get(TOTAL_SERIES_KEY)?.get(day) ?? 0) : null,
    uploaded,
    running: running.length,
  };
}

const revenueOn = (model: RangeModel, day: string, storeHorizon: string | null) =>
  storeHorizon !== null && day <= storeHorizon ? round2(model.revenuePerDay.get(day) ?? 0) : null;

export interface HomeDay extends SpendDay {
  day: string;
  /** Null = the store's orders don't reach that day yet. */
  revenueSar: number | null;
}

/** The chart: every day of the range that has come. */
export function homeDays(
  model: RangeModel,
  range: DateRangeValue,
  storeHorizon: string | null,
  today: string,
): HomeDay[] {
  const last = range.to < today ? range.to : today;
  if (range.from > last) return [];
  return isoDaysBetween(range.from, last).map((day) => ({
    day,
    ...spendOnDay(model, day),
    revenueSar: revenueOn(model, day, storeHorizon),
  }));
}

/** Yesterday, beside each number; null = not in yet. `spendUsd` holds extra costs too, as the card does. */
export interface HomeYesterday extends HomeDay {
  /** Only once every running platform is uploaded: half the spend would double it. */
  roas: number | null;
}

export function homeYesterday(
  model: RangeModel,
  rate: number,
  storeHorizon: string | null,
  today: string,
): HomeYesterday {
  const day = shiftIso(today, -1);
  const ads = spendOnDay(model, day);
  const spendUsd = ads.spendUsd === null ? null : round2(ads.spendUsd + (model.costs.actual.get(day) ?? 0));
  const revenueSar = revenueOn(model, day, storeHorizon);
  const whole = ads.uploaded === ads.running && spendUsd !== null && spendUsd > 0 && revenueSar !== null;
  return { day, ...ads, spendUsd, revenueSar, roas: whole ? revenueSar / (spendUsd * rate) : null };
}
