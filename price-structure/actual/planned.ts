import type { OfferResult } from "../engine/evaluate";
import { computePlan, planExtraPerDay, planOf, planSells, type ExtraDay } from "../engine/plan";
import type { Product, VersionData } from "../engine/types";
import { bracketOf, bucketOf, normalizeName, type BucketKey } from "./buckets";

/**
 * What was PLANNED over a range (2026-12-25): each day against the setup that
 * was live that day (or every day against one setup), summed. A plan is flat,
 * its day the same on every date, so days sharing a setup are worked out once.
 *
 * Setups differ by day, products too: a planned product is the CURRENT
 * setup's by id, else by the Store product it was picked from, else by name;
 * one the current setup no longer has keeps its own row.
 */

export interface PlanSide {
  /** Placed orders; what a plan's "other products" bring has none. */
  placed: number;
  delivered: number;
  netRevenue: number;
  cogs: number;
  adSpend: number;
  extraCosts: number;
  cml: number;
}
export const noSide = (): PlanSide => ({ placed: 0, delivered: 0, netRevenue: 0, cogs: 0, adSpend: 0, extraCosts: 0, cml: 0 });

/** A Pricing product × how it sells: the plan's economics there, summed over the days. */
export interface PlanCell {
  productId: string;
  bucket: BucketKey;
  placed: number;
  delivered: number;
  /** Net revenue and COGS of the delivered ones. */
  netRevenue: number;
  cogs: number;
  adSpend: number;
}

/** One day's plan, as its chart draws it: shares of net revenue. */
export interface PlannedDay {
  netRevenue: number;
  cml: number;
  cogs: number;
  adSpend: number;
  extraCosts: number;
  placed: number;
  byProduct: Record<string, { netRevenue: number; cml: number }>;
}

export interface Planned {
  days: number;
  total: PlanSide;
  /** The CML of what the plan expects besides its products. */
  otherCml: number;
  /** The net revenue of the same: it has no orders. */
  otherNetRevenue: number;
  /** Every planned product: the current setup's, plus any it no longer has. */
  products: Product[];
  cells: PlanCell[];
  byDay: Map<string, PlannedDay>;
}

/** The bucket a plan offer reads into: its units, else its discount from the Pricing list price. */
export function offerBucket(e: OfferResult): BucketKey {
  return bucketOf(e.units, bracketOf(e.discount));
}

/** `null` when no day has a plan that sells anything. */
export function plannedOver(
  days: ReadonlyArray<{ day: string; data: VersionData }>,
  current: VersionData,
  extras: readonly ExtraDay[] = [],
): Planned | null {
  const total = noSide();
  const products = [...current.products];
  const cells = new Map<string, PlanCell>();
  const byDay: Planned["byDay"] = new Map();
  let otherCml = 0;
  let otherNetRevenue = 0;
  let sells = false;

  const sameProduct = (p: Product): Product => {
    const found =
      products.find((x) => x.id === p.id) ??
      (p.storeProductId ? products.find((x) => x.storeProductId === p.storeProductId) : undefined) ??
      products.find((x) => normalizeName(x.name) === normalizeName(p.name));
    if (found) return found;
    products.push(p);
    return p;
  };

  const perDay = new Map<VersionData, { r: ReturnType<typeof computePlan>; day: PlannedDay } | null>();
  for (const { day, data } of days) {
    let one = perDay.get(data);
    if (one === undefined) {
      const plan = planOf(data);
      // The brand's settings are the brand's on every day: an old setup is read at today's rates.
      const r = plan ? computePlan(plan, data.products, current.settings, planExtraPerDay(plan, extras)) : null;
      if (!r || !planSells(r)) one = null;
      else {
        const byProduct: PlannedDay["byProduct"] = {};
        for (const l of r.lines) {
          if (!(l.orders > 0)) continue;
          const id = sameProduct(l.product).id;
          const delivered = l.orders * l.r.deliveryRate;
          const p = (byProduct[id] ??= { netRevenue: 0, cml: 0 });
          p.netRevenue += delivered * l.r.netRevenue;
          p.cml += delivered * (l.r.netRevenue - l.r.cogs) - l.orders * l.r.adSpend;
        }
        one = {
          r,
          day: { netRevenue: r.total.netRevenue, cml: r.total.profit, cogs: r.total.cogs, adSpend: r.total.adSpend, extraCosts: r.extra, placed: r.offers.orders, byProduct },
        };
      }
      perDay.set(data, one);
    }
    if (!one) continue;
    sells = true;
    const { r } = one;
    byDay.set(day, one.day);
    total.placed += r.offers.orders;
    total.delivered += r.offers.delivered;
    total.netRevenue += r.total.netRevenue;
    total.cogs += r.total.cogs;
    total.adSpend += r.total.adSpend;
    total.extraCosts += r.extra;
    total.cml += r.total.profit;
    otherCml += r.other.cml;
    otherNetRevenue += r.other.netRevenue;
    for (const l of r.lines) {
      if (!(l.orders > 0)) continue;
      const productId = sameProduct(l.product).id;
      const bucket = offerBucket(l.r);
      const key = `${productId}\u0001${bucket}`;
      const c = cells.get(key) ?? { productId, bucket, placed: 0, delivered: 0, netRevenue: 0, cogs: 0, adSpend: 0 };
      const delivered = l.orders * l.r.deliveryRate;
      c.placed += l.orders;
      c.delivered += delivered;
      c.netRevenue += delivered * l.r.netRevenue;
      c.cogs += delivered * l.r.cogs;
      c.adSpend += l.orders * l.r.adSpend;
      cells.set(key, c);
    }
  }
  return sells ? { days: days.length, total, otherCml, otherNetRevenue, products, cells: [...cells.values()], byDay } : null;
}

/** A period a setup was live: from its first day; the next one's start ends it. */
export interface LivePeriod {
  /** The Riyadh day it went live. */
  from: string;
  name: string;
  data: VersionData;
}

/**
 * The setup live on each day: the LAST one that started by the end of it. A
 * day before the first record is held to the first setup there is.
 */
export function setupByDay(days: readonly string[], periods: readonly LivePeriod[]): Array<{ day: string; name: string; data: VersionData }> {
  const sorted = [...periods].sort((a, b) => a.from.localeCompare(b.from));
  if (sorted.length === 0) return [];
  return days.map((day) => {
    let live = sorted[0]!;
    for (const p of sorted) if (p.from <= day) live = p;
    return { day, name: live.name, data: live.data };
  });
}
