import type { OfferResult } from "../engine/evaluate";
import { planLines } from "../engine/blend";
import type { Plan, Product, Settings, VersionData } from "../engine/types";
import {
  bracketOf,
  bucketLabel,
  bucketOf,
  bucketRank,
  FOLD_SHARE,
  normalizeName,
  OTHER,
  type BucketKey,
} from "./buckets";
import { isTyped, shareFractions } from "./ad-shares";
import type { ActualFacts, AdLinkFact, OrderFact, Outcome } from "./facts";

/**
 * Pricing · Actual — the REAL-money CML of a date range (user decisions
 * 2026-11-27, and 2026-12-02: nothing to map). Pure: no I/O, the same function
 * runs wherever it is called, and every figure the page shows comes from here.
 *
 *   CML = net revenue − COGS − ad spend − extra costs
 *   net revenue = delivered orders' (total − VAT)
 *               + open orders' (total − VAT) × what their order day still expects of them
 *   lost orders (cancelled, deleted, refunded) bring no revenue and no COGS;
 *   their ad spend still counts (it was spent).
 *   extra costs = Budget → Extra costs whose day has come (user decision
 *               2026-12-24): marketing money no upload reports. No product
 *               carries them, so a product's CML never moves with one.
 *
 * OPEN ORDERS (user decision 2026-12-05, `openDays`): each ORDER DAY is held
 * to the brand's delivery rate (Configuration → Brands), counted in ORDERS,
 * never money. The rate says what share of the day's orders ends undelivered;
 * the ones already lost count toward it, and only the rest is taken from the
 * day's open orders, evenly. A day already past the rate projects nothing
 * more, and a closed day is pure fact.
 *
 * The CML needs only the store, Product costs, the ads and that one rate: no
 * mapping, no version. The version is read for the PLAN comparison only: a store product
 * counts toward the Pricing product its "Plan product" names (Store →
 * Products, 2026-12-04), else the one its name or SKU matches; offers read by
 * bucket (`buckets.ts`). The link moves a comparison, never the CML.
 *
 * Shipping and COD fees the customer paid ARE revenue (user decision); the
 * real shipping cost is outside CML. Every blended figure is a sum of
 * components; ratios divide totals.
 */

/**
 * One ORDER DAY held to the brand's delivery rate (2026-12-05). Counts are
 * orders; `open` includes uploaded orders (no status), which nothing closes.
 */
export interface OpenDay {
  day: string;
  placed: number;
  delivered: number;
  lost: number;
  open: number;
  /** Open orders the rate still expects to fail: (1 − rate) × placed − lost, between 0 and `open`. */
  projectedFail: number;
  /** What each open order of the day counts at: 1 − projectedFail ÷ open. */
  factor: number;
  /** The open orders' net, and what is expected of it (`openNet × factor`). */
  openNet: number;
  expectedNet: number;
}

/** Money of a group, already weighted by outcome (delivered 1 · open × its day's factor · lost 0). */
export interface Money {
  /** Placed: every line or order, whatever happened to it. */
  placed: number;
  /** Delivered-equivalent: delivered + open × its day's factor. */
  delivered: number;
  units: number;
  revenue: number;
  cogs: number;
  uncostedUnits: number;
}

/** What a product was SOLD AS: one bucket of its lines. */
export interface BucketRow extends Money {
  key: BucketKey;
  label: string;
  /** Share of the product's placed lines. */
  share: number;
  /** The plan's share of the matched Pricing product's orders in this bucket (null = no plan, or no match). */
  planShare: number | null;
}

/** One product of the user's list (Store → Product costs): every SKU attached to it. */
export interface ProductRow extends Money {
  /** The store product's id (or `sku:<key>` for an Unassigned SKU) — the row's identity. */
  key: string;
  /** A SKU no product holds yet (Store → Product costs, Unassigned). */
  unassigned: boolean;
  name: string;
  /** The SKUs (colours) folded into it. */
  skus: string[];
  /** The Pricing product of the open version it matched (by name or SKU), if any. */
  planProduct: { id: string; name: string; colorSlot: number } | null;
  /** Ad spend of the Library products whose name matches it (SAR). */
  adSpend: number;
  /** revenue − cogs − adSpend. */
  cml: number;
  /** Where its net revenue went (shares of `revenue`; null when it brought none). */
  margin: Margin;
  buckets: BucketRow[];
}

/**
 * Shares of net revenue: COGS + ads + CML = 1 (2026-12-05: the pages lead with
 * these) — for the RANGE plus its extra costs (`ActualResult.extraPct`).
 */
export interface Margin {
  cml: number | null;
  cogs: number | null;
  ads: number | null;
}

/**
 * Orders as the plan counts them — one per product per order, an order's
 * colours of one product being ONE — and their pace against the plan over
 * the same days (null without a plan or with no planned orders). The page's
 * "Orders vs plan" and the MCP read this one function (audit, 2026-12-06:
 * the page summed it in the component and the MCP had no such figure).
 */
export function productOrdersPace(r: ActualResult): { placed: number; pace: number | null } {
  const placed = r.products.reduce((s, x) => s + x.placed, 0);
  const planned = r.plan?.placed ?? 0;
  return { placed, pace: planned > 0 ? placed / planned - 1 : null };
}

export function marginOf(netRevenue: number, cogs: number, adSpend: number, cml: number): Margin {
  if (netRevenue === 0) return { cml: null, cogs: null, ads: null };
  return { cml: cml / netRevenue, cogs: cogs / netRevenue, ads: adSpend / netRevenue };
}

export interface CostRow {
  id: string;
  name: string;
  spend: number;
}

export interface AdRow {
  productId: string;
  productName: string;
  spend: number;
}

/** Plan and actual side by side, over the same days. */
/** One advertised product's spend and the store products that share it. */
export interface AdSharingRow {
  productId: string;
  productName: string;
  /** SAR. */
  spend: number;
  /** Typed percentages, net revenue, or tied by the name alone (then by revenue). */
  by: "typed" | "revenue" | "name";
  /** `key` is a store product's row key; `share` a fraction, they add to 1. */
  parts: Array<{ key: string; name: string; share: number; spend: number }>;
}

export interface PlanSide {
  placed: number;
  delivered: number;
  netRevenue: number;
  cogs: number;
  adSpend: number;
  cml: number;
}

/**
 * One Pricing product, plan against actual over the same days (Plan · vs
 * actual, 2026-12-04): the plan scaled flat per day; the actual summed over
 * every store product that counts toward it.
 */
export interface PlanCompareRow {
  id: string;
  name: string;
  colorSlot: number;
  plan: PlanSide;
  actual: PlanSide;
  /** CML ÷ net revenue, each side (null when that side has no revenue). */
  planMargin: number | null;
  actualMargin: number | null;
  /** actual ÷ plan orders − 1 (null when the plan gives it none). */
  pace: number | null;
  /** Its share of all orders: the plan's, and the actual's (of every product sold, planned or not). */
  planShare: number;
  actualShare: number;
  /** The store products that count toward it. */
  storeProducts: string[];
  /** Placed orders per bucket, the plan's against what sold, and each one's share of the product's orders. */
  buckets: Array<{ key: BucketKey; label: string; planPlaced: number; actualPlaced: number; planShare: number; actualShare: number }>;
}

/** One day of the range (the CML page's chart). */
export interface DayCml {
  day: string;
  placed: number;
  netRevenue: number;
  cogs: number;
  adSpend: number;
  extraCosts: number;
  cml: number;
  /** False when a unit that day has no cost, or an order no products. */
  complete: boolean;
  /** CML ÷ net revenue (null without revenue). */
  margin: number | null;
  /**
   * False when the range has ad spend but this day has none at all: its ads
   * aren't uploaded yet, so its CML is too high (2026-12-05: left out of the
   * margins, shown hollow).
   */
  adsUploaded: boolean;
  /** CML and net revenue per product row key (`ProductRow.key`), for the product filter. */
  byProduct: Record<string, { cml: number; netRevenue: number }>;
}

export interface BridgeStep {
  key: "plan" | "volume" | "mix" | "delivery" | "price" | "cogs" | "ads" | "extraCosts" | "notInPlan" | "actual";
  value: number;
}

export interface ActualResult {
  days: number;
  /** False when a delivered or open unit has no cost, or an order has no products: CML is withheld. */
  complete: boolean;
  uncostedUnits: number;
  /** Products (names) with a unit that has no cost. */
  uncostedProducts: string[];
  ordersWithoutProducts: number;
  counts: Record<Outcome, number> & { all: number };
  storeTotalInclVat: number;
  vat: number;
  /** total − VAT over every order. */
  netAll: number;
  lostNet: number;
  openNet: number;
  openExpectedNet: number;
  /** Open orders' net expected to fail: openNet − openExpectedNet. */
  openFailNet: number;
  /** Uploaded orders (no status): their net, and what their day still expects of it (they count as open). */
  uploadedNet: number;
  uploadedExpectedNet: number;
  uploadedFailNet: number;
  deliveredNet: number;
  netRevenue: number;
  cogs: number;
  deliveredCogs: number;
  adSpendUsd: number;
  adSpend: number;
  /** Extra costs (SAR), and which ones, biggest first. */
  extraCosts: number;
  extraCostRows: CostRow[];
  cml: number;
  settledCml: number;
  expectedCml: number;
  /** Shares of net revenue; null when there is none (shown "—", never 0%). */
  cmlPct: number | null;
  cogsPct: number | null;
  adPct: number | null;
  extraPct: number | null;
  fees: number;
  withoutProductsNet: number;
  /** The brand's delivery rate every order day is held to. */
  deliveryRate: number;
  /** The order days that still have open orders, newest first. */
  open: OpenDay[];
  /** Those days together; `factor` = 1 − projectedFail ÷ open over all of them. */
  openTotal: Omit<OpenDay, "day">;
  /** Every product sold in the range, most orders first. */
  products: ProductRow[];
  /** Spend on Library products whose name matches no product sold. */
  adsNotTied: AdRow[];
  /** Every advertised product whose spend some store product carries, most spend first. */
  adSharing: AdSharingRow[];
  adsNotTiedSpend: number;
  /** The plan over the same days (null = no plan with orders). */
  plan: PlanSide | null;
  /** Per Pricing product, plan against actual (empty without a plan). */
  planCompare: PlanCompareRow[];
  /** The planned product furthest behind its orders (null when none is behind; 2026-12-05). */
  needsAdjusting: string | null;
  /** null when there is nothing to compare with (see `bridgeUnavailable`). */
  bridge: BridgeStep[] | null;
  bridgeUnavailable: "incomplete" | "no-plan" | "no-matched-orders" | null;
}

const ratio = (x: number, y: number) => (y === 0 ? 0 : x / y);
const zero = (): Money => ({ placed: 0, delivered: 0, units: 0, revenue: 0, cogs: 0, uncostedUnits: 0 });
function add(into: Money, m: Money) {
  into.placed += m.placed;
  into.delivered += m.delivered;
  into.units += m.units;
  into.revenue += m.revenue;
  into.cogs += m.cogs;
  into.uncostedUnits += m.uncostedUnits;
}

/** Days in an inclusive ISO range. */
export function daysInRange(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.max(1, Math.round(ms / 86_400_000) + 1);
}

const noOpen = (): Omit<OpenDay, "day"> => ({ placed: 0, delivered: 0, lost: 0, open: 0, projectedFail: 0, factor: 1, openNet: 0, expectedNet: 0 });

/**
 * Each order day held to the delivery rate (user decision 2026-12-05) — in
 * ORDERS, so one huge cancelled order is one lost order like any other:
 *
 *   expected undelivered = (1 − rate) × placed
 *   still to fail        = expected undelivered − lost, never under 0, never over the open orders
 *   an open order counts = 1 − still to fail ÷ open
 *
 * No floor on that share (user decision): a day that is nearly closed and
 * beat the rate has its last open orders counted for little or nothing. An
 * uploaded order (no status) is open: nothing ever closes it.
 */
export function openDays(orders: readonly OrderFact[], deliveryRate: number): Map<string, OpenDay> {
  const rate = Number.isFinite(deliveryRate) ? Math.min(1, Math.max(0, deliveryRate)) : 1;
  const days = new Map<string, OpenDay>();
  for (const o of orders) {
    const d = days.get(o.day) ?? { day: o.day, ...noOpen() };
    d.placed += o.orders;
    if (o.outcome === "delivered") d.delivered += o.orders;
    else if (o.outcome === "lost") d.lost += o.orders;
    else {
      d.open += o.orders;
      d.openNet += o.net;
    }
    days.set(o.day, d);
  }
  for (const d of days.values()) {
    d.projectedFail = Math.min(d.open, Math.max(0, (1 - rate) * d.placed - d.lost));
    d.factor = d.open > 0 ? 1 - d.projectedFail / d.open : 1;
    d.expectedNet = d.openNet * d.factor;
  }
  return days;
}

/**
 * The product a line belongs to: its product on Store → Product costs (the
 * user's list); an Unassigned SKU is a product of its own until placed.
 */
export function productKeyOf(storeProductId: string | null, productKey: string): string {
  return storeProductId ?? `sku:${productKey}`;
}

/**
 * The Pricing product a store product matches, by name or SKU, never by a
 * stored link: the Pricing product's name equals the Salla name, or its SKU
 * field equals the Salla name, one of the colours' SKUs, or their common
 * start (a SKU field of "Urjwan-S005" matches "Urjwan-S005-Black").
 */
export function matchPlanProduct(name: string, skus: readonly string[], products: readonly Product[]): Product | null {
  const n = normalizeName(name);
  const skuN = skus.map((s) => normalizeName(s));
  for (const p of products) {
    const pn = normalizeName(p.name);
    const ps = normalizeName(p.sku);
    if (pn && pn === n) return p;
    if (ps && (ps === n || skuN.some((s) => s === ps || s.startsWith(`${ps}-`)))) return p;
  }
  return null;
}

/**
 * The Pricing product a store product was explicitly tied to: the one picked
 * from it on Pricing → Products & offers (2026-12-24), else its "Plan
 * product" on Store → Products — how several store products count as one.
 */
export function pickedPlanProduct(storeProductId: string | null, planProductId: string | undefined, products: readonly Product[]): Product | null {
  return (
    (storeProductId ? products.find((p) => p.storeProductId === storeProductId) : undefined) ??
    (planProductId ? products.find((p) => p.id === planProductId) : undefined) ??
    null
  );
}

/** The bucket a plan offer reads into: its units, else its discount from the Pricing list price. */
export function offerBucket(e: OfferResult): BucketKey {
  return bucketOf(e.units, bracketOf(e.discount));
}

/** A Pricing product's list price of one unit, VAT included — what a store sale of it is bracketed against. */
export function listPriceInclVat(p: Product, settings: Settings): number {
  return settings.pricesIncludeVat ? p.price : p.price * (1 + settings.vatRate);
}

export function computeActual(
  facts: ActualFacts,
  version: VersionData,
  plan: Plan | null,
  /**
   * The RANGE's product rows, when this call is one day of it (`dailyCml`):
   * shared spend splits by THEIR net revenue, and a product the range sold
   * stands in on a day it sold nothing — so a product's days add up to its
   * range row. Absent = this facts' own rows.
   */
  rangeRows?: readonly ProductRow[],
): ActualResult {
  const { settings, products: psProducts } = version;
  const planLinkOf = new Map(facts.planLinks.map((l) => [l.storeProductId, l.planProductId]));
  const days = daysInRange(facts.from, facts.to);
  // `settings.deliveryRate` is the BRAND's rate: every version read carries it
  // (`db/queries/price-structure.ts`), so no version can move the CML.
  const byDay = openDays(facts.orders, settings.deliveryRate);
  const factor = (o: Outcome, day: string) => (o === "delivered" ? 1 : o === "lost" ? 0 : (byDay.get(day)?.factor ?? 1));

  // ── Orders: the store total down to net revenue ──────────────────────────
  const counts = { delivered: 0, open: 0, lost: 0, uploaded: 0, all: 0 };
  let uploadedNet = 0;
  let uploadedExpectedNet = 0;
  let storeTotalInclVat = 0;
  let vat = 0;
  let netAll = 0;
  let lostNet = 0;
  let openNet = 0;
  let openExpectedNet = 0;
  let deliveredNet = 0;
  let fees = 0;
  let withoutProductsNet = 0;
  let ordersWithoutProducts = 0;
  for (const o of facts.orders) {
    const f = factor(o.outcome, o.day);
    counts[o.outcome] += o.orders;
    counts.all += o.orders;
    storeTotalInclVat += o.totalInclVat;
    vat += o.vat;
    netAll += o.net;
    fees += o.feesNet * f;
    withoutProductsNet += o.netWithoutLines * f;
    if (o.outcome !== "lost") ordersWithoutProducts += o.ordersWithoutLines;
    if (o.outcome === "lost") lostNet += o.net;
    else if (o.outcome === "delivered") deliveredNet += o.net;
    else if (o.outcome === "uploaded") {
      // No status: open like the rest of its day, on its own waterfall step.
      uploadedNet += o.net;
      uploadedExpectedNet += o.net * f;
    } else {
      openNet += o.net;
      openExpectedNet += o.net * f;
    }
  }
  const open = [...byDay.values()].filter((d) => d.open > 0).sort((a, b) => b.day.localeCompare(a.day));
  const openTotal = noOpen();
  for (const d of open) {
    openTotal.placed += d.placed;
    openTotal.delivered += d.delivered;
    openTotal.lost += d.lost;
    openTotal.open += d.open;
    openTotal.projectedFail += d.projectedFail;
    openTotal.openNet += d.openNet;
    openTotal.expectedNet += d.expectedNet;
  }
  openTotal.factor = openTotal.open > 0 ? 1 - openTotal.projectedFail / openTotal.open : 1;
  const netRevenue = deliveredNet + openExpectedNet + uploadedExpectedNet;

  // ── Lines: products (colours folded) and what they were sold as ─────────
  type Acc = Money & {
    key: string;
    assigned: boolean;
    names: Map<string, number>;
    skus: Set<string>;
    /** Each line's money, bucketed once the product's Pricing product is known. */
    lines: Array<{ quantity: number; bracket: number; paidInclVat: number; m: Money }>;
    buckets: Map<BucketKey, Money>;
  };
  const byProduct = new Map<string, Acc>();
  let cogs = 0;
  let deliveredCogs = 0;
  let uncostedUnits = 0;
  const uncosted = new Set<string>();
  for (const l of facts.lines) {
    const f = factor(l.outcome, l.day);
    const m: Money = {
      placed: l.lines,
      delivered: l.lines * f,
      units: l.units * f,
      revenue: l.revenue * f,
      cogs: l.cogs * f,
      // A lost line needs no cost: it carries none.
      uncostedUnits: l.outcome === "lost" ? 0 : l.uncostedUnits,
    };
    cogs += m.cogs;
    if (l.outcome === "delivered") deliveredCogs += l.cogs;
    uncostedUnits += m.uncostedUnits;

    const key = productKeyOf(l.storeProductId, l.productKey);
    const acc = byProduct.get(key) ?? { key, assigned: l.storeProductId !== null, names: new Map(), skus: new Set(), lines: [] as Acc["lines"], buckets: new Map(), ...zero() };
    add(acc, m);
    const label = l.storeProductName ?? l.name ?? l.productKey;
    acc.names.set(label, (acc.names.get(label) ?? 0) + l.lines);
    for (const sku of l.productKeys ?? [l.productKey]) acc.skus.add(sku);
    acc.lines.push({ quantity: l.quantity, bracket: l.bracket, paidInclVat: l.paidInclVat, m });
    byProduct.set(key, acc);
    if (m.uncostedUnits > 0) uncosted.add(key);
  }

  // The plan's mix per Pricing product, by bucket.
  const planShareOf = new Map<string, Map<BucketKey, number>>();
  if (plan && plan.ordersPerDay > 0) {
    const totals = new Map<string, number>();
    for (const pl of planLines(plan, psProducts, settings)) {
      if (!(pl.orders > 0)) continue;
      const m = planShareOf.get(pl.product.id) ?? new Map<BucketKey, number>();
      const b = offerBucket(pl.r);
      m.set(b, (m.get(b) ?? 0) + pl.orders);
      planShareOf.set(pl.product.id, m);
      totals.set(pl.product.id, (totals.get(pl.product.id) ?? 0) + pl.orders);
    }
    for (const [id, m] of planShareOf) for (const [b, v] of m) m.set(b, ratio(v, totals.get(id) ?? 0));
  }

  const productList: ProductRow[] = [];
  for (const acc of byProduct.values()) {
    // The name most of its lines carried (a rename leaves the older spelling behind).
    const name = [...acc.names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? acc.key;
    const skus = [...acc.skus].sort();
    // Pricing's own pick, then the "Plan product" link; neither in this version falls back to the name.
    const linkedId = acc.assigned ? planLinkOf.get(acc.key) : undefined;
    const match = pickedPlanProduct(acc.assigned ? acc.key : null, linkedId, psProducts) ?? matchPlanProduct(name, skus, psProducts);
    const planMix = match ? planShareOf.get(match.id) : undefined;
    // What each line sold as: against the Pricing product's list price when it
    // counts toward one (the plan reads its offers off that same price), else
    // Salla's regular price (the query's bracket).
    const list = match ? listPriceInclVat(match, settings) : 0;
    for (const x of acc.lines) {
      const bracket = list > 0 && x.paidInclVat > 0 ? bracketOf(1 - x.paidInclVat / list) : x.bracket;
      const b = bucketOf(x.quantity, bracket);
      const bm = acc.buckets.get(b) ?? zero();
      add(bm, x.m);
      acc.buckets.set(b, bm);
    }
    // Buckets in order; a discount bracket under FOLD_SHARE of the orders folds into "Other discounts".
    const raw = [...acc.buckets.entries()].sort((a, b) => bucketRank(a[0]) - bucketRank(b[0]));
    const buckets: BucketRow[] = [];
    const other: Money = zero();
    let otherPlan = 0;
    for (const [key, m] of raw) {
      const share = ratio(m.placed, acc.placed);
      const planShare = planMix ? (planMix.get(key) ?? 0) : null;
      if (key.startsWith("d") && share < FOLD_SHARE && !(planShare && planShare >= FOLD_SHARE)) {
        add(other, m);
        otherPlan += planShare ?? 0;
        continue;
      }
      buckets.push({ key, label: bucketLabel(key), share, planShare, ...m });
    }
    if (other.placed > 0) {
      buckets.push({ key: OTHER, label: bucketLabel(OTHER), share: ratio(other.placed, acc.placed), planShare: planMix ? otherPlan : null, ...other });
    }
    // A planned bucket nothing sold in still shows, at 0, so the plan's share is visible.
    if (planMix) {
      for (const [key, ps] of planMix) {
        if (ps > 0 && !acc.buckets.has(key)) buckets.push({ key, label: bucketLabel(key), share: 0, planShare: ps, ...zero() });
      }
      buckets.sort((a, b) => bucketRank(a.key) - bucketRank(b.key));
    }
    productList.push({
      key: acc.key,
      unassigned: !acc.assigned,
      name,
      skus,
      planProduct: match ? { id: match.id, name: match.name, colorSlot: match.colorSlot } : null,
      placed: acc.placed,
      delivered: acc.delivered,
      units: acc.units,
      revenue: acc.revenue,
      cogs: acc.cogs,
      uncostedUnits: acc.uncostedUnits,
      adSpend: 0,
      cml: 0,
      margin: marginOf(0, 0, 0, 0),
      buckets,
    });
  }
  productList.sort((a, b) => b.placed - a.placed || a.name.localeCompare(b.name));

  // ── Ad spend: every platform in the total; per product by its "Ads from" ──
  // A Library product linked to store products splits its spend between them
  // by the percentages typed on Store → Products → Ad costs, else by their
  // net revenue in the range (equally when none sold); a linked
  // product that sold nothing still carries its share, as a row of its own.
  // With no link: the store products of the same name; with none, the ones
  // whose Pricing product has that name (audit, 2026-12-05) — split the same
  // way; else "not tied".
  const fx = settings.usdToSar;
  let adSpendUsd = 0;
  const adsNotTied: AdRow[] = [];
  const byKey = new Map(productList.map((p) => [p.key, p]));
  // Who can carry spend: the range's rows on a day of it, else this call's own.
  const candidates = rangeRows ?? productList;
  const rangeByKey = new Map((rangeRows ?? []).map((p) => [p.key, p]));
  const weightOf = rangeRows ? new Map(rangeRows.map((p) => [p.key, p.revenue])) : null;
  const byOwnName = new Map<string, ProductRow[]>();
  const byPlanName = new Map<string, ProductRow[]>();
  const push = (m: Map<string, ProductRow[]>, k: string, p: ProductRow) => {
    if (k) m.set(k, [...(m.get(k) ?? []), p]);
  };
  for (const p of candidates) {
    push(byOwnName, normalizeName(p.name), p);
    if (p.planProduct) push(byPlanName, normalizeName(p.planProduct.name), p);
  }
  const linksOf = new Map<string, AdLinkFact[]>();
  for (const l of facts.adLinks) linksOf.set(l.libraryProductId, [...(linksOf.get(l.libraryProductId) ?? []), l]);
  // A product with no sales here still gets a row to carry its spend: the
  // range's own row when it has one, else matched to the plan like a sold one.
  const rowFor = (id: string, name: string): ProductRow => {
    let row = byKey.get(id);
    if (!row) {
      const like = rangeByKey.get(id);
      const linkedId = planLinkOf.get(id);
      const match = like
        ? like.planProduct
        : (pickedPlanProduct(id, linkedId, psProducts) ?? matchPlanProduct(name, [], psProducts));
      row = {
        key: id,
        unassigned: like?.unassigned ?? false,
        name: like?.name ?? name,
        skus: like ? [...like.skus] : [],
        planProduct: match ? { id: match.id, name: match.name, colorSlot: match.colorSlot } : null,
        adSpend: 0,
        cml: 0,
        margin: marginOf(0, 0, 0, 0),
        buckets: [],
        ...zero(),
      };
      byKey.set(id, row);
      productList.push(row);
    }
    return row;
  };
  const sharing = new Map<string, AdSharingRow>();
  /** Split an advertised product's spend across rows (`ad-shares.ts`), and keep how it went. */
  const split = (
    ad: { productId: string; productName: string },
    by: AdSharingRow["by"],
    rows: ReadonlyArray<{ row: ProductRow; pct: number | null }>,
    sar: number,
  ) => {
    const revenueOf = (id: string) => (weightOf ? (weightOf.get(id) ?? 0) : (byKey.get(id)?.revenue ?? 0));
    const fractions = shareFractions(rows.map((r) => ({ id: r.row.key, pct: r.pct })), revenueOf);
    const s: AdSharingRow = sharing.get(ad.productId) ?? {
      productId: ad.productId,
      productName: ad.productName,
      spend: 0,
      by,
      parts: rows.map((r, i) => ({ key: r.row.key, name: r.row.name, share: fractions[i]!, spend: 0 })),
    };
    s.spend += sar;
    rows.forEach((r, i) => {
      r.row.adSpend += sar * fractions[i]!;
      s.parts[i]!.spend += sar * fractions[i]!;
    });
    sharing.set(ad.productId, s);
  };
  for (const a of facts.adSpend) {
    adSpendUsd += a.spendUsd;
    const sar = a.spendUsd * fx;
    const links = linksOf.get(a.productId);
    if (links && links.length > 0) {
      const typed = isTyped(links.map((l) => ({ id: l.storeProductId, pct: l.sharePct })));
      split(
        a,
        typed ? "typed" : "revenue",
        links.map((l) => ({ row: rowFor(l.storeProductId, l.storeProductName), pct: typed ? l.sharePct : null })),
        sar,
      );
      continue;
    }
    const n = normalizeName(a.productName);
    const tied = byOwnName.get(n) ?? byPlanName.get(n);
    if (tied && tied.length > 0) split(a, "name", tied.map((p) => ({ row: rowFor(p.key, p.name), pct: null })), sar);
    else if (sar !== 0) {
      // Spend arrives per day: one row per Library product.
      const row = adsNotTied.find((x) => x.productId === a.productId);
      if (row) row.spend += sar;
      else adsNotTied.push({ productId: a.productId, productName: a.productName, spend: sar });
    }
  }
  for (const p of productList) {
    p.cml = p.revenue - p.cogs - p.adSpend;
    p.margin = marginOf(p.revenue, p.cogs, p.adSpend, p.cml);
  }
  const adSpend = adSpendUsd * fx;
  const adsNotTiedSpend = adsNotTied.reduce((s, a) => s + a.spend, 0);

  const extraRows = new Map<string, CostRow>();
  for (const c of facts.extraCosts) {
    const row = extraRows.get(c.id) ?? { id: c.id, name: c.name, spend: 0 };
    row.spend += c.spendUsd * fx;
    extraRows.set(c.id, row);
  }
  const extraCostRows = [...extraRows.values()].sort((a, b) => b.spend - a.spend);
  const extraCosts = extraCostRows.reduce((s, c) => s + c.spend, 0);

  const cml = netRevenue - cogs - adSpend - extraCosts;
  const settledCml = deliveredNet - deliveredCogs - adSpend - extraCosts;
  const complete = uncostedUnits === 0 && ordersWithoutProducts === 0;

  const result: ActualResult = {
    days,
    complete,
    uncostedUnits,
    uncostedProducts: productList.filter((p) => uncosted.has(p.key)).map((p) => p.name),
    ordersWithoutProducts,
    counts,
    storeTotalInclVat,
    vat,
    netAll,
    lostNet,
    openNet,
    openExpectedNet,
    openFailNet: openNet - openExpectedNet,
    uploadedNet,
    uploadedExpectedNet,
    uploadedFailNet: uploadedNet - uploadedExpectedNet,
    deliveredNet,
    netRevenue,
    cogs,
    deliveredCogs,
    adSpendUsd,
    adSpend,
    extraCosts,
    extraCostRows,
    cml,
    settledCml,
    expectedCml: cml - settledCml,
    // marginOf's null on no net revenue — `ratio` read 0% here while every
    // product row read "—" (audit, 2026-12-06).
    ...((mg) => ({ cmlPct: mg.cml, cogsPct: mg.cogs, adPct: mg.ads }))(marginOf(netRevenue, cogs, adSpend, cml)),
    extraPct: netRevenue === 0 ? null : extraCosts / netRevenue,
    fees,
    withoutProductsNet,
    deliveryRate: settings.deliveryRate,
    open,
    openTotal,
    products: productList,
    adsNotTied: adsNotTied.sort((a, b) => b.spend - a.spend),
    adSharing: [...sharing.values()].sort((a, b) => b.spend - a.spend || a.productName.localeCompare(b.productName)),
    adsNotTiedSpend,
    plan: planSide(version, plan, days),
    planCompare: [],
    needsAdjusting: null,
    bridge: null,
    bridgeUnavailable: null,
  };
  result.planCompare = planCompare(result, version, plan, days);
  // "Which product needs adjusting most" = the planned product furthest behind its orders (user decision 2026-12-05).
  const behind = result.planCompare.filter((c) => c.pace !== null && c.pace < 0).sort((a, b) => a.pace! - b.pace!);
  result.needsAdjusting = behind[0]?.id ?? null;
  const bridge = complete ? planBridge(result, version, plan, days) : null;
  if (!complete) result.bridgeUnavailable = "incomplete";
  else if (typeof bridge === "string") result.bridgeUnavailable = bridge;
  else result.bridge = bridge;
  return result;
}

/** The plan over `days`: placed, delivered, net revenue, COGS, ad spend and CML. */
function planSide(version: VersionData, plan: Plan | null, days: number): PlanSide | null {
  if (!plan || !(plan.ordersPerDay > 0)) return null;
  const s: PlanSide = { placed: 0, delivered: 0, netRevenue: 0, cogs: 0, adSpend: 0, cml: 0 };
  for (const l of planLines(plan, version.products, version.settings)) {
    const P = l.orders * days;
    const D = P * l.r.deliveryRate;
    s.placed += P;
    s.delivered += D;
    s.netRevenue += D * l.r.netRevenue;
    s.cogs += D * l.r.cogs;
    s.adSpend += P * l.r.adSpend;
  }
  if (!(s.placed > 0)) return null;
  s.cml = s.netRevenue - s.cogs - s.adSpend;
  return s;
}

/**
 * Plan → actual, by sequential substitution over the cells both sides have —
 * a cell is a Pricing product × a bucket; a store product reaches it by name
 * or SKU (`matchPlanProduct`). Each step holds the earlier ones at actual and
 * the later ones at plan, so the steps add up to the gap exactly:
 *
 *   plan     Σ P·d·(n − c) − A_plan            P placed, d delivery, n net, c COGS per delivered
 *   volume   (k − 1)·Σ P·d·(n − c)             k = actual matched placed ÷ plan placed
 *   mix      Σ Q·d·(n − c) − k·Σ P·d·(n − c)   Q actual placed per cell
 *   delivery Σ (D − Q·d)·(n − c)               D actual delivered-equivalent
 *   price    Σ (N − D·n)                       N actual revenue
 *   cogs     −Σ (C − D·c)                      C actual COGS
 *   ads      −(A_actual − A_plan)
 *   extraCosts −(Budget's extra costs; a Pricing plan holds none) — absent at 0
 *   notInPlan  everything no plan cell holds: fees, orders without products,
 *            products the plan doesn't have, buckets it doesn't plan
 *
 * A cell's unit economics (d, n, c) are its plan offers' own, weighted by
 * their plan orders.
 */
function planBridge(
  r: ActualResult,
  version: VersionData,
  plan: Plan | null,
  days: number,
): BridgeStep[] | "no-plan" | "no-matched-orders" {
  if (!plan || !(plan.ordersPerDay > 0)) return "no-plan";
  type Cell = { P: number; d: number; n: number; c: number };
  const cells = new Map<string, Cell>();
  let base = 0;
  let planPlaced = 0;
  let planAds = 0;
  for (const l of planLines(plan, version.products, version.settings)) {
    const P = l.orders * days;
    planPlaced += P;
    base += P * l.r.deliveryRate * (l.r.netRevenue - l.r.cogs);
    planAds += P * l.r.adSpend;
    if (!(P > 0)) continue;
    const k = `${l.product.id}\u0001${offerBucket(l.r)}`;
    const c = cells.get(k) ?? { P: 0, d: 0, n: 0, c: 0 };
    // Accumulate P-weighted sums; divided below.
    c.P += P;
    c.d += P * l.r.deliveryRate;
    c.n += P * l.r.netRevenue;
    c.c += P * l.r.cogs;
    cells.set(k, c);
  }
  if (!(planPlaced > 0)) return "no-plan";
  for (const c of cells.values()) {
    c.d /= c.P;
    c.n /= c.P;
    c.c /= c.P;
  }

  let actualPlaced = 0;
  let mixAt = 0;
  let delivery = 0;
  let price = 0;
  let cogsStep = 0;
  let matchedCml = 0;
  for (const p of r.products) {
    if (!p.planProduct) continue;
    for (const b of p.buckets) {
      if (b.key === OTHER || !(b.placed > 0)) continue;
      const e = cells.get(`${p.planProduct.id}\u0001${b.key}`);
      if (!e) continue;
      const unit = e.n - e.c;
      actualPlaced += b.placed;
      mixAt += b.placed * e.d * unit;
      delivery += (b.delivered - b.placed * e.d) * unit;
      price += b.revenue - b.delivered * e.n;
      cogsStep -= b.cogs - b.delivered * e.c;
      matchedCml += b.revenue - b.cogs;
    }
  }
  if (!(actualPlaced > 0)) return "no-matched-orders";
  const k = actualPlaced / planPlaced;
  const planCml = base - planAds;
  const notInPlan = r.cml + r.adSpend + r.extraCosts - matchedCml;
  return [
    { key: "plan", value: planCml },
    { key: "volume", value: (k - 1) * base },
    { key: "mix", value: mixAt - k * base },
    { key: "delivery", value: delivery },
    { key: "price", value: price },
    { key: "cogs", value: cogsStep },
    { key: "ads", value: -(r.adSpend - planAds) },
    ...(r.extraCosts !== 0 ? [{ key: "extraCosts" as const, value: -r.extraCosts }] : []),
    { key: "notInPlan", value: notInPlan },
    { key: "actual", value: r.cml },
  ];
}

/**
 * Per Pricing product, plan against actual over `days`: every product the plan
 * gives orders to, and every one a store product counts toward (planned or
 * not). Placed orders per bucket on both sides.
 */
function planCompare(r: ActualResult, version: VersionData, plan: Plan | null, days: number): PlanCompareRow[] {
  if (!plan || !(plan.ordersPerDay > 0)) return [];
  const rows = new Map<string, PlanCompareRow>();
  const bucketsOf = new Map<string, Map<BucketKey, { planPlaced: number; actualPlaced: number }>>();
  const rowOf = (p: { id: string; name: string; colorSlot: number }) => {
    let row = rows.get(p.id);
    if (!row) {
      row = {
        id: p.id,
        name: p.name,
        colorSlot: p.colorSlot,
        plan: { placed: 0, delivered: 0, netRevenue: 0, cogs: 0, adSpend: 0, cml: 0 },
        actual: { placed: 0, delivered: 0, netRevenue: 0, cogs: 0, adSpend: 0, cml: 0 },
        planMargin: null,
        actualMargin: null,
        pace: null,
        planShare: 0,
        actualShare: 0,
        storeProducts: [],
        buckets: [],
      };
      rows.set(p.id, row);
      bucketsOf.set(p.id, new Map());
    }
    return row;
  };
  const bucket = (id: string, key: BucketKey) => {
    const m = bucketsOf.get(id)!;
    const b = m.get(key) ?? { planPlaced: 0, actualPlaced: 0 };
    m.set(key, b);
    return b;
  };
  for (const l of planLines(plan, version.products, version.settings)) {
    const P = l.orders * days;
    if (!(P > 0)) continue;
    const row = rowOf(l.product);
    const D = P * l.r.deliveryRate;
    row.plan.placed += P;
    row.plan.delivered += D;
    row.plan.netRevenue += D * l.r.netRevenue;
    row.plan.cogs += D * l.r.cogs;
    row.plan.adSpend += P * l.r.adSpend;
    bucket(l.product.id, offerBucket(l.r)).planPlaced += P;
  }
  for (const p of r.products) {
    if (!p.planProduct) continue;
    const row = rowOf(p.planProduct);
    row.storeProducts.push(p.name);
    row.actual.placed += p.placed;
    row.actual.delivered += p.delivered;
    row.actual.netRevenue += p.revenue;
    row.actual.cogs += p.cogs;
    row.actual.adSpend += p.adSpend;
    for (const b of p.buckets) if (b.placed > 0) bucket(p.planProduct.id, b.key).actualPlaced += b.placed;
  }
  const planTotal = [...rows.values()].reduce((s, x) => s + x.plan.placed, 0);
  // Every product sold counts in the actual share — the plan's products and the rest.
  const actualTotal = r.products.reduce((s, x) => s + x.placed, 0);
  for (const row of rows.values()) {
    row.plan.cml = row.plan.netRevenue - row.plan.cogs - row.plan.adSpend;
    row.actual.cml = row.actual.netRevenue - row.actual.cogs - row.actual.adSpend;
    row.planMargin = marginOf(row.plan.netRevenue, row.plan.cogs, row.plan.adSpend, row.plan.cml).cml;
    row.actualMargin = marginOf(row.actual.netRevenue, row.actual.cogs, row.actual.adSpend, row.actual.cml).cml;
    row.pace = row.plan.placed > 0 ? row.actual.placed / row.plan.placed - 1 : null;
    row.planShare = ratio(row.plan.placed, planTotal);
    row.actualShare = ratio(row.actual.placed, actualTotal);
    row.buckets = [...bucketsOf.get(row.id)!.entries()]
      .sort((a, b) => bucketRank(a[0]) - bucketRank(b[0]))
      .map(([key, v]) => ({ key, label: bucketLabel(key), ...v, planShare: ratio(v.planPlaced, row.plan.placed), actualShare: ratio(v.actualPlaced, row.actual.placed) }));
  }
  // Worst first: furthest behind its planned orders; unplanned ones last.
  return [...rows.values()].sort(
    (a, b) => (a.pace ?? Infinity) - (b.pace ?? Infinity) || b.actual.placed - a.actual.placed || a.name.localeCompare(b.name),
  );
}

/**
 * The days whose ads aren't uploaded yet: the range has ad spend, but not on
 * these days (2026-12-05). Their CML is too high, so margins leave them out.
 * A range with no ad spend at all has nothing to judge by: none.
 */
export function daysWithoutAds(facts: ActualFacts): string[] {
  const withAds = new Set(facts.adSpend.map((a) => a.day));
  if (withAds.size === 0) return [];
  return eachDay(facts.from, facts.to).filter((d) => !withAds.has(d));
}

/** The same facts without the given days (links and range kept). */
export function withoutDays(facts: ActualFacts, days: readonly string[]): ActualFacts {
  if (days.length === 0) return facts;
  const drop = new Set(days);
  return {
    ...facts,
    lines: facts.lines.filter((l) => !drop.has(l.day)),
    orders: facts.orders.filter((o) => !drop.has(o.day)),
    adSpend: facts.adSpend.filter((a) => !drop.has(a.day)),
    extraCosts: facts.extraCosts.filter((c) => !drop.has(c.day)),
  };
}

/** Every day from `from` to `to`, inclusive (YYYY-MM-DD, UTC). */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end && out.length < 400; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/**
 * The range's CML day by day — the same engine over each day's facts, so the
 * days add up to the range: CML, net revenue, COGS, ad spend and extra costs are sums.
 * Shared ad spend splits by the RANGE's net revenue (`range`), so a product's
 * days add up to its row in the range's table too. A day with no orders still
 * carries its ad spend.
 */
export function dailyCml(facts: ActualFacts, version: VersionData, range: ActualResult): DayCml[] {
  const lines = groupBy(facts.lines, (l) => l.day);
  const orders = groupBy(facts.orders, (o) => o.day);
  const ads = groupBy(facts.adSpend, (a) => a.day);
  const extras = groupBy(facts.extraCosts, (c) => c.day);
  const noAds = new Set(daysWithoutAds(facts));
  return eachDay(facts.from, facts.to).map((day) => {
    const r = computeActual(
      { ...facts, from: day, to: day, lines: lines.get(day) ?? [], orders: orders.get(day) ?? [], adSpend: ads.get(day) ?? [], extraCosts: extras.get(day) ?? [] },
      version,
      null,
      range.products,
    );
    const byProduct: DayCml["byProduct"] = {};
    for (const p of r.products) byProduct[p.key] = { cml: p.cml, netRevenue: p.revenue };
    return {
      day,
      placed: r.counts.all,
      netRevenue: r.netRevenue,
      cogs: r.cogs,
      adSpend: r.adSpend,
      extraCosts: r.extraCosts,
      cml: r.cml,
      margin: marginOf(r.netRevenue, r.cogs, r.adSpend, r.cml).cml,
      complete: r.complete,
      adsUploaded: !noAds.has(day),
      byProduct,
    };
  });
}

function groupBy<T>(xs: readonly T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const a = m.get(k);
    if (a) a.push(x);
    else m.set(k, [x]);
  }
  return m;
}
