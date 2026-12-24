import { marginOf, productOrdersPace, type ActualResult, type BridgeStep, type DayCml, type Money, type OpenDay } from "@/price-structure/actual/engine";

/**
 * The `get_actual_cml` payload (2026-11-27, user decision: the user's Claude
 * reads actual CML). A pure projection of the SAME `computeActual` result the
 * Pricing · CML page and Plan · vs actual draw — no arithmetic here beyond rounding — so the
 * tool and the page can never state two numbers. CML is WITHHELD (null, with
 * the reason) exactly when the page shows "Incomplete": a delivered or open
 * unit has no cost, or an order carries no products.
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

export function actualCmlPayload(
  r: ActualResult,
  version: { id: string; name: string },
  plan: { id: string; name: string } | null,
  days: readonly DayCml[] = [],
  /**
   * The same engine over the days whose ads are uploaded (2026-12-05): every
   * margin is read from it, as both pages do. Absent = every day has its ads.
   */
  covered: { m: ActualResult; missing: readonly string[] } = { m: r, missing: [] },
): Record<string, unknown> {
  const withheld = !r.complete;
  const m = covered.m;
  // The page hides every margin while ANY sold unit in the RANGE has no cost
  // (2026-12-06); the MCP withholds exactly what the page hides.
  const mWithheld = withheld || !m.complete;
  const pct = (v: number | null) => (v === null || mWithheld ? null : r4(v));
  const marginByKey = new Map(m.products.map((p) => [p.key, p.margin]));
  const cmpById = new Map(m.planCompare.map((c) => [c.id, c]));
  const planMargin = m.plan ? marginOf(m.plan.netRevenue, m.plan.cogs, m.plan.adSpend, m.plan.cml).cml : null;
  return {
    margins: {
      days_without_ads: covered.missing,
      cml_margin: pct(m.cmlPct),
      cogs_pct: pct(m.cogsPct),
      ad_pct: pct(m.adPct),
      extra_costs_pct: pct(m.extraPct),
      plan_cml_margin: planMargin === null ? null : r4(planMargin),
    },
    needs_adjusting_most: r.planCompare.find((c) => c.id === r.needsAdjusting)?.name ?? null,
    currency: "SAR, before VAT (store totals marked incl_vat include it)",
    version: { id: version.id, name: version.name },
    plan: plan ? { id: plan.id, name: plan.name } : null,
    days: r.days,
    complete: r.complete,
    incomplete_because: withheld
      ? {
          uncosted_units: r.uncostedUnits,
          uncosted_products: r.uncostedProducts,
          orders_without_products: r.ordersWithoutProducts,
        }
      : null,
    cml: withheld ? null : r2(r.cml),
    cml_settled: withheld ? null : r2(r.settledCml),
    cml_expected: withheld ? null : r2(r.expectedCml),
    cml_pct: withheld || r.cmlPct === null ? null : r4(r.cmlPct),
    net_revenue: r2(r.netRevenue),
    cogs: withheld ? null : r2(r.cogs),
    ad_spend: r2(r.adSpend),
    ad_spend_usd: r2(r.adSpendUsd),
    extra_costs: { total: r2(r.extraCosts), items: r.extraCostRows.map((c) => ({ name: c.name, spend: r2(c.spend) })) },
    cogs_pct: withheld || r.cogsPct === null ? null : r4(r.cogsPct),
    ad_pct: r.adPct === null ? null : r4(r.adPct),
    orders: r.counts,
    waterfall: {
      store_total_incl_vat: r2(r.storeTotalInclVat),
      vat: r2(r.vat),
      lost: r2(r.lostNet),
      open_expected_to_fail: r2(r.openFailNet),
      uploaded_expected_to_fail: r2(r.uploadedFailNet),
      net_revenue: r2(r.netRevenue),
      cogs: withheld ? null : r2(r.cogs),
      ad_spend: r2(r.adSpend),
      extra_costs: r2(r.extraCosts),
      cml: withheld ? null : r2(r.cml),
    },
    shipping_and_cod_fees: r2(r.fees),
    orders_without_products_net: r2(r.withoutProductsNet),
    // The brand's ONE delivery rate (Configuration → Brands) and the order
    // days it still projects onto (2026-12-05, `openDays`).
    delivery_rate: r4(r.deliveryRate),
    open_orders: {
      ...openDay(r.openTotal),
      by_order_day: r.open.map((d) => ({ day: d.day, ...openDay(d) })),
    },
    products: r.products.map((p) => ({
      product: p.name,
      skus: p.skus,
      unassigned: p.unassigned,
      plan_product: p.planProduct?.name ?? null,
      ...money(p),
      ad_spend: r2(p.adSpend),
      cml: withheld ? null : r2(p.cml),
      margin: (() => {
        const mg = marginByKey.get(p.key);
        return mg ? { cml: pct(mg.cml), cogs: pct(mg.cogs), ads: pct(mg.ads) } : null;
      })(),
      sold_as: p.buckets.map((b) => ({
        as: b.label,
        share: r4(b.share),
        plan_share: b.planShare === null ? null : r4(b.planShare),
        ...money(b),
      })),
    })),
    ad_spend_not_tied: r.adsNotTied.map((a) => ({ library_product: a.productName, spend: r2(a.spend) })),
    ad_spend_sharing: r.adSharing.map((a) => ({
      library_product: a.productName,
      spend: r2(a.spend),
      by: a.by,
      shared_by: a.parts.map((x) => ({ product: x.name, share: r4(x.share), spend: r2(x.spend) })),
    })),
    // The page's "Orders vs plan": one order per product per order.
    product_orders: productOrdersPace(r).placed,
    orders_vs_plan: ((p) => (p === null ? null : r4(p)))(productOrdersPace(r).pace),
    plan_over_same_days: r.plan
      ? {
          orders: r2(r.plan.placed),
          delivered: r2(r.plan.delivered),
          net_revenue: r2(r.plan.netRevenue),
          cogs: r2(r.plan.cogs),
          ad_spend: r2(r.plan.adSpend),
          cml: r2(r.plan.cml),
        }
      : null,
    by_day: days.map((d) => ({
      day: d.day,
      orders: d.placed,
      net_revenue: r2(d.netRevenue),
      cogs: r2(d.cogs),
      ad_spend: r2(d.adSpend),
      extra_costs: r2(d.extraCosts),
      cml: d.complete ? r2(d.cml) : null,
      cml_margin: d.complete && d.margin !== null ? r4(d.margin) : null,
      ads_uploaded: d.adsUploaded,
    })),
    plan_vs_actual: r.planCompare.map((c) => ({
      plan_product: c.name,
      store_products: c.storeProducts,
      plan: { orders: r2(c.plan.placed), delivered: r2(c.plan.delivered), net_revenue: r2(c.plan.netRevenue), ad_spend: r2(c.plan.adSpend), cml: r2(c.plan.cml) },
      actual: {
        orders: r2(c.actual.placed),
        delivered: r2(c.actual.delivered),
        net_revenue: r2(c.actual.netRevenue),
        ad_spend: r2(c.actual.adSpend),
        cml: withheld ? null : r2(c.actual.cml),
      },
      orders_vs_plan: c.pace === null ? null : r4(c.pace),
      share_of_orders: { plan: r4(c.planShare), actual: r4(c.actualShare) },
      cml_margin: { plan: cmpById.get(c.id)?.planMargin ?? c.planMargin, actual: pct(cmpById.get(c.id)?.actualMargin ?? null) },
      orders_by_sold_as: c.buckets.map((b) => ({
        as: b.label,
        plan: r2(b.planPlaced),
        actual: r2(b.actualPlaced),
        plan_share: r4(b.planShare),
        actual_share: r4(b.actualShare),
      })),
    })),
    plan_bridge: r.bridge ? r.bridge.map((s) => ({ step: BRIDGE_KEYS[s.key], value: r2(s.value) })) : null,
    plan_bridge_unavailable: r.bridgeUnavailable,
  };
}
