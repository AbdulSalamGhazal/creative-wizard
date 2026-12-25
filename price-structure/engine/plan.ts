import { blend, type Blend, type Line } from "./blend";
import { evaluateOffer } from "./evaluate";
import type { Plan, Product, Settings } from "./types";

/**
 * A setup's PLAN, worked out (2026-12-25). Pure. The plan says what volume to
 * start from (orders, or the sales to reach), how it splits over products and
 * offers (shares, or typed numbers of orders), what sets the ad spend (each
 * offer's own ad cost, or the CML % to end at), what else sells, and for
 * which dates. Everything here is PER DAY; a page multiplies by the days it
 * shows.
 *
 * CML considers ALL costs (user rule): Budget's extra costs on the plan's
 * dates come off it, and off what a CML goal leaves for ads.
 */

/** The days a plan with no dates is totalled over. */
export const UNDATED_DAYS = 30;

const DAY_MS = 86_400_000;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** The plan's dates, once both are chosen and in order. */
export function planDates(plan: Plan): { from: string; to: string } | null {
  return plan.from && plan.to && plan.from <= plan.to ? { from: plan.from, to: plan.to } : null;
}

export function planDays(plan: Plan): number {
  const d = planDates(plan);
  return d ? Math.round((at(d.to) - at(d.from)) / DAY_MS) + 1 : UNDATED_DAYS;
}

/** One day of Budget's extra costs, SAR. */
export interface ExtraDay {
  day: string;
  sar: number;
}

/** Budget's extra costs on the plan's dates, per plan day; a plan with no dates has none to read. */
export function planExtraPerDay(plan: Plan, extras: readonly ExtraDay[]): number {
  const d = planDates(plan);
  if (!d) return 0;
  return extras.reduce((s, x) => (x.day >= d.from && x.day <= d.to ? s + x.sar : s), 0) / planDays(plan);
}

/** Non-negative weight, missing = 0. */
const w = (v: number | undefined) => Math.max(0, v ?? 0);
const typed = (m: Record<string, number> | undefined, id: string): number | undefined => {
  const v = m?.[id];
  return v === undefined ? undefined : Math.max(0, v);
};

/** Orders per day a product is FIXED at, whatever the total: its typed number, or its offers' when every one is typed. */
export function fixedOrders(plan: Plan, p: Product): number | undefined {
  const own = typed(plan.productOrders, p.id);
  const offers = p.offers.map((o) => typed(plan.offerOrders, o.id));
  const sum = offers.reduce<number>((s, v) => s + (v ?? 0), 0);
  if (p.offers.length > 0 && offers.every((v) => v !== undefined)) return sum;
  return own === undefined ? undefined : Math.max(own, sum);
}

/** Orders per day MEANT for each product when the plan aims for `total`: the typed numbers first, the rest by share. */
export function productTargets(plan: Plan, products: readonly Product[], total: number): Map<string, number> {
  const fixed = new Map(products.map((p) => [p.id, fixedOrders(plan, p)]));
  const held = [...fixed.values()].reduce<number>((s, v) => s + (v ?? 0), 0);
  const left = Math.max(0, total - held);
  const P = products.reduce((s, p) => s + (fixed.get(p.id) === undefined ? w(plan.productShare[p.id]) : 0), 0);
  return new Map(products.map((p) => [p.id, fixed.get(p.id) ?? (P > 0 ? (left * w(plan.productShare[p.id])) / P : 0)]));
}

/** Orders per day of every offer when the plan aims for `total`; a product none of whose offers sells brings none. */
function allocate(plan: Plan, products: readonly Product[], total: number): Map<string, number> {
  const out = new Map<string, number>();
  const wanted = productTargets(plan, products, total);
  for (const p of products) {
    const orders = wanted.get(p.id)!;
    const own = p.offers.reduce((s, o) => s + (typed(plan.offerOrders, o.id) ?? 0), 0);
    const O = p.offers.reduce((s, o) => s + (typed(plan.offerOrders, o.id) === undefined ? w(plan.offerShare[o.id]) : 0), 0);
    for (const o of p.offers) {
      out.set(o.id, typed(plan.offerOrders, o.id) ?? (O > 0 ? (Math.max(0, orders - own) * w(plan.offerShare[o.id])) / O : 0));
    }
  }
  return out;
}

/** Orders per day that bring `gross` SAR a day (incl. VAT): sales only ever grow with orders, so it is searched for. */
function ordersForSales(gross: number, salesAt: (orders: number) => number): number {
  if (!(gross > 0)) return 0;
  let hi = 1;
  while (salesAt(hi) < gross && hi < 1e7) hi *= 2;
  if (salesAt(hi) < gross) return 0;
  let lo = 0;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (salesAt(mid) < gross) lo = mid;
    else hi = mid;
  }
  return hi;
}

export interface PlanResult {
  days: number;
  /** Orders per day the plan aims for; `offers.orders` is what its shares really place. */
  target: number;
  /** Every offer, in the setup's order; `share` is of all planned orders. */
  lines: Line[];
  /** The offers alone. */
  offers: Blend;
  /** What sells besides the offers; its costs count as COGS, and it gets no ad money of its own. */
  other: { gross: number; netRevenue: number; cogs: number; cml: number };
  /** Budget's extra costs. */
  extra: number;
  /** The whole plan: `contribution` and `profit` (CML) are after the extra costs. */
  total: Blend;
  /** Extra costs ÷ net revenue: COGS, ads, extra costs and CML add to 1. */
  extraPct: number;
  /** A CML goal even no ads at all would miss. */
  outOfReach: boolean;
}

export function computePlan(plan: Plan, products: readonly Product[], settings: Settings, extraPerDay = 0): PlanResult {
  const days = planDays(plan);
  const results = new Map(products.flatMap((p) => p.offers.map((o) => [o.id, evaluateOffer(p, o, settings)] as const)));
  const vatMul = 1 + settings.vatRate;

  const otherGross = plan.other ? plan.other.revenue / days : 0;
  const otherNet = (otherGross / vatMul) * settings.deliveryRate;
  const otherCml = otherNet * (plan.other?.margin ?? 0);

  let total = Math.max(0, plan.ordersPerDay);
  if (plan.goalBy === "revenue") {
    const salesAt = (n: number) => [...allocate(plan, products, n)].reduce((s, [id, orders]) => s + orders * results.get(id)!.paidGross, 0);
    total = ordersForSales((plan.revenueGoal ?? 0) / days - otherGross, salesAt);
  }
  const orders = allocate(plan, products, total);
  const placed = [...orders.values()].reduce((s, v) => s + v, 0);

  let lines: Line[] = products.flatMap((product) =>
    product.offers.map((offer) => {
      const n = orders.get(offer.id) ?? 0;
      return { product, offer, orders: n, share: placed > 0 ? n / placed : 0, r: results.get(offer.id)! };
    }),
  );

  let outOfReach = false;
  if (plan.adBy === "cml" && placed > 0) {
    // What the goal leaves for ads, shared over the offers by the revenue each brings.
    const b = blend(lines, settings);
    const keep = (plan.cmlGoal ?? 0) * (b.netRevenue + otherNet);
    const ads = b.contribution + otherCml - extraPerDay - keep;
    outOfReach = ads < 0;
    lines = lines.map((l) => {
      if (!(l.orders > 0)) return l;
      const net = l.orders * l.r.deliveryRate * l.r.netRevenue;
      const spend = b.netRevenue > 0 ? (Math.max(0, ads) * net) / b.netRevenue : 0;
      return { ...l, r: evaluateOffer(l.product, l.offer, settings, { cpaUsd: spend / l.orders / settings.usdToSar }) };
    });
  }

  const offers = blend(lines, settings);
  const netRevenue = offers.netRevenue + otherNet;
  const gross = offers.gross + otherGross;
  const cogs = offers.cogs + otherNet - otherCml;
  const contribution = offers.contribution + otherCml - extraPerDay;
  const profit = contribution - offers.adSpend;
  const share = (x: number) => (netRevenue === 0 ? 0 : x / netRevenue);
  const roas = (x: number) => (offers.adSpend > 0 ? x / offers.adSpend : x > 0 ? Infinity : 0);
  return {
    days,
    target: total,
    lines,
    offers,
    other: { gross: otherGross, netRevenue: otherNet, cogs: otherNet - otherCml, cml: otherCml },
    extra: extraPerDay,
    total: {
      ...offers,
      gross,
      netRevenue,
      cogs,
      contribution,
      profit,
      margin: share(profit),
      cogsPct: share(cogs),
      marketingPct: share(offers.adSpend),
      platformRoas: roas(gross),
      accountantRoas: roas(netRevenue),
    },
    extraPct: share(extraPerDay),
    outOfReach,
  };
}

/** A plan's lines on their own, for what reads offers and nothing else. */
export function planLines(plan: Plan, products: readonly Product[], settings: Settings, extraPerDay = 0): Line[] {
  return computePlan(plan, products, settings, extraPerDay).lines;
}

/** Whether the plan sells anything at all. */
export function planSells(r: PlanResult): boolean {
  return r.offers.orders > 0 || r.other.gross > 0;
}

/** The plan a setup uses: one per setup since 2026-12-25 (older documents may still hold others). */
export function planOf(data: { plans: readonly Plan[]; activePlanId: string }): Plan | null {
  return data.plans.find((p) => p.id === data.activePlanId) ?? data.plans[0] ?? null;
}
