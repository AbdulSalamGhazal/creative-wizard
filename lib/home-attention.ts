import { isoDaysBetween, platformSeriesKey, type PlatformCoverage } from "@/lib/budget";
import type { RangeModel } from "@/lib/budget-range";
import { shiftIso } from "@/lib/date-presets";
import { pathGate, passes } from "@/lib/page-gates";
import type { Permission } from "@/lib/permissions";

/**
 * WHAT NEEDS ACTION NOW (2026-12-25, Admin list 4.11–4.16 and 6.9–6.11): the
 * ONE set of rules behind Home's list and the four alerts, so a notification
 * and the page it opens can't disagree. Pure: `db/queries/home.ts` reads the
 * facts, the page, the notification and the MCP each phrase an item.
 *
 * Always about now (this month), whatever dates the page shows.
 */

/** Ads: this many full days without an upload. */
export const ADS_MISSING_DAYS = 2;
/** Spend this far off the plan to date. */
export const OFF_PLAN = 0.1;
/** …once this many of the month's days are uploaded: two days say little about a month. */
export const OFF_PLAN_MIN_DAYS = 3;
/** A platform's share of ad spend this far from its planned share. */
export const SHARE_GAP = 0.1;
/** Orders: never sooner than this, or than this much longer than the longest quiet spell. */
export const ORDERS_MIN_HOURS = 12;
export const ORDERS_GAP_FACTOR = 1.5;
/** …and only for a store with this many orders to learn from. */
export const ORDERS_MIN_COUNT = 10;
/** The most Home lists. */
export const HOME_MAX = 5;

/** The store's recent rhythm; null for a brand with no Salla link. */
export interface OrderRhythm {
  /** ISO moment of the newest order. */
  lastAt: string;
  /** Orders in the 30 days before it. */
  count: number;
  /** The longest wait between two of them, in hours. */
  longestGapHours: number;
}

export interface HomeFacts {
  today: string;
  /** ISO moment. */
  now: string;
  /** This whole month, from `buildRangeModel`; null when nobody asked for it. */
  month: RangeModel | null;
  coverage: PlatformCoverage;
  /** Platforms with spend in the last 7 days. */
  recentPlatforms: readonly string[];
  orders: OrderRhythm | null;
  /** Products sold this month with no cost, by name; empty when CML isn't held back by one. */
  uncosted: readonly string[];
  /** This month's CML against the live setup's CML % target A. */
  cml: { pct: number; target: number } | null;
  /** Active creatives Fatigue calls fatigued, worst first. */
  tired: ReadonlyArray<{ name: string; platform: string }>;
}

export type HomeItem =
  | { kind: "orders"; lastAt: string; hours: number }
  | { kind: "ads"; platforms: Array<{ platform: string; lastDay: string | null }> }
  | { kind: "cost"; products: string[] }
  | { kind: "off_plan"; month: string; deviation: number; delta: number }
  | { kind: "cml"; pct: number; target: number }
  | { kind: "share"; platforms: Array<{ platform: string; actual: number; plan: number }> }
  | { kind: "tired"; creatives: Array<{ name: string; platform: string }> };
export type HomeItemKind = HomeItem["kind"];

/** The page that settles each: also whose access decides who sees it. */
export const HOME_ITEM_HREF: Record<HomeItemKind, string> = {
  orders: "/store/orders",
  ads: "/uploads",
  cost: "/store/products",
  off_plan: "/budget",
  cml: "/price-structure/results",
  share: "/budget",
  tired: "/trends/fatigue",
};

/** How long this store can be quiet before it is worth saying. */
export function quietHoursAllowed(rhythm: OrderRhythm): number {
  return Math.max(ORDERS_MIN_HOURS, rhythm.longestGapHours * ORDERS_GAP_FACTOR);
}

function ordersStopped({ orders, now }: HomeFacts): HomeItem | null {
  if (!orders || orders.count < ORDERS_MIN_COUNT) return null;
  const hours = (Date.parse(now) - Date.parse(orders.lastAt)) / 3_600_000;
  return hours > quietHoursAllowed(orders) ? { kind: "orders", lastAt: orders.lastAt, hours: Math.floor(hours) } : null;
}

/**
 * Platforms with none of the last two full days uploaded: one that spent in
 * the last week, or that the plan gives money on a missing day. A platform
 * nobody runs any more is not missing.
 */
function adsMissing({ month, coverage, recentPlatforms, today }: HomeFacts): HomeItem | null {
  const missing = Array.from({ length: ADS_MISSING_DAYS }, (_, i) => shiftIso(today, -1 - i));
  const oldest = missing[missing.length - 1]!;
  const planned = (platform: string) =>
    missing.some((d) => (month?.planSpendPerDay.get(platformSeriesKey(platform))?.get(d) ?? 0) > 0);
  const platforms = [...new Set([...recentPlatforms, ...(month?.platformKeys ?? [])])]
    .filter((p) => (coverage[p] ?? "") < oldest && (recentPlatforms.includes(p) || planned(p)))
    .map((platform) => ({ platform, lastDay: coverage[platform] ?? null }))
    .sort((a, b) => (a.lastDay ?? "").localeCompare(b.lastDay ?? "") || a.platform.localeCompare(b.platform));
  return platforms.length > 0 ? { kind: "ads", platforms } : null;
}

/** The month's spend as Budget judges it, once there is enough of it to judge. */
function judgeable(month: RangeModel | null): month is RangeModel {
  if (!month?.spendThrough) return false;
  const { spend } = month.card;
  return (
    spend.state === "live" &&
    spend.unplanned.months === 0 &&
    isoDaysBetween(month.from, month.spendThrough).length >= OFF_PLAN_MIN_DAYS
  );
}

function offPlan({ month }: HomeFacts): HomeItem | null {
  if (!judgeable(month)) return null;
  const { deviation, delta } = month.card.spend.bar;
  if (deviation === null || Math.abs(deviation) <= OFF_PLAN) return null;
  return { kind: "off_plan", month: month.from.slice(0, 7), deviation, delta };
}

/** Where the ad money went against where the plan puts it, each platform through its own last day. */
function farShare({ month }: HomeFacts): HomeItem | null {
  if (!judgeable(month)) return null;
  const rows = month.board.platforms;
  const actual = rows.reduce((s, r) => s + r.actual, 0);
  const plan = rows.reduce((s, r) => s + r.planToDate, 0);
  if (actual <= 0 || plan <= 0) return null;
  const platforms = rows
    .map((r) => ({ platform: r.key as string, actual: r.actual / actual, plan: r.planToDate / plan }))
    .filter((r) => Math.abs(r.actual - r.plan) >= SHARE_GAP)
    .sort((a, b) => Math.abs(b.actual - b.plan) - Math.abs(a.actual - a.plan));
  return platforms.length > 0 ? { kind: "share", platforms } : null;
}

/** Everything true now, most important first: data that stopped, then money, then ads. */
export function homeItems(facts: HomeFacts): HomeItem[] {
  return [
    ordersStopped(facts),
    adsMissing(facts),
    facts.uncosted.length > 0 ? ({ kind: "cost", products: [...new Set(facts.uncosted)] } as const) : null,
    offPlan(facts),
    facts.cml && facts.cml.pct < facts.cml.target ? ({ kind: "cml", ...facts.cml } as const) : null,
    farShare(facts),
    facts.tired.length > 0 ? ({ kind: "tired", creatives: [...facts.tired] } as const) : null,
  ].filter((i): i is HomeItem => i !== null);
}

/** What a holder of `has` is shown: only what they could open and settle. */
export function visibleHomeItems(items: readonly HomeItem[], has: (p: Permission) => boolean): HomeItem[] {
  return items.filter((i) => passes(pathGate(HOME_ITEM_HREF[i.kind]), has)).slice(0, HOME_MAX);
}

/** Which facts to read; the rest stay unread. */
export interface HomeFactsWanted {
  orders: boolean;
  /** The month's plan and pace, and the uploads. */
  budget: boolean;
  results: boolean;
  /** Only for the active brand. */
  tired: boolean;
}

/** What a holder of `has` could be shown, so nothing else is read; null = none of it. */
export function factsWanted(has: (p: Permission) => boolean): HomeFactsWanted | null {
  const open = (kind: HomeItemKind) => passes(pathGate(HOME_ITEM_HREF[kind]), has);
  const want = {
    orders: open("orders"),
    budget: open("ads") || open("off_plan"),
    results: open("cost") || open("cml"),
    tired: open("tired"),
  };
  return Object.values(want).some(Boolean) ? want : null;
}
