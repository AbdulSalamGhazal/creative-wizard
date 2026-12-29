import type { AdShareMode } from "@/lib/enums";
import type { ExtraDay } from "../engine/plan";
import type { VersionData } from "../engine/types";
import type { BucketKey } from "./buckets";
import {
  computeActual,
  dailyCml,
  daysWithoutAds,
  eachDay,
  marginOf,
  withoutDays,
  type ActualResult,
  type BridgeStep,
  type Margin,
  type OpenDay,
} from "./engine";
import type { ActualFacts } from "./facts";
import { salesMix, type MixMeasure, type SalesMix } from "./mix";
import { plannedOver, setupByDay, type LivePeriod, type Planned } from "./planned";

/**
 * Pricing · Results (2026-12-25; was CML and Plan · vs actual): everything the
 * page and the MCP show for one range, worked out in one place. Pure.
 *
 * Orders and net revenue count every day. CML and every share of revenue
 * leave out the days whose ads aren't uploaded, and the plan beside them
 * leaves out the same days, so a missing upload never reads as a good day.
 */

/** What the range is held to: each day's own live setup, or today's on every day. */
export const PLAN_AGAINST = ["then", "now"] as const;
export type PlanAgainst = (typeof PLAN_AGAINST)[number];

export interface Figure {
  value: number | null;
  plan: number | null;
  /** The equal period just before. */
  prev: number | null;
}

export interface ResultDay {
  day: string;
  orders: number;
  netRevenue: number;
  cogs: number;
  adSpend: number;
  extraCosts: number;
  cml: number;
  /** False when a unit sold that day has no cost. */
  complete: boolean;
  adsUploaded: boolean;
  /** By `ProductResult.key`. */
  byProduct: Record<string, { netRevenue: number; cogs: number; adSpend: number; cml: number }>;
  /** The day's plan: the whole of it, and each product's (same keys). */
  plan: { netRevenue: number; cml: number; byProduct: Record<string, { netRevenue: number; cml: number }> } | null;
}

export interface ProductResult {
  key: string;
  name: string;
  /** What it is on Store → Products: its SKU, how many, or that no product holds it. */
  sub: string;
  colorSlot: number | null;
  orders: number;
  revenue: number;
  /** Null when nothing is planned for it. */
  planOrders: number | null;
  planRevenue: number | null;
  /** SAR, over the days with ads. */
  cml: number;
  margin: Margin;
  planMargin: Margin | null;
  /** How it sold; `planShare` null when nothing is planned for it. */
  buckets: Array<{ key: BucketKey; label: string; orders: number; share: number; planShare: number | null }>;
}

/** Money no product holds. */
export interface OtherResult {
  key: string;
  kind: "fees" | "noProducts" | "ads" | "extra";
  name: string;
  revenue: number | null;
  cml: number;
}

export interface ResultsModel {
  from: string;
  to: string;
  hasData: boolean;
  /** Every day of the range that has come. */
  days: ResultDay[];
  against: PlanAgainst;
  /** The setups the plan came from, in order; empty when nothing was planned. */
  setups: Array<{ name: string; from: string; to: string }>;
  adShareMode: AdShareMode;
  /** CML can't be told: units with no cost, or orders with no products. */
  withheld: { units: number; products: string[]; ordersWithoutProducts: number } | null;
  missingAds: string[];
  figures: Record<"netRevenue" | "orders" | "cml" | "cmlPct" | "cogsPct" | "adPct" | "extraPct", Figure>;
  adSpendUsd: number;
  products: ProductResult[];
  others: OtherResult[];
  /**
   * The planned product whose CML is the furthest BELOW its plan in SAR, over
   * the days with ads; null when CML is withheld or none is below.
   */
  needsAdjusting: { key: string; name: string; gap: number } | null;
  /** Products sold that the plan gives no orders. */
  notInPlan: string[];
  /** Each product's share of what sold, beside the plan's share, in orders and in net revenue. */
  mix: Record<MixMeasure, SalesMix>;
  /** Over the days with ads. */
  bridge: BridgeStep[] | null;
  bridgeUnavailable: ActualResult["bridgeUnavailable"];
  /** Only told here: the store's total down to net revenue, and the open orders. */
  store: Pick<ActualResult, "storeTotalInclVat" | "vat" | "lostNet" | "openFailNet" | "uploadedFailNet" | "netRevenue" | "fees" | "counts" | "deliveryRate" | "open" | "openExpectedNet" | "uploadedExpectedNet"> & {
    openTotal: Omit<OpenDay, "day">;
  };
}

export interface ResultsInput {
  facts: ActualFacts;
  /** The equal period just before. */
  prev: ActualFacts;
  /** The live setup as it stands: what a store product is matched against. */
  live: VersionData;
  liveName: string;
  periods: readonly LivePeriod[];
  against: PlanAgainst;
  /** Budget's planned extra costs, wide enough for every plan's own dates. */
  extras: readonly ExtraDay[];
  /** The Riyadh day it is. */
  today: string;
}

export function buildResults(input: ResultsInput): ResultsModel {
  return results(input).model;
}

/** The model, and the two engine results it was read from (for the MCP's detail). */
export function results({ facts, prev, live, liveName, periods, against, extras, today }: ResultsInput): {
  model: ResultsModel;
  all: ActualResult;
  covered: ActualResult;
  planned: Planned | null;
} {
  const dates = eachDay(facts.from, facts.to).filter((d) => d <= today);
  const byDay = against === "then" ? setupByDay(dates, periods) : [];
  const setups = byDay.length > 0 ? byDay : dates.map((day) => ({ day, name: liveName, data: live }));

  // No spend in the whole range, though the brand advertised just before: not uploaded yet, on every day.
  const none = facts.adSpend.length === 0 && prev.adSpend.length > 0;
  const missing = (none ? dates : daysWithoutAds(facts)).filter((d) => d <= today);
  const skip = new Set(missing);

  const planned = plannedOver(setups, live, extras);
  const all = computeActual(facts, live, planned);
  const plannedCovered = missing.length > 0 ? plannedOver(setups.filter((s) => !skip.has(s.day)), live, extras) : planned;
  const covered = missing.length > 0 ? computeActual(withoutDays(facts, missing), live, plannedCovered) : all;

  const prevAll = computeActual(prev, live, null);
  const prevMissing = daysWithoutAds(prev);
  const prevCovered = prevMissing.length > 0 ? computeActual(withoutDays(prev, prevMissing), live, null) : prevAll;
  const hadBefore = prev.orders.length > 0;
  // Compared only when it was as fully known as this one.
  const prevKnown = hadBefore && prevAll.complete && (prev.adSpend.length > 0 || facts.adSpend.length === 0);

  const withheld = all.complete && covered.complete
    ? null
    : { units: all.uncostedUnits, products: all.uncostedProducts, ordersWithoutProducts: all.ordersWithoutProducts };
  const known = withheld === null && !(missing.length > 0 && missing.length === dates.length);

  const p = plannedCovered?.total ?? null;
  const share = (x: number | undefined) => (p && p.netRevenue > 0 && x !== undefined ? x / p.netRevenue : null);
  const figure = (value: number | null, plan: number | null | undefined, before: number | null): Figure => ({ value, plan: plan ?? null, prev: before });

  // ── Products: a planned one gathers every store product that counts toward it ──
  const coveredCompare = new Map(covered.planCompare.map((c) => [c.id, c]));
  const coveredRow = new Map(covered.products.map((x) => [x.key, x]));
  const rowOf = new Map(all.products.map((x) => [x.key, x]));
  const keyOf = new Map<string, string>();
  const products: ProductResult[] = all.planCompare.map((c) => {
    for (const s of c.storeProducts) keyOf.set(s.key, c.id);
    const cc = coveredCompare.get(c.id);
    const one = c.storeProducts.length === 1 ? c.storeProducts[0]! : null;
    const inPlan = c.plan.placed > 0;
    return {
      key: c.id,
      name: one?.name ?? c.name,
      sub: one ? skuText(rowOf.get(one.key)?.skus ?? []) : c.storeProducts.length > 1 ? `${c.storeProducts.length} products` : "Nothing sold",
      colorSlot: c.colorSlot,
      orders: c.actual.placed,
      revenue: c.actual.netRevenue,
      planOrders: inPlan ? c.plan.placed : null,
      planRevenue: inPlan ? c.plan.netRevenue : null,
      cml: cc?.actual.cml ?? 0,
      margin: cc ? marginOf(cc.actual.netRevenue, cc.actual.cogs, cc.actual.adSpend, cc.actual.cml) : marginOf(0, 0, 0, 0),
      planMargin: inPlan ? marginOf(c.plan.netRevenue, c.plan.cogs, c.plan.adSpend, c.plan.cml) : null,
      buckets: c.buckets.map((b) => ({ key: b.key, label: b.label, orders: b.actualPlaced, share: b.actualShare, planShare: inPlan ? b.planShare : null })),
    };
  });
  for (const x of all.products) {
    if (keyOf.has(x.key)) continue;
    const c = coveredRow.get(x.key);
    keyOf.set(x.key, x.key);
    products.push({
      key: x.key,
      name: x.name,
      sub: x.unassigned ? `${skuText(x.skus)} · no product` : skuText(x.skus),
      colorSlot: x.planProduct?.colorSlot ?? null,
      orders: x.placed,
      revenue: x.revenue,
      planOrders: null,
      planRevenue: null,
      cml: c?.cml ?? 0,
      margin: c?.margin ?? marginOf(0, 0, 0, 0),
      planMargin: null,
      buckets: x.buckets.map((b) => ({ key: b.key, label: b.label, orders: b.placed, share: b.share, planShare: null })),
    });
  }
  products.sort((a, b) => b.revenue - a.revenue || (b.planRevenue ?? 0) - (a.planRevenue ?? 0));

  // In riyals, not points: a small product far off its CML % matters less.
  let needsAdjusting: ResultsModel["needsAdjusting"] = null;
  for (const x of known ? products : []) {
    const c = coveredCompare.get(x.key);
    if (!c || c.plan.placed <= 0) continue;
    const gap = c.actual.cml - c.plan.cml;
    if (Math.round(gap) < Math.round(needsAdjusting?.gap ?? 0)) needsAdjusting = { key: x.key, name: x.name, gap };
  }

  const others: OtherResult[] = [];
  if (all.fees !== 0) others.push({ key: "fees", kind: "fees", name: "Shipping and COD fees", revenue: all.fees, cml: covered.fees });
  if (all.withoutProductsNet !== 0) {
    others.push({ key: "noproducts", kind: "noProducts", name: "Orders without products", revenue: all.withoutProductsNet, cml: covered.withoutProductsNet });
  }
  for (const a of covered.adsNotTied) {
    others.push({ key: `ads:${a.productId}`, kind: "ads", name: `Ads for ${a.productName}`, revenue: null, cml: -a.spend });
  }
  for (const c of covered.extraCostRows) others.push({ key: `extra:${c.id}`, kind: "extra", name: c.name, revenue: null, cml: -c.spend });

  const days: ResultDay[] = dailyCml(facts, live, all)
    .filter((d) => d.day <= today)
    .map((d) => {
      const byProduct: ResultDay["byProduct"] = {};
      for (const [key, v] of Object.entries(d.byProduct)) {
        const at = (byProduct[keyOf.get(key) ?? key] ??= { netRevenue: 0, cogs: 0, adSpend: 0, cml: 0 });
        at.netRevenue += v.netRevenue;
        at.cogs += v.cogs;
        at.adSpend += v.adSpend;
        at.cml += v.cml;
      }
      const pd = planned?.byDay.get(d.day);
      return {
        day: d.day,
        orders: d.placed,
        netRevenue: d.netRevenue,
        cogs: d.cogs,
        adSpend: d.adSpend,
        extraCosts: d.extraCosts,
        cml: d.cml,
        complete: d.complete,
        adsUploaded: !skip.has(d.day),
        byProduct,
        plan: pd ? { netRevenue: pd.netRevenue, cml: pd.cml, byProduct: pd.byProduct } : null,
      };
    });

  const model: ResultsModel = {
    from: facts.from,
    to: facts.to,
    hasData: facts.orders.length > 0 || facts.adSpend.length > 0 || facts.extraCosts.length > 0,
    days,
    against,
    setups: planned ? runs(setups) : [],
    adShareMode: facts.adShareMode,
    withheld,
    missingAds: missing,
    figures: {
      netRevenue: figure(all.netRevenue, planned?.total.netRevenue, hadBefore ? prevAll.netRevenue : null),
      orders: figure(all.counts.all, planned?.total.placed, hadBefore ? prevAll.counts.all : null),
      cml: figure(known ? covered.cml : null, p?.cml, prevKnown ? prevCovered.cml : null),
      cmlPct: figure(known ? covered.cmlPct : null, share(p?.cml), prevKnown ? prevCovered.cmlPct : null),
      cogsPct: figure(known ? covered.cogsPct : null, share(p?.cogs), prevKnown ? prevCovered.cogsPct : null),
      adPct: figure(known ? covered.adPct : null, share(p?.adSpend), prevKnown ? prevCovered.adPct : null),
      extraPct: figure(known ? covered.extraPct : null, share(p?.extraCosts), prevKnown ? prevCovered.extraPct : null),
    },
    adSpendUsd: all.adSpendUsd,
    products,
    others,
    needsAdjusting,
    notInPlan: planned ? products.filter((x) => x.orders > 0 && x.planOrders === null).map((x) => x.name) : [],
    mix: {
      orders: salesMix(products, "orders", planned !== null, 0),
      revenue: salesMix(products, "revenue", planned !== null, planned?.otherNetRevenue ?? 0),
    },
    bridge: known ? covered.bridge : null,
    bridgeUnavailable: known ? covered.bridgeUnavailable : "incomplete",
    store: {
      storeTotalInclVat: all.storeTotalInclVat,
      vat: all.vat,
      lostNet: all.lostNet,
      openFailNet: all.openFailNet,
      uploadedFailNet: all.uploadedFailNet,
      netRevenue: all.netRevenue,
      fees: all.fees,
      counts: all.counts,
      deliveryRate: all.deliveryRate,
      open: all.open,
      openExpectedNet: all.openExpectedNet,
      uploadedExpectedNet: all.uploadedExpectedNet,
      openTotal: all.openTotal,
    },
  };
  return { model, all, covered, planned };
}

function skuText(skus: readonly string[]): string {
  return skus.length > 1 ? `${skus.length} SKUs` : (skus[0] ?? "");
}

/** Consecutive days on one setup, as one stretch. */
function runs(days: ReadonlyArray<{ day: string; name: string; data: VersionData }>): ResultsModel["setups"] {
  const out: Array<{ name: string; from: string; to: string; data: VersionData }> = [];
  for (const d of days) {
    const last = out[out.length - 1];
    if (last && (last.data === d.data || last.name === d.name)) last.to = d.day;
    else out.push({ name: d.name, from: d.day, to: d.day, data: d.data });
  }
  return out.map(({ name, from, to }) => ({ name, from, to }));
}

/** Days added up: a period's row, or a product's days. Shares and CML leave out the days with no ads. */
export interface PeriodSum {
  orders: number;
  netRevenue: number;
  /** Over the days that count; null when none does. */
  judged: { netRevenue: number; cogs: number; adSpend: number; extraCosts: number; cml: number } | null;
  /** The plan over the same days as `judged`. */
  plan: { netRevenue: number; cml: number } | null;
  /** Some of its days have no ads uploaded. */
  partial: boolean;
  complete: boolean;
}

export function sumDays(days: readonly ResultDay[]): PeriodSum {
  const out: PeriodSum = { orders: 0, netRevenue: 0, judged: null, plan: null, partial: false, complete: true };
  for (const d of days) {
    out.orders += d.orders;
    out.netRevenue += d.netRevenue;
    if (!d.complete) out.complete = false;
    if (!d.adsUploaded) {
      out.partial = true;
      continue;
    }
    const j = (out.judged ??= { netRevenue: 0, cogs: 0, adSpend: 0, extraCosts: 0, cml: 0 });
    j.netRevenue += d.netRevenue;
    j.cogs += d.cogs;
    j.adSpend += d.adSpend;
    j.extraCosts += d.extraCosts;
    j.cml += d.cml;
    if (d.plan) {
      const p = (out.plan ??= { netRevenue: 0, cml: 0 });
      p.netRevenue += d.plan.netRevenue;
      p.cml += d.plan.cml;
    }
  }
  return out;
}
