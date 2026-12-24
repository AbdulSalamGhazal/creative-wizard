import { ALL_PLATFORMS, type PlatformKey } from "@/lib/palette";
import { shiftIso } from "@/lib/date-presets";
import { dayCount, prevPeriod } from "@/lib/period";
import { reconDelta, reconDeltaPct } from "@/lib/reconciliation";
import { isPlatformBucket, share, utmCoverage, type UtmBucketDay } from "@/lib/store-utms";
import { NO_SOURCE } from "@/store/sources";
import { UNMAPPED_CHANNEL, type ChannelDestination } from "@/store/channels";
import type { RangeBucket } from "@/lib/budget";

/**
 * Store → Attribution (2026-12-24, the Store list) — the pure half: how far a
 * platform's claimed orders can be believed. COUNTS ONLY, platform level only
 * (user decisions). Every figure is a component sum over the days it covers;
 * a ratio is always computed over the sums, never averaged.
 *
 * Three rules keep the score fair (list 3.8):
 *  · the last 7 days are left out — platforms are still adding claims there;
 *  · under 30 claimed orders there is no score;
 *  · a platform is read against its own past first, then against the others.
 */

/** Under this many claimed orders a platform has no score (3.8). */
export const SCORE_MIN_CLAIMED = 30;
/** The trailing days a platform is still adding claims to. */
export const SETTLING_DAYS = 7;
/** A week is flagged this far above the four weeks before it (3.13). */
export const NO_UTM_JUMP = 0.05;
/** App orders are flagged when a week falls at least this much… (3.15) */
export const APP_DROP = 0.2;
/** …and falls at least this much more than website orders did. */
export const APP_DROP_GAP = 0.1;
/** The weeks before that a flagged week is read against. */
const BASE_DAYS = 28;
/** A share or a change over fewer orders than this is noise, never a flag. */
const FLAG_MIN_ORDERS = 30;

export interface ClaimedDay {
  day: string;
  platform: PlatformKey;
  conversions: number;
}

export interface IsoRange {
  from: string;
  to: string;
}

/** Which store orders the platform score counts (3.10). */
export type OrdersScope = "all" | "website";

export function scopeDays(rows: readonly UtmBucketDay[], scope: OrdersScope): UtmBucketDay[] {
  return scope === "all" ? [...rows] : rows.filter((r) => r.channel === "website");
}

export function daysIn<T extends { day: string }>(rows: readonly T[], range: IsoRange): T[] {
  return rows.filter((r) => r.day >= range.from && r.day <= range.to);
}

/**
 * How far back the page's scans must reach: the same-length window before the
 * range, and the four weeks before its first full week.
 */
export function historyFrom(range: IsoRange): string {
  return shiftIso(range.from, -Math.max(dayCount(range.from, range.to), BASE_DAYS));
}

// ── The picture ──────────────────────────────────────────────────────────────

export interface AttributionPicture {
  /** Every store order. */
  orders: number;
  /** Orders the platforms say they brought. */
  claimed: number;
  /** Orders whose UTM names an ad platform. */
  adUtm: number;
  /** Orders with no UTM at all. */
  noUtm: number;
  /** Orders whose UTM is a known source that isn't an ad platform. */
  other: number;
  /** Orders whose UTM nobody has mapped. */
  unmapped: number;
  /** The most the ads can have brought: ad UTM + every order without a UTM (3.3). */
  ceiling: number;
  /** Claimed orders above that — claimed twice, or brought by another source. */
  overCeiling: number;
}

export function attributionPicture(
  daily: readonly UtmBucketDay[],
  claimed: readonly ClaimedDay[],
): AttributionPicture {
  const c = utmCoverage(daily);
  const claimedSum = claimed.reduce((a, r) => a + r.conversions, 0);
  const ceiling = c.ads + c.blank;
  return {
    orders: c.orders,
    claimed: claimedSum,
    adUtm: c.ads,
    noUtm: c.blank,
    other: c.other,
    unmapped: c.unmapped,
    ceiling,
    overCeiling: Math.max(0, claimedSum - ceiling),
  };
}

export interface PicturePoint extends AttributionPicture {
  key: string;
  label: string;
}

export function pictureSeries(
  daily: readonly UtmBucketDay[],
  claimed: readonly ClaimedDay[],
  buckets: readonly RangeBucket[],
): PicturePoint[] {
  return buckets.map((b) => {
    const r = { from: b.start, to: b.end };
    return { key: b.key, label: b.label, ...attributionPicture(daysIn(daily, r), daysIn(claimed, r)) };
  });
}

// ── Platform score ───────────────────────────────────────────────────────────

export type Horizons = Partial<Record<PlatformKey, string>>;

export function latestHorizon(horizons: Horizons): string | null {
  const days = Object.values(horizons).filter((d): d is string => Boolean(d));
  return days.length ? days.reduce((a, b) => (a > b ? a : b)) : null;
}

/**
 * The last day a platform's claims are final: a week before the newest ads
 * data — and never past that platform's own newest day, or the orders its UTMs
 * brought after its last upload would count against claims nobody has loaded.
 */
export function settledThrough(platform: PlatformKey, horizons: Horizons): string | null {
  const own = horizons[platform];
  const latest = latestHorizon(horizons);
  if (!own || !latest) return null;
  const settled = shiftIso(latest, -SETTLING_DAYS);
  return own < settled ? own : settled;
}

/** UTM orders per 100 claimed, or NULL under the floor. */
export function scoreOf(utm: number, claimed: number): number | null {
  return claimed >= SCORE_MIN_CLAIMED ? (utm / claimed) * 100 : null;
}

export interface PlatformScoreRow {
  platform: PlatformKey;
  /** Over the whole range. */
  claimed: number;
  utm: number;
  /** claimed − UTM orders (+ = claims more than its UTMs show). */
  delta: number;
  deltaPct: number | null;
  /** ESTIMATE: its UTM orders plus its part of the orders without a UTM (3.9). */
  estimate: number | null;
  /** UTM orders per 100 claimed, over the settled days only. */
  score: number | null;
  /** The two counts behind the score. */
  scoreUtm: number;
  scoreClaimed: number;
  /** The last day the score counts; NULL when the whole range is still settling. */
  scoreTo: string | null;
  /** The same platform's score over the window before, and the change in points. */
  before: number | null;
  change: number | null;
  /** The other platforms' score together, and the gap to it in points. */
  others: number | null;
  vsOthers: number | null;
}

function platformSums(
  daily: readonly UtmBucketDay[],
  claimed: readonly ClaimedDay[],
  platform: PlatformKey,
  range: IsoRange,
): { utm: number; claimed: number } {
  let utm = 0;
  let conv = 0;
  for (const d of daily) {
    if (d.bucket === platform && d.day >= range.from && d.day <= range.to) utm += d.orders;
  }
  for (const c of claimed) {
    if (c.platform === platform && c.day >= range.from && c.day <= range.to) conv += c.conversions;
  }
  return { utm, claimed: conv };
}

/**
 * One row per platform with data on either side in range, in house order.
 * `daily` and `claimed` carry the history before the range too (`historyFrom`).
 */
export function platformScores(
  daily: readonly UtmBucketDay[],
  claimed: readonly ClaimedDay[],
  range: IsoRange,
  horizons: Horizons,
): PlatformScoreRow[] {
  const cover = utmCoverage(daysIn(daily, range));
  const base = ALL_PLATFORMS.map((platform) => {
    const total = platformSums(daily, claimed, platform, range);
    const settled = settledThrough(platform, horizons);
    const to = settled === null || settled < range.from ? null : settled < range.to ? settled : range.to;
    const window = to === null ? null : { from: range.from, to };
    const now = window ? platformSums(daily, claimed, platform, window) : { utm: 0, claimed: 0 };
    const prev = window
      ? platformSums(daily, claimed, platform, prevPeriod(window.from, window.to))
      : { utm: 0, claimed: 0 };
    return { platform, total, to, now, before: scoreOf(prev.utm, prev.claimed) };
  }).filter((r) => r.total.utm > 0 || r.total.claimed > 0);

  return base.map((r) => {
    const score = scoreOf(r.now.utm, r.now.claimed);
    const rest = base.filter((x) => x.platform !== r.platform);
    const others = scoreOf(
      rest.reduce((a, x) => a + x.now.utm, 0),
      rest.reduce((a, x) => a + x.now.claimed, 0),
    );
    return {
      platform: r.platform,
      claimed: r.total.claimed,
      utm: r.total.utm,
      delta: reconDelta(r.total.utm, r.total.claimed),
      deltaPct: reconDeltaPct(r.total.utm, r.total.claimed),
      estimate:
        cover.ads > 0 ? Math.round(r.total.utm + cover.blank * (r.total.utm / cover.ads)) : null,
      score,
      scoreUtm: r.now.utm,
      scoreClaimed: r.now.claimed,
      scoreTo: r.to,
      before: r.before,
      change: score !== null && r.before !== null ? score - r.before : null,
      others,
      vsOthers: score !== null && others !== null ? score - others : null,
    };
  });
}

/** The totals row: component sums, the score over the platforms' settled sums. */
export function sumScores(rows: readonly PlatformScoreRow[]) {
  const sum = (pick: (r: PlatformScoreRow) => number) => rows.reduce((a, r) => a + pick(r), 0);
  const claimed = sum((r) => r.claimed);
  const utm = sum((r) => r.utm);
  return {
    claimed,
    utm,
    delta: reconDelta(utm, claimed),
    deltaPct: reconDeltaPct(utm, claimed),
    estimate: rows.some((r) => r.estimate !== null) ? sum((r) => r.estimate ?? 0) : null,
    score: scoreOf(
      sum((r) => r.scoreUtm),
      sum((r) => r.scoreClaimed),
    ),
  };
}

export interface ScorePoint {
  key: string;
  label: string;
  values: Record<string, number | null>;
}

/** The score per bucket — settled days only, and no point under the floor. */
export function scoreSeries(
  daily: readonly UtmBucketDay[],
  claimed: readonly ClaimedDay[],
  buckets: readonly RangeBucket[],
  platforms: readonly PlatformKey[],
  horizons: Horizons,
): ScorePoint[] {
  const settled = new Map(platforms.map((p) => [p, settledThrough(p, horizons)] as const));
  return buckets.map((b) => {
    const values: Record<string, number | null> = {};
    for (const p of platforms) {
      const last = settled.get(p) ?? null;
      const to = last === null || last < b.start ? null : last < b.end ? last : b.end;
      const s = to === null ? null : platformSums(daily, claimed, p, { from: b.start, to });
      values[p] = s === null ? null : scoreOf(s.utm, s.claimed);
    }
    return { key: b.key, label: b.label, values };
  });
}

// ── Orders without a UTM ─────────────────────────────────────────────────────

export interface NoUtmFigure {
  orders: number;
  noUtm: number;
  share: number | null;
}

/** Orders and the share without a UTM — for everything, or for one channel. */
export function noUtmFigure(
  daily: readonly UtmBucketDay[],
  range: IsoRange,
  channel?: ChannelDestination,
): NoUtmFigure {
  let orders = 0;
  let noUtm = 0;
  for (const d of daily) {
    if (d.day < range.from || d.day > range.to) continue;
    if (channel && d.channel !== channel) continue;
    orders += d.orders;
    if (d.bucket === NO_SOURCE) noUtm += d.orders;
  }
  return { orders, noUtm, share: share(noUtm, orders) };
}

export interface NoUtmPoint {
  key: string;
  label: string;
  all: NoUtmFigure;
  website: NoUtmFigure;
  application: NoUtmFigure;
}

export function noUtmSeries(
  daily: readonly UtmBucketDay[],
  buckets: readonly RangeBucket[],
): NoUtmPoint[] {
  return buckets.map((b) => {
    const r = { from: b.start, to: b.end };
    return {
      key: b.key,
      label: b.label,
      all: noUtmFigure(daily, r),
      website: noUtmFigure(daily, r, "website"),
      application: noUtmFigure(daily, r, "application"),
    };
  });
}

/** The full Sunday–Saturday weeks inside a range, oldest first. */
export function fullWeeksIn(range: IsoRange): IsoRange[] {
  const weekday = new Date(`${range.from}T00:00:00Z`).getUTCDay();
  const out: IsoRange[] = [];
  for (
    let start = weekday === 0 ? range.from : shiftIso(range.from, 7 - weekday);
    shiftIso(start, 6) <= range.to;
    start = shiftIso(start, 7)
  ) {
    out.push({ from: start, to: shiftIso(start, 6) });
  }
  return out;
}

const fourWeeksBefore = (week: IsoRange): IsoRange => ({
  from: shiftIso(week.from, -BASE_DAYS),
  to: shiftIso(week.from, -1),
});

export interface NoUtmJump extends IsoRange {
  share: number;
  before: number;
}

/** Weeks whose no-UTM share is 5 points or more above the four weeks before (3.13), newest first. */
export function noUtmJumps(daily: readonly UtmBucketDay[], range: IsoRange): NoUtmJump[] {
  const out: NoUtmJump[] = [];
  for (const week of fullWeeksIn(range)) {
    const now = noUtmFigure(daily, week);
    const base = noUtmFigure(daily, fourWeeksBefore(week));
    if (now.orders < FLAG_MIN_ORDERS || base.orders < FLAG_MIN_ORDERS) continue;
    // Rounded to a tenth of a point — the figure the reader sees decides.
    const points = Math.round((now.share! - base.share!) * 1000) / 1000;
    if (points >= NO_UTM_JUMP) out.push({ ...week, share: now.share!, before: base.share! });
  }
  return out.reverse();
}

export interface AppDrop extends IsoRange {
  /** Change against the average of the four weeks before, e.g. −0.31. */
  app: number;
  website: number;
}

/** Weeks where app orders fell clearly more than website orders (3.15), newest first. */
export function appDrops(daily: readonly UtmBucketDay[], range: IsoRange): AppDrop[] {
  const out: AppDrop[] = [];
  for (const week of fullWeeksIn(range)) {
    const base = fourWeeksBefore(week);
    const change = (channel: ChannelDestination): number | null => {
      const perWeek = noUtmFigure(daily, base, channel).orders / 4;
      return perWeek >= FLAG_MIN_ORDERS
        ? noUtmFigure(daily, week, channel).orders / perWeek - 1
        : null;
    };
    const app = change("application");
    const website = change("website");
    if (app === null || website === null) continue;
    if (app <= -APP_DROP && website - app >= APP_DROP_GAP) out.push({ ...week, app, website });
  }
  return out.reverse();
}

// ── The day table's rows ─────────────────────────────────────────────────────

export interface PlatformDay {
  day: string;
  storeByPlatform: Record<string, number>;
  claimedByPlatform: Record<string, number>;
  unattributed: number;
  storeOrders: number;
}

export interface ChannelDay {
  day: string;
  storeOrders: number;
  website: number;
  application: number;
  unmapped: number;
  claimed: number;
  /** Context only, never compared (SAR and USD). */
  revenue: number;
  spend: number;
}

/** One row per day EITHER side has data on, newest first, for both views. */
export function dayRows(
  daily: readonly UtmBucketDay[],
  claimed: ReadonlyArray<ClaimedDay & { spend: number }>,
): { byChannel: ChannelDay[]; byPlatform: PlatformDay[] } {
  const channels = new Map<string, ChannelDay>();
  const platforms = new Map<string, PlatformDay>();
  const at = (day: string) => {
    let c = channels.get(day);
    let p = platforms.get(day);
    if (!c || !p) {
      c = { day, storeOrders: 0, website: 0, application: 0, unmapped: 0, claimed: 0, revenue: 0, spend: 0 };
      p = { day, storeByPlatform: {}, claimedByPlatform: {}, unattributed: 0, storeOrders: 0 };
      channels.set(day, c);
      platforms.set(day, p);
    }
    return { c, p };
  };
  for (const d of daily) {
    const { c, p } = at(d.day);
    c.storeOrders += d.orders;
    p.storeOrders += d.orders;
    c.revenue += d.revenue;
    c[d.channel === UNMAPPED_CHANNEL ? "unmapped" : d.channel] += d.orders;
    if (isPlatformBucket(d.bucket)) {
      p.storeByPlatform[d.bucket] = (p.storeByPlatform[d.bucket] ?? 0) + d.orders;
    } else p.unattributed += d.orders;
  }
  for (const r of claimed) {
    const { c, p } = at(r.day);
    c.claimed += r.conversions;
    c.spend += r.spend;
    p.claimedByPlatform[r.platform] = (p.claimedByPlatform[r.platform] ?? 0) + r.conversions;
  }
  const newest = (a: { day: string }, b: { day: string }) => (a.day < b.day ? 1 : -1);
  return {
    byChannel: [...channels.values()].sort(newest),
    byPlatform: [...platforms.values()].sort(newest),
  };
}
