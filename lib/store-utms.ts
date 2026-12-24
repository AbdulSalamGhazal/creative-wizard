import {
  ALL_PLATFORMS,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
  type PlatformKey,
} from "@/lib/palette";
import { NO_SOURCE, OTHER_SOURCE, UNMAPPED_SOURCE } from "@/store/sources";
import type { ChannelDestination, UNMAPPED_CHANNEL } from "@/store/channels";
import { OTHER_VALUE, dimensionNoun, share } from "@/lib/store-insights";

/**
 * Where an order's UTM lands — the pure half (no React, no SQL): the bucket
 * vocabulary, the coverage sums, the half-vs-half trend, the spelling variant
 * finder and the sources that aren't ads. Read by Store → Attribution, whose
 * own math (the platform score, the flags) is `lib/store-attribution.ts`.
 */

// ── Buckets ──────────────────────────────────────────────────────────────────

/** Where an order's `utm_source` lands: a platform, or one of three "unknowns". */
export type UtmBucket =
  | PlatformKey
  | typeof OTHER_SOURCE
  | typeof UNMAPPED_SOURCE
  | typeof NO_SOURCE;

/** Display order: platforms as the house lists them, then the three unknowns. */
export const UTM_BUCKETS: readonly UtmBucket[] = [
  ...ALL_PLATFORMS,
  OTHER_SOURCE,
  UNMAPPED_SOURCE,
  NO_SOURCE,
];

export function isPlatformBucket(bucket: string): bucket is PlatformKey {
  return (ALL_PLATFORMS as readonly string[]).includes(bucket);
}

export function utmBucketLabel(bucket: UtmBucket): string {
  if (isPlatformBucket(bucket)) return PLATFORM_LABEL[bucket];
  if (bucket === OTHER_SOURCE) return "Other sources";
  if (bucket === UNMAPPED_SOURCE) return "Unmapped";
  return "No UTM";
}

/**
 * Chart fills. Platforms keep their house colours; the three unknowns are told
 * apart by weight — "Other sources" is a real answer (the darker neutral),
 * "Unmapped" is a fixable gap (the warn amber), "No UTM" is the lighter
 * neutral because it is the absence of an answer.
 */
export function utmBucketColor(bucket: UtmBucket): string {
  if (isPlatformBucket(bucket)) return PLATFORM_COLOR[bucket];
  if (bucket === OTHER_SOURCE) return "var(--ink-2)";
  if (bucket === UNMAPPED_SOURCE) return "var(--warn)";
  return "var(--ink-3)";
}

// ── Coverage ─────────────────────────────────────────────────────────────────

export interface UtmBucketDay {
  day: string;
  bucket: UtmBucket;
  /** Where it was bought: Website, Application, or a channel nobody mapped. */
  channel: ChannelDestination | typeof UNMAPPED_CHANNEL;
  orders: number;
  revenue: number;
}

export interface UtmCoverage {
  orders: number;
  revenue: number;
  /** Orders whose source maps to an ad platform (Σ of `byPlatform`). */
  ads: number;
  /** Orders whose source is explicitly "not an ad platform". */
  other: number;
  /** Orders with a source value nobody has mapped. */
  unmapped: number;
  /** Orders with no source at all. */
  blank: number;
  byPlatform: Record<PlatformKey, number>;
}

/**
 * Range totals from the per-day bucket rows — COMPONENT SUMS; every share on
 * the page is a part over these totals, never a mean of per-day shares.
 * `ads + other + unmapped + blank === orders` by construction.
 */
export function utmCoverage(rows: readonly UtmBucketDay[]): UtmCoverage {
  const byPlatform = Object.fromEntries(
    ALL_PLATFORMS.map((p) => [p, 0]),
  ) as Record<PlatformKey, number>;
  const c: UtmCoverage = {
    orders: 0,
    revenue: 0,
    ads: 0,
    other: 0,
    unmapped: 0,
    blank: 0,
    byPlatform,
  };
  for (const r of rows) {
    c.orders += r.orders;
    c.revenue += r.revenue;
    if (isPlatformBucket(r.bucket)) {
      c.ads += r.orders;
      byPlatform[r.bucket] += r.orders;
    } else if (r.bucket === OTHER_SOURCE) c.other += r.orders;
    else if (r.bucket === UNMAPPED_SOURCE) c.unmapped += r.orders;
    else c.blank += r.orders;
  }
  return c;
}

export { share };

// ── Sources ──────────────────────────────────────────────────────────────────

export interface UtmSourceRow {
  /** The raw `utm_source`, or NULL for the blank bucket. */
  value: string | null;
  bucket: UtmBucket;
  orders: number;
  revenue: number;
  /** Orders whose channel maps to Website. */
  website: number;
  /** Orders whose channel maps to Application. */
  application: number;
}

/** A source row's channel split — counts, and shares of counts or of SAR. */
export interface ChannelSplit {
  website: number;
  application: number;
  /** Orders whose channel maps to neither (Reconciliation's Unmapped). */
  unmappedChannel: number;
  /** App orders ÷ the row's orders. */
  appShare: number | null;
  /** The row's revenue ÷ the range's (store SAR over store SAR). */
  revenueShare: number | null;
}

export function channelSplit(
  r: { orders: number; revenue: number; website: number; application: number },
  totalRevenue: number,
): ChannelSplit {
  return {
    website: r.website,
    application: r.application,
    unmappedChannel: Math.max(0, r.orders - r.website - r.application),
    appShare: share(r.application, r.orders),
    revenueShare: share(r.revenue, totalRevenue),
  };
}

export interface FoldedSourceRow extends Omit<UtmSourceRow, "bucket"> {
  /** NULL on the "Other" fold — it stands for values in several buckets. */
  bucket: UtmBucket | null;
  /** How many values this row stands for — > 1 only for the fold. */
  foldedCount: number;
}

export { OTHER_VALUE };

/**
 * Top-N sources by orders with the tail folded into ONE "Other" row — the
 * Insights fold, carrying the channel split too. Other is the RANGE total
 * minus what is shown (the query caps groups, so the returned tail alone can
 * under-count), which keeps every column summing to the range by construction.
 */
export function foldSources(
  rows: readonly UtmSourceRow[],
  limit: number,
  range: { orders: number; revenue: number; website: number; application: number; values: number },
): FoldedSourceRow[] {
  const byOrders = [...rows].sort((a, b) => b.orders - a.orders || b.revenue - a.revenue);
  const values = Math.max(range.values, byOrders.length);
  if (values <= limit) return byOrders.map((r) => ({ ...r, foldedCount: 1 }));
  const head = byOrders.slice(0, limit).map((r): FoldedSourceRow => ({ ...r, foldedCount: 1 }));
  const sum = (pick: (r: UtmSourceRow) => number) =>
    head.reduce((a, r) => a + pick(r as UtmSourceRow), 0);
  return [
    ...head,
    {
      value: OTHER_VALUE,
      bucket: null,
      orders: Math.max(0, range.orders - sum((r) => r.orders)),
      revenue: Math.max(0, Math.round((range.revenue - sum((r) => r.revenue)) * 100) / 100),
      website: Math.max(0, range.website - sum((r) => r.website)),
      application: Math.max(0, range.application - sum((r) => r.application)),
      foldedCount: values - head.length,
    },
  ];
}

// ── Half-vs-half trend ───────────────────────────────────────────────────────

export interface HalfTrend {
  /** Orders per day in the first half of the range. */
  firstPerDay: number;
  /** Orders per day in the second half. */
  secondPerDay: number;
  /** (second − first) / first, per day — NULL when the first half had none. */
  pct: number | null;
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
const plusDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/**
 * Did this series grow or shrink INSIDE the range? The range is cut at its
 * midpoint and the two halves are compared PER DAY, so an odd day count (and
 * the longer second half it gives) can't manufacture a trend. The page
 * measures only the selected range — there is still no period comparison
 * against an earlier window, the Store module's standing decision.
 */
export function halfSplitTrend(
  daily: ReadonlyArray<{ day: string; orders: number }>,
  range: { from: string; to: string },
): HalfTrend {
  const days = Math.max(1, daysBetween(range.from, range.to));
  const firstDays = Math.max(1, Math.floor(days / 2));
  const secondDays = Math.max(1, days - firstDays);
  const mid = plusDays(range.from, firstDays); // first day of the second half
  let first = 0;
  let second = 0;
  for (const d of daily) {
    if (d.day < range.from || d.day > range.to) continue;
    if (d.day < mid) first += d.orders;
    else second += d.orders;
  }
  const firstPerDay = first / firstDays;
  const secondPerDay = second / secondDays;
  return {
    firstPerDay,
    secondPerDay,
    // One day has no second half: `mid` is the day AFTER the range, so the
    // "second half" was always empty and read −100% (2026-10-31).
    pct: days >= 2 && firstPerDay > 0 ? (secondPerDay - firstPerDay) / firstPerDay : null,
  };
}

// ── Spelling variants ────────────────────────────────────────────────────────

export interface SourceValue {
  value: string;
  orders: number;
  bucket: UtmBucket;
}

export interface SourceVariantGroup {
  /** The normalized form the members share. */
  key: string;
  members: SourceValue[];
  orders: number;
  /** Every member lands in the same bucket — the variants are at least consistent. */
  sameBucket: boolean;
}

/**
 * The normalized form of a source value: case, spaces and punctuation folded
 * away (`Instagram`, `instagram`, `insta-gram ` → `instagram`). Letters and
 * digits in any script survive, so Arabic values group too.
 */
export function normalizeSourceValue(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Values that differ only in case, spacing or punctuation — the tagging
 * mistakes that silently split one source into several rows. Groups of two
 * or more, largest first. `sameBucket` says whether the split is already
 * harmless (all mapped to the same place) or is also an attribution gap.
 */
export function sourceVariants(values: readonly SourceValue[]): SourceVariantGroup[] {
  const groups = new Map<string, SourceValue[]>();
  for (const v of values) {
    const key = normalizeSourceValue(v.value);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(v);
    else groups.set(key, [v]);
  }
  const out: SourceVariantGroup[] = [];
  for (const [key, members] of groups) {
    if (members.length < 2) continue;
    const sorted = [...members].sort((a, b) => b.orders - a.orders);
    out.push({
      key,
      members: sorted,
      orders: sorted.reduce((a, m) => a + m.orders, 0),
      sameBucket: sorted.every((m) => m.bucket === sorted[0]!.bucket),
    });
  }
  return out.sort((a, b) => b.orders - a.orders);
}

// ── Values ──────────────────────────────────────────────────────────────────

/** Per-day series are fetched for the top N sources only; the rest fold into "Other". */
export const TOP_SOURCE_SERIES = 40;

/** A raw value's key in the series maps; the blank bucket has one too. */
export function sourceKey(value: string | null): string {
  return value ?? NO_SOURCE;
}

/** How a source reads: its raw value, or the blank bucket named from the field's label. */
export function sourceLabel(value: string | null, fieldLabel: string): string {
  return value === null ? `No ${dimensionNoun(fieldLabel)}` : value;
}

// ── Sources that aren't ads ──────────────────────────────────────────────────

export interface NonAdSource {
  /** The spelling most of its orders carry. */
  label: string;
  orders: number;
  revenue: number;
  /** How many spellings were counted together. */
  spellings: number;
}

/**
 * What the brand earns without ads (list 3.26): the sources mapped to "Not an
 * ad platform", spellings of one word counted together, largest first.
 */
export function nonAdSources(rows: readonly UtmSourceRow[]): NonAdSource[] {
  const groups = new Map<string, NonAdSource & { top: number }>();
  for (const r of rows) {
    if (r.bucket !== OTHER_SOURCE || r.value === null) continue;
    const key = normalizeSourceValue(r.value) || r.value;
    const g = groups.get(key);
    if (!g) {
      groups.set(key, { label: r.value, orders: r.orders, revenue: r.revenue, spellings: 1, top: r.orders });
      continue;
    }
    g.orders += r.orders;
    g.revenue += r.revenue;
    g.spellings += 1;
    if (r.orders > g.top) {
      g.top = r.orders;
      g.label = r.value;
    }
  }
  return [...groups.values()]
    .map(({ label, orders, revenue, spellings }) => ({ label, orders, revenue, spellings }))
    .sort((a, b) => b.orders - a.orders);
}
