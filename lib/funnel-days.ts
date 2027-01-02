import { addDays, dayCount, prevPeriod } from "@/lib/period";
import {
  drawnStages,
  stepRate,
  type FunnelInput,
  type FunnelStageKey,
} from "@/lib/funnel-drop";
import { explicitRange } from "@/lib/date-presets";
import { STEP_PAIR_KEYS, type SilentSteps, type StepPairs } from "@/lib/funnel-totals";

/**
 * The Funnel page's arithmetic (2027-01, approach A "Step by step"). One scan
 * (`funnelDays`) returns the component SUMS of each day on each platform; the
 * range, the dates it is compared with, each single day and each platform are
 * then sums of those rows, so every figure on the page comes from the same
 * numbers and a rate is always total over total, never a mean of days.
 *
 * Pure and client-safe. A count is NULL only when nothing reported it, exactly
 * as `SUM` leaves it in the database; `tests/db/funnel-windows.test.ts` pins
 * that a window summed here equals the one `funnelOverview` computes in SQL.
 */

export type FunnelCounts = Record<FunnelStageKey, number | null>;

/** One day on one platform: component sums, nothing divided yet. */
export interface FunnelDayRow extends FunnelCounts, StepPairs {
  date: string;
  platform: string;
  spend: number;
  conversionValue: number;
}

export interface FunnelRange {
  from: string;
  to: string;
}

/** A set of days added up. `days` is how many of them had any result. */
export interface FunnelSum extends FunnelInput, StepPairs {
  days: number;
  spend: number;
  conversionValue: number;
  cpm: number | null;
  cpc: number | null;
  cpa: number | null;
  roas: number | null;
}

const over = (a: number | null, b: number | null): number | null =>
  a === null || b === null || b === 0 ? null : a / b;

/** Σ of a count over the rows that reported it; NULL when none did. */
function total(
  rows: readonly FunnelDayRow[],
  key: FunnelStageKey | keyof StepPairs,
): number | null {
  let sum: number | null = null;
  for (const r of rows) {
    const v = r[key];
    if (v !== null) sum = (sum ?? 0) + v;
  }
  return sum;
}

/** NULL when there is not one row: no results is not a window of zeros. */
export function sumDays(rows: readonly FunnelDayRow[]): FunnelSum | null {
  if (rows.length === 0) return null;
  const impressions = total(rows, "impressions");
  const clicks = total(rows, "clicks");
  const landingPageViews = total(rows, "landingPageViews");
  const addToCart = total(rows, "addToCart");
  const addPayment = total(rows, "addPayment");
  const conversions = total(rows, "conversions");
  let spend = 0;
  let conversionValue = 0;
  for (const r of rows) {
    spend += r.spend;
    conversionValue += r.conversionValue;
  }
  const cpi = over(spend, impressions);
  const pairs = Object.fromEntries(
    STEP_PAIR_KEYS.map((k) => [k, total(rows, k)]),
  ) as unknown as StepPairs;
  return {
    days: new Set(rows.map((r) => r.date)).size,
    spend,
    conversionValue,
    impressions: impressions ?? 0,
    clicks: clicks ?? 0,
    landingPageViews: landingPageViews ?? 0,
    addToCart: addToCart ?? 0,
    addPayment: addPayment ?? 0,
    conversions: conversions ?? 0,
    ctr: over(clicks, impressions),
    voc: over(landingPageViews, clicks),
    // Only the records that carry both sides of the step.
    ...pairs,
    atcRate: over(pairs.atcOut, pairs.atcIn),
    apRate: over(pairs.apOut, pairs.apIn),
    purchaseRate: over(pairs.buyOut, pairs.buyIn),
    cvr: over(conversions, landingPageViews),
    cpm: cpi === null ? null : cpi * 1000,
    cpc: over(spend, clicks),
    cpa: over(spend, conversions),
    roas: over(conversionValue, spend),
  };
}

export const inRange = (rows: readonly FunnelDayRow[], r: FunnelRange): FunnelDayRow[] =>
  rows.filter((x) => x.date >= r.from && x.date <= r.to);

/** Every day of a range, in order. */
export function daysOf(r: FunnelRange): string[] {
  return Array.from({ length: dayCount(r.from, r.to) }, (_, i) => addDays(r.from, i));
}

// ── The dates a range is compared with ────────────────────────────────────

/** `before` is the clean URL: the page always opens on the previous period. */
export const FUNNEL_COMPARES = ["before", "weekday", "none"] as const;
export type FunnelCompareKind = (typeof FUNNEL_COMPARES)[number];
/** One of the named choices, or dates of the reader's own. */
export type FunnelCompare = FunnelCompareKind | FunnelRange;
export const FUNNEL_COMPARE_DEFAULT: FunnelCompareKind = "before";

const isKind = (v: string): v is FunnelCompareKind =>
  (FUNNEL_COMPARES as readonly string[]).includes(v);

/** "2026-12-01..2026-12-07" → the range; NULL unless both are real dates, in order. */
export function parseDates(raw: string | null | undefined): FunnelRange | null {
  const [from, to, rest] = (raw ?? "").split("..");
  return rest === undefined ? explicitRange(from, to) : null;
}
export const writeDates = (r: FunnelRange): string => `${r.from}..${r.to}`;

/** What `?against=` says; NULL when it says nothing this page knows. */
export const parseCompare = (raw: string): FunnelCompare | null =>
  isKind(raw) ? raw : parseDates(raw);

/**
 * The named choices are always as long as the range. `weekday` steps back
 * whole weeks, far enough to clear the range, so a Monday is read against a
 * Monday. Custom dates are whatever was picked.
 */
export function compareDates(r: FunnelRange, compare: FunnelCompare): FunnelRange | null {
  if (typeof compare === "object") return compare;
  if (compare === "none") return null;
  if (compare === "before") return prevPeriod(r.from, r.to);
  const back = Math.ceil(dayCount(r.from, r.to) / 7) * 7;
  return { from: addDays(r.from, -back), to: addDays(r.to, -back) };
}

/** Under a week a line has nothing to show, so the two weeks around it are drawn. */
const CHART_MIN_DAYS = 7;
const CHART_CONTEXT_DAYS = 14;
/** The longest list `?days=` may hold on to. */
const LIST_MAX_DAYS = 120;

/** Is this range too short to be drawn alone? */
export const isShort = (r: FunnelRange): boolean => dayCount(r.from, r.to) < CHART_MIN_DAYS;

/**
 * The days the chart and the day table list; `same` when they ARE the range.
 * `kept` (`?days=`) is the list a short range was picked from with the A
 * buttons: it stays on screen while days are being picked.
 */
export function chartDates(
  r: FunnelRange,
  kept: FunnelRange | null = null,
): FunnelRange & { same: boolean } {
  if (!isShort(r)) return { ...r, same: true };
  if (kept && kept.from <= r.from && kept.to >= r.to && !isShort(kept) && dayCount(kept.from, kept.to) <= LIST_MAX_DAYS)
    return { ...kept, same: false };
  return { from: addDays(r.to, 1 - CHART_CONTEXT_DAYS), to: r.to, same: false };
}

/** The one span to read: the range, its comparison, the days listed, and the
 *  week before those (the day table's "against a week before"). */
export function readDates(
  r: FunnelRange,
  compare: FunnelRange | null,
  listed: FunnelRange = chartDates(r),
): FunnelRange {
  const weekBefore = addDays(listed.from, -7);
  return {
    from: compare && compare.from < weekBefore ? compare.from : weekBefore,
    to: [r.to, listed.to, compare?.to ?? r.to].sort().at(-1)!,
  };
}

/** A day joins a range: the range stretches to reach it. */
export const stretch = (r: FunnelRange, day: string): FunnelRange => ({
  from: day < r.from ? day : r.from,
  to: day > r.to ? day : r.to,
});

// ── Steps reported as zero ────────────────────────────────────────────────

const OPTIONAL_STEPS = ["addToCart", "addPayment"] as const;

/**
 * A platform whose Add to cart (or Add payment) is zero on every one of these
 * days while it still has conversions did not measure the step: its zero is
 * "not reported", and it is left out of that step.
 */
export function silentSteps(rows: readonly FunnelDayRow[]): SilentSteps {
  const silent = { addToCart: [] as string[], addPayment: [] as string[] };
  for (const platform of new Set(rows.map((r) => r.platform))) {
    const own = rows.filter((r) => r.platform === platform);
    if ((total(own, "conversions") ?? 0) === 0) continue;
    for (const k of OPTIONAL_STEPS) if (total(own, k) === 0) silent[k].push(platform);
  }
  return silent;
}

function withoutSilent(rows: readonly FunnelDayRow[], silent: SilentSteps): FunnelDayRow[] {
  return rows.map((r) => {
    const cart = silent.addToCart.includes(r.platform);
    const pay = silent.addPayment.includes(r.platform);
    if (!cart && !pay) return r;
    return {
      ...r,
      ...(cart && { addToCart: null, atcOut: null, atcIn: null, atcSpend: null }),
      ...(pay && { addPayment: null, apSpend: null, buyOut: null, buyIn: null }),
      apOut: null,
      apIn: null,
    };
  });
}

export interface FunnelWindows {
  /** The range's rows, and the compared dates'. */
  now: FunnelDayRow[];
  before: FunnelDayRow[];
  silent: SilentSteps;
  silentBefore: SilentSteps;
  /** Every day the page draws: both of those and the days listed around them. */
  all: FunnelDayRow[];
}

/** The scan's rows sorted into the page's windows, silent steps taken out of
 *  each window on its own evidence. Days nothing on the page reads are dropped. */
export function funnelWindows(
  rows: readonly FunnelDayRow[],
  range: FunnelRange,
  compare: FunnelRange | null,
  listed: FunnelRange | null = null,
): FunnelWindows {
  const inNow = inRange(rows, range);
  const inBefore = compare ? inRange(rows, compare) : [];
  const silent = silentSteps(inNow);
  const silentBefore = silentSteps(inBefore);
  const now = withoutSilent(inNow, silent);
  const before = withoutSilent(inBefore, silentBefore);
  const within = (d: string, r: FunnelRange | null) => r !== null && d >= r.from && d <= r.to;
  const around = listed
    ? inRange(rows, { from: addDays(listed.from, -7), to: listed.to }).filter(
        (r) => !within(r.date, range) && !within(r.date, compare),
      )
    : [];
  return {
    now,
    before,
    silent,
    silentBefore,
    all: [
      ...now,
      ...before.filter((r) => !within(r.date, range)),
      ...withoutSilent(around, silentSteps(around)),
    ],
  };
}

// ── Steps ─────────────────────────────────────────────────────────────────

export interface FunnelStep {
  key: string;
  from: FunnelStageKey;
  to: FunnelStageKey;
  arrived: number;
  wentOn: number;
  rate: number | null;
}

export const stepKey = (from: FunnelStageKey, to: FunnelStageKey): string => `${from}>${to}`;

/** The pair a step's rate divides, where it has one of its own. */
const STEP_PAIR: Record<string, readonly [into: keyof StepPairs, out: keyof StepPairs]> = {
  [stepKey("landingPageViews", "addToCart")]: ["atcIn", "atcOut"],
  [stepKey("addToCart", "addPayment")]: ["apIn", "apOut"],
  [stepKey("addPayment", "conversions")]: ["buyIn", "buyOut"],
};

/** Who arrived at a step and who went on: only the records that carry both. */
export function stepCounts(
  t: Record<FunnelStageKey, number | null> & StepPairs,
  from: FunnelStageKey,
  to: FunnelStageKey,
): { arrived: number; wentOn: number } {
  const pair = STEP_PAIR[stepKey(from, to)];
  return pair
    ? { arrived: t[pair[0]] ?? 0, wentOn: t[pair[1]] ?? 0 }
    : { arrived: t[from] ?? 0, wentOn: t[to] ?? 0 };
}

/** The steps between the stages these uploads report, top to bottom. */
export function stepsOf(t: FunnelSum, stages = drawnStages(t)): FunnelStep[] {
  return stages.slice(1).map((to, i) => {
    const from = stages[i]!;
    return { key: stepKey(from, to), from, to, ...stepCounts(t, from, to), rate: stepRate(t, from, to) };
  });
}

/** The platforms with results that do not report a step, so are out of it. */
export function notReporting(
  rows: readonly FunnelDayRow[],
  from: FunnelStageKey,
  to: FunnelStageKey,
): string[] {
  const pair = STEP_PAIR[stepKey(from, to)];
  if (!pair) return [];
  return [...new Set(rows.map((r) => r.platform))].filter(
    (p) => total(rows.filter((r) => r.platform === p), pair[0]) === null,
  );
}

/** What one person at each stage cost: the spend of the records that report it. */
export function stageCost(t: FunnelSum, stage: FunnelStageKey): number | null {
  if (stage === "addToCart") return over(t.atcSpend, t.addToCart);
  if (stage === "addPayment") return over(t.apSpend, t.addPayment);
  return over(t.spend, t[stage]);
}

/**
 * The conversions the fall cost: the people who would have gone on at the old
 * rate, carried through the later steps at today's rates.
 */
export function missedConversions(
  t: FunnelSum,
  fall: { from: FunnelStageKey; to: FunnelStageKey; now: number; before: number },
): number | null {
  const stages = drawnStages(t);
  let people = stepCounts(t, fall.from, fall.to).arrived * (fall.before - fall.now);
  for (let i = stages.indexOf(fall.to); i < stages.length - 1; i++) {
    const rate = stepRate(t, stages[i]!, stages[i + 1]!);
    if (rate === null) return null;
    people *= rate;
  }
  return people >= 0.5 ? Math.round(people) : null;
}

export interface StepBlame {
  platform: string;
  now: number;
  before: number;
}

/**
 * The platform behind a step's fall: where the most people stopped going on,
 * counted as its arrivals × the drop in its own rate. A small platform with a
 * steep fall never outranks the one that moved the total.
 */
export function stepBlame(
  current: readonly FunnelDayRow[],
  previous: readonly FunnelDayRow[],
  from: FunnelStageKey,
  to: FunnelStageKey,
): StepBlame | null {
  let worst: (StepBlame & { gone: number }) | null = null;
  for (const platform of new Set(current.map((r) => r.platform))) {
    const a = sumDays(current.filter((r) => r.platform === platform));
    const b = sumDays(previous.filter((r) => r.platform === platform));
    if (!a || !b) continue;
    const now = stepRate(a, from, to);
    const before = stepRate(b, from, to);
    if (now === null || before === null) continue;
    const gone = stepCounts(a, from, to).arrived * (before - now);
    if (gone > 0 && (worst === null || gone > worst.gone)) worst = { platform, now, before, gone };
  }
  return worst && { platform: worst.platform, now: worst.now, before: worst.before };
}
