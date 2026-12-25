import { periodTotalOrders } from "./blend";
import { fixedOrders, productTargets } from "./plan";
import { orderKey, type ActualPeriod, type Plan, type Product } from "./types";

/** Tolerance for "adds up to 100%": 0.05 percentage points. */
export const SHARE_TOLERANCE = 0.0005;

const w = (v: number | undefined) => Math.max(0, v ?? 0);
const off = (sum: number) => Math.abs(sum - 1) > SHARE_TOLERANCE;

/**
 * One row of the mix as the page shows it: what is typed (a share, or a
 * number of orders) and what the other one comes to.
 */
export interface MixRow {
  /** The typed share, or the share the typed orders come to. */
  share: number;
  /** Placed orders per day meant for it. */
  orders: number;
  /** A number of orders is typed: it holds whatever the total. */
  fixed: boolean;
}
export interface ProductMix extends MixRow {
  offers: Map<string, MixRow>;
  /** Its offers' shares, added up. */
  offerSum: number;
  offersOff: boolean;
  /** It is given orders, but no offer of its own has any (or it has none). */
  noOffer: boolean;
}
export interface Mix {
  products: Map<string, ProductMix>;
  sum: number;
  off: boolean;
  /** Orders typed product by product come to this, not to the total aimed for; null when they fit. */
  typedInstead: number | null;
}

/** The mix when the plan aims for `target` orders a day. */
export function planMix(plan: Plan, products: readonly Product[], target = plan.ordersPerDay): Mix {
  const wanted = productTargets(plan, products, target);
  const typedProduct = (p: Product) => fixedOrders(plan, p) !== undefined;
  const held = products.reduce((s, p) => s + (typedProduct(p) ? wanted.get(p.id)! : 0), 0);
  const open = products.reduce((s, p) => s + (typedProduct(p) ? 0 : w(plan.productShare[p.id])), 0);
  const whole = open > 0 ? Math.max(target, held) : held;
  const out: Mix["products"] = new Map();
  for (const p of products) {
    const orders = wanted.get(p.id)!;
    const fixed = typedProduct(p);
    const typed = (id: string) => plan.offerOrders?.[id];
    const own = p.offers.reduce((s, o) => s + w(typed(o.id)), 0);
    const openOffers = p.offers.reduce((s, o) => s + (typed(o.id) === undefined ? w(plan.offerShare[o.id]) : 0), 0);
    const all = openOffers > 0 ? Math.max(orders, own) : own;
    const offers = new Map<string, MixRow>();
    for (const o of p.offers) {
      const n = typed(o.id);
      offers.set(
        o.id,
        n === undefined
          ? { share: w(plan.offerShare[o.id]), orders: openOffers > 0 ? (Math.max(0, orders - own) * w(plan.offerShare[o.id])) / openOffers : 0, fixed: false }
          : { share: all > 0 ? w(n) / all : 0, orders: w(n), fixed: true },
      );
    }
    const offerSum = [...offers.values()].reduce((s, o) => s + o.share, 0);
    const share = fixed ? (whole > 0 ? orders / whole : 0) : w(plan.productShare[p.id]);
    const noOffer = (share > 0 || orders > 0) && openOffers === 0 && own === 0;
    out.set(p.id, { share, orders, fixed, offers, offerSum, offersOff: offerSum > 0 && off(offerSum), noOffer });
  }
  const sum = [...out.values()].reduce((s, p) => s + p.share, 0);
  const instead = held > 0 && (open === 0 || held > target) && Math.abs(held - target) > 0.005 ? held : null;
  return { products: out, sum, off: sum > 0 && off(sum), typedInstead: instead };
}

/** Whether any share group in the plan fails to add up to 100% (brief §6.4). */
export function sharesOff(plan: Plan, products: readonly Product[], target?: number): boolean {
  const m = planMix(plan, products, target);
  return m.off || [...m.products.values()].some((p) => p.offersOff);
}

/**
 * "Make them 100%": the shares typed fill what the typed orders leave. A
 * group with no share at all is left alone.
 */
export function normaliseShares(plan: Plan, products: readonly Product[], target?: number): Plan {
  const productShare: Record<string, number> = { ...plan.productShare };
  const offerShare: Record<string, number> = { ...plan.offerShare };
  const m = planMix(plan, products, target);
  const fill = (rows: ReadonlyArray<readonly [string, MixRow]>, into: Record<string, number>) => {
    const typed = rows.reduce((s, [, r]) => s + (r.fixed ? r.share : 0), 0);
    const open = rows.reduce((s, [, r]) => s + (r.fixed ? 0 : r.share), 0);
    if (!(open > 0) || typed >= 1) return;
    for (const [id, r] of rows) if (!r.fixed) into[id] = (r.share / open) * (1 - typed);
  };
  fill([...m.products], productShare);
  for (const p of m.products.values()) fill([...p.offers], offerShare);
  return { ...plan, productShare, offerShare };
}

/** Split evenly: every product and offer the same, typed orders dropped. */
export function splitEvenly(plan: Plan, products: readonly Product[]): Plan {
  return { ...plan, ...evenShares(products), productOrders: undefined, offerOrders: undefined };
}

/** One product's offers the same, its typed offer orders dropped. */
export function splitOffersEvenly(plan: Plan, p: Product): Plan {
  const offerShare = { ...plan.offerShare };
  for (const o of p.offers) offerShare[o.id] = 1 / p.offers.length;
  return { ...plan, offerShare, offerOrders: withoutKeys(plan.offerOrders, p.offers.map((o) => o.id)) };
}

/** Type a product's or an offer's share: a number of orders typed for it goes. */
export function setShare(plan: Plan, of: "product" | "offer", id: string, share: number): Plan {
  return of === "product"
    ? { ...plan, productShare: { ...plan.productShare, [id]: share }, productOrders: withoutKeys(plan.productOrders, [id]) }
    : { ...plan, offerShare: { ...plan.offerShare, [id]: share }, offerOrders: withoutKeys(plan.offerOrders, [id]) };
}

/** Type a number of orders per day in place of the share; null goes back to the share it comes to now. */
export function setOrders(plan: Plan, of: "product" | "offer", id: string, orders: number | null, shareNow: number): Plan {
  if (orders === null) return setShare(plan, of, id, shareNow);
  return of === "product"
    ? { ...plan, productOrders: { ...plan.productOrders, [id]: orders } }
    : { ...plan, offerOrders: { ...plan.offerOrders, [id]: orders } };
}

/** A product or offers left the setup: nothing the plan says about them stays. */
export function dropFromPlan(plan: Plan, productIds: readonly string[], offerIds: readonly string[]): Plan {
  return {
    ...plan,
    productShare: withoutKeys(plan.productShare, productIds) ?? {},
    offerShare: withoutKeys(plan.offerShare, offerIds) ?? {},
    productOrders: withoutKeys(plan.productOrders, productIds),
    offerOrders: withoutKeys(plan.offerOrders, offerIds),
  };
}

/** Without these keys; undefined once nothing is left, as a plan that never had any. */
function withoutKeys(m: Record<string, number> | undefined, ids: readonly string[]): Record<string, number> | undefined {
  if (!m) return undefined;
  const rest = Object.entries(m).filter(([k]) => !ids.includes(k));
  return rest.length > 0 ? Object.fromEntries(rest) : undefined;
}

/** Every product 1 ÷ n; every offer 1 ÷ its product's offer count. */
export function evenShares(products: readonly Product[]): Pick<Plan, "productShare" | "offerShare"> {
  const productShare: Record<string, number> = {};
  const offerShare: Record<string, number> = {};
  for (const p of products) {
    productShare[p.id] = products.length > 0 ? 1 / products.length : 0;
    for (const o of p.offers) offerShare[o.id] = p.offers.length > 0 ? 1 / p.offers.length : 0;
  }
  return { productShare, offerShare };
}

/**
 * "Copy mix & volume from…" an actual period (brief §6.4): product shares from
 * the period's orders, offer shares within the products that had orders (the
 * others keep theirs), orders/day = total ÷ days rounded to 1 decimal. A period
 * with no orders changes nothing.
 */
export function copyMixFromPeriod(plan: Plan, period: ActualPeriod, products: readonly Product[]): Plan {
  const total = periodTotalOrders(period);
  if (total <= 0) return plan;
  const days = Math.max(1, period.days);
  const productShare: Record<string, number> = { ...plan.productShare };
  const offerShare: Record<string, number> = { ...plan.offerShare };
  for (const p of products) {
    const perOffer = p.offers.map((o) => Math.max(0, period.orders[orderKey(p.id, o.id)] ?? 0));
    const pTotal = perOffer.reduce((s, n) => s + n, 0);
    productShare[p.id] = pTotal / total;
    if (pTotal > 0) p.offers.forEach((o, i) => (offerShare[o.id] = perOffer[i]! / pTotal));
  }
  return { ...plan, productShare, offerShare, ordersPerDay: Math.round((total / days) * 10) / 10 };
}
