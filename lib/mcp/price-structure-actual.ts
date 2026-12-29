import type { ActualResult, BridgeStep, Money, OpenDay } from "@/price-structure/actual/engine";
import type { PlanSide } from "@/price-structure/actual/planned";
import type { MixLine, SalesMix } from "@/price-structure/actual/mix";
import type { Figure, results } from "@/price-structure/actual/results";

/**
 * The `get_actual_cml` payload (2026-11-27, user decision: the user's Claude
 * reads actual CML). A pure projection of what Pricing · Results draws
 * (`results`) — no arithmetic here beyond rounding — so the tool and the page
 * can never state two numbers. CML and every share are WITHHELD (null, with
 * the reason) exactly when the page shows "Incomplete".
 */

const BRIDGE_KEYS: Record<BridgeStep["key"], string> = {
  plan: "plan",
  volume: "volume",
  mix: "mix",
  delivery: "delivery",
  price: "price",
  cogs: "cogs",
  ads: "ads",
  extraCosts: "extra_costs",
  notInPlan: "not_in_plan",
  actual: "actual",
};

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const r4n = (v: number | null | undefined) => (v === null || v === undefined ? null : r4(v));
const r2n = (v: number | null | undefined) => (v === null || v === undefined ? null : r2(v));

function money(m: Money) {
  return {
    orders_placed: r2(m.placed),
    orders_delivered_expected: r2(m.delivered),
    units: m.units,
    net_revenue: r2(m.revenue),
    cogs: r2(m.cogs),
    uncosted_units: m.uncostedUnits,
  };
}

function openDay(d: Omit<OpenDay, "day">) {
  return {
    orders_placed: d.placed,
    delivered: d.delivered,
    lost: d.lost,
    open: d.open,
    still_expected_to_fail: r2(d.projectedFail),
    counts_at: r4(d.factor),
    open_net: r2(d.openNet),
    expected_net: r2(d.expectedNet),
  };
}

const side = (p: PlanSide) => ({
  orders: r2(p.placed),
  delivered: r2(p.delivered),
  net_revenue: r2(p.netRevenue),
  cogs: r2(p.cogs),
  ad_spend: r2(p.adSpend),
  extra_costs: r2(p.extraCosts),
  cml: r2(p.cml),
});

const mixLine = (l: MixLine) => ({ product: l.name, value: r2(l.value), share: r4n(l.share), plan_share: r4n(l.planShare) });
/** The page's Sales mix: shares of the product lines added up, the plan's beside them. */
const salesMix = (m: SalesMix) => ({
  total: r2(m.total),
  plan_total: r2n(m.planTotal),
  products: m.lines.map(mixLine),
  not_in_the_plan: m.outside
    ? { value: r2(m.outside.value), share: r4n(m.outside.share), plan_share_of_other_products: r4n(m.outside.planShare), products: m.outside.lines.map(mixLine) }
    : null,
});

export function actualCmlPayload({ model, all: r, covered, planned }: ReturnType<typeof results>): Record<string, unknown> {
  const withheld = model.withheld !== null;
  const hide = (v: number) => (withheld ? null : r2(v));
  const share = (v: number | null | undefined) => (withheld ? null : r4n(v));
  const figure = (f: Figure, round: (v: number | null) => number | null) => ({ actual: round(f.value), plan: round(f.plan), period_before: round(f.prev) });
  const row = new Map(r.products.map((p) => [p.key, p]));
  const f = model.figures;
  const sharing = (a: ActualResult["adSharing"][number]) => ({
    library_product: a.productName,
    spend: r2(a.spend),
    by: a.by,
    shared_by: a.parts.map((x) => ({ product: x.name, share: r4(x.share), spend: r2(x.spend) })),
  });
  return {
    currency: "SAR, before VAT (store totals marked incl_vat include it)",
    headline: {
      cml_pct: figure(f.cmlPct, r4n),
      net_revenue: figure(f.netRevenue, r2n),
      cogs_pct: figure(f.cogsPct, r4n),
      ad_pct: figure(f.adPct, r4n),
      extra_costs_pct: figure(f.extraPct, r4n),
      cml: figure(f.cml, r2n),
      orders: figure(f.orders, r2n),
      days_without_ads: model.missingAds,
    },
    plan_from: { compared_with: model.against === "then" ? "the setup live on each day" : "the current live setup on every day", setups: model.setups },
    ad_spend_shared_by: model.adShareMode === "revenue" ? "revenue" : "advertising",
    complete: !withheld,
    incomplete_because: model.withheld
      ? {
          uncosted_units: model.withheld.units,
          uncosted_products: model.withheld.products,
          orders_without_products: model.withheld.ordersWithoutProducts,
        }
      : null,
    whole_range: {
      cml: hide(r.cml),
      cml_settled: hide(r.settledCml),
      cml_expected: hide(r.expectedCml),
      cogs: hide(r.cogs),
      ad_spend: r2(r.adSpend),
      ad_spend_usd: r2(r.adSpendUsd),
      extra_costs: { total: r2(r.extraCosts), items: r.extraCostRows.map((c) => ({ name: c.name, spend: r2(c.spend) })) },
      store_total_incl_vat: r2(r.storeTotalInclVat),
      vat: r2(r.vat),
      lost: r2(r.lostNet),
      open_expected_to_fail: r2(r.openFailNet + r.uploadedFailNet),
      net_revenue: r2(r.netRevenue),
      shipping_and_cod_fees: r2(r.fees),
      orders_without_products_net: r2(r.withoutProductsNet),
      plan: planned ? side(planned.total) : null,
    },
    orders: r.counts,
    delivery_rate: r4(r.deliveryRate),
    open_orders: { ...openDay(r.openTotal), by_order_day: r.open.map((d) => ({ day: d.day, ...openDay(d) })) },
    by_day: model.days.map((d) => ({
      day: d.day,
      orders: d.orders,
      net_revenue: r2(d.netRevenue),
      cogs: d.complete ? r2(d.cogs) : null,
      ad_spend: r2(d.adSpend),
      extra_costs: r2(d.extraCosts),
      cml: d.complete ? r2(d.cml) : null,
      cml_pct: d.complete && d.netRevenue > 0 ? r4(d.cml / d.netRevenue) : null,
      ads_uploaded: d.adsUploaded,
      plan: d.plan ? { net_revenue: r2(d.plan.netRevenue), cml: r2(d.plan.cml), cml_pct: d.plan.netRevenue > 0 ? r4(d.plan.cml / d.plan.netRevenue) : null } : null,
    })),
    products: model.products.map((p) => ({
      product: p.name,
      orders: r2(p.orders),
      orders_planned: r2n(p.planOrders),
      net_revenue: r2(p.revenue),
      net_revenue_planned: r2n(p.planRevenue),
      cogs_pct: share(p.margin.cogs),
      ad_pct: share(p.margin.ads),
      cml_pct: share(p.margin.cml),
      cml_pct_planned: r4n(p.planMargin?.cml),
      cml: hide(p.cml),
      sold_as: p.buckets.map((b) => ({ as: b.label, orders: r2(b.orders), share: r4(b.share), plan_share: r4n(b.planShare) })),
    })),
    sold_but_not_planned: model.notInPlan,
    // Shares of what sold beside the plan's shares: by orders, and by net revenue.
    sales_mix: { by_orders: salesMix(model.mix.orders), by_net_revenue: salesMix(model.mix.revenue) },
    needs_adjusting_most: model.needsAdjusting
      ? { product: model.needsAdjusting.name, cml_vs_plan_sar: Math.round(model.needsAdjusting.gap) }
      : null,
    // Per Store product: its SKUs, units and money, where several count toward one planned product.
    store_products: [...row.values()].map((p) => ({
      product: p.name,
      skus: p.skus,
      unassigned: p.unassigned,
      plan_product: p.planProduct?.name ?? null,
      ...money(p),
      ad_spend: r2(p.adSpend),
      cml: hide(p.cml),
    })),
    ad_spend_not_tied: covered.adsNotTied.map((a) => ({ library_product: a.productName, spend: r2(a.spend) })),
    ad_spend_sharing: model.adShareMode === "ads" ? r.adSharing.map(sharing) : [],
    plan_bridge: model.bridge ? model.bridge.map((s) => ({ step: BRIDGE_KEYS[s.key], value: r2(s.value) })) : null,
    plan_bridge_unavailable: model.bridgeUnavailable,
  };
}
