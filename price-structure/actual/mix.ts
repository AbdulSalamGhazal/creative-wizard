/**
 * Pricing · Results' sales mix (2026-12-29): each product's share of what
 * sold in the range, beside the share the plan gave it. Pure.
 *
 * 100% is the product lines added up, so the shares always add to 100%: an
 * order with two products counts once in each, as the products table counts,
 * and shipping fees and orders without products stay out. Never a mean of
 * shares: every share is a line's own sum over the sum of the lines.
 */

export const MIX_MEASURES = ["orders", "revenue"] as const;
export type MixMeasure = (typeof MIX_MEASURES)[number];

/** What the mix reads of a product row. */
export interface MixProduct {
  key: string;
  name: string;
  colorSlot: number | null;
  orders: number;
  revenue: number;
  /** Null when the plan gives it nothing. */
  planOrders: number | null;
  planRevenue: number | null;
}

export interface MixLine {
  key: string;
  name: string;
  colorSlot: number | null;
  value: number;
  /** Null when nothing sold at all. */
  share: number | null;
  /** Null when the plan gives it nothing. */
  planShare: number | null;
}

export interface SalesMix {
  /** The product lines added up. */
  total: number;
  /** The plan's own total; null when nothing was planned. */
  planTotal: number | null;
  /** With a plan: its products, the biggest seller first. Without one: every product that sold. */
  lines: MixLine[];
  /**
   * What sold outside the plan, as one line over its products. In net revenue
   * it is held against the plan's "other products"; that line has no orders,
   * so in orders nothing is beside it. Null when there is nothing on either side.
   */
  outside: { value: number; share: number | null; planShare: number | null; lines: MixLine[] } | null;
}

const part = (value: number, total: number): number | null => (total > 0 ? value / total : null);

/**
 * `planned`: whether the range has a plan at all. `otherPlan`: what the plan
 * expects from its "other products" in this measure (net revenue; it has no orders).
 */
export function salesMix(products: readonly MixProduct[], measure: MixMeasure, planned: boolean, otherPlan: number): SalesMix {
  const sold = (p: MixProduct) => Math.max(0, measure === "orders" ? p.orders : p.revenue);
  const plan = (p: MixProduct) => (planned ? (measure === "orders" ? p.planOrders : p.planRevenue) : null);
  const total = products.reduce((s, p) => s + sold(p), 0);
  const other = planned ? Math.max(0, otherPlan) : 0;
  const planTotal = products.reduce((s, p) => s + Math.max(0, plan(p) ?? 0), 0) + other;

  const line = (p: MixProduct): MixLine => {
    const mine = plan(p);
    return { key: p.key, name: p.name, colorSlot: p.colorSlot, value: sold(p), share: part(sold(p), total), planShare: mine === null ? null : part(Math.max(0, mine), planTotal) };
  };
  const bySize = (x: MixLine, y: MixLine) => y.value - x.value || (y.planShare ?? 0) - (x.planShare ?? 0);

  if (!planned) {
    return { total, planTotal: null, lines: products.filter((p) => sold(p) > 0).map(line).sort(bySize), outside: null };
  }
  const lines = products.filter((p) => plan(p) !== null).map(line).sort(bySize);
  const out = products.filter((p) => plan(p) === null && sold(p) > 0).map(line).sort(bySize);
  const value = out.reduce((s, l) => s + l.value, 0);
  const outside = out.length > 0 || other > 0 ? { value, share: part(value, total), planShare: other > 0 ? part(other, planTotal) : null, lines: out } : null;
  return { total, planTotal, lines, outside };
}
