import type { VersionRow } from "@/db/queries/price-structure";
import { evaluateAll } from "@/price-structure/engine/all-offers";
import { blend, planLines } from "@/price-structure/engine/blend";
import { mechanicText } from "@/price-structure/engine/mechanics";
import { METRICS } from "@/price-structure/engine/metrics";
import { adCostText } from "@/price-structure/changes";
import { MONTH_DAYS } from "@/price-structure/compare";

/** Rounded for reading; null where the engine has no answer (÷ 0, out of reach). */
const n = (v: number, dp = 2): number | null => {
  if (!Number.isFinite(v)) return null;
  const f = 10 ** dp;
  return Math.round(v * f) / f;
};

/**
 * One Pricing setup as the Lab and Plan show it (2026-12-25): the same
 * `evaluateAll` and `blend` the pages run, so the two can't disagree.
 */
export function pricingSetupPayload(setup: VersionRow, all: readonly VersionRow[]) {
  const { data } = setup;
  const { rows, roasTarget } = evaluateAll(data);
  const plan = data.plans.find((p) => p.id === data.activePlanId) ?? data.plans[0] ?? null;
  const lines = plan ? planLines(plan, data.products, data.settings) : [];
  const b = plan ? blend(lines, data.settings) : null;
  const pct = (part: number, whole: number) => (whole > 0 ? n(part / whole, 4) : null);
  return {
    setup: { id: setup.id, name: setup.name, note: setup.notes || null, live: setup.liveSince !== null, live_since: setup.liveSince },
    setups: all.map((v) => ({ id: v.id, name: v.name, live: v.liveSince !== null })),
    vat_rate: data.settings.vatRate,
    delivery_rate: data.settings.deliveryRate,
    usd_to_sar_rate: data.settings.usdToSar,
    targets: data.targets.map((t) => ({
      metric: METRICS[t.metric].label,
      minimum_a: t.a,
      goal_b: t.b,
      better: METRICS[t.metric].higherIsBetter ? "higher" : "lower",
      on: t.enabled,
      drives_roas_needed: t.id === roasTarget?.id,
    })),
    products: data.products.map((p) => ({
      id: p.id,
      name: p.name,
      price_incl_vat: p.price,
      unit_cost: p.unitCost,
      unit_cost_from: p.storeProductId && !p.costTyped ? "store" : "typed",
      note: p.notes || null,
      offers: rows
        .filter((r) => r.product.id === p.id)
        .map(({ offer, r, overall, roasA, roasB, cpaA, cpaB }) => ({
          name: offer.name,
          type: mechanicText(offer.mechanic),
          extra_coupon: offer.couponDiscount || null,
          units: r.units,
          customer_pays_incl_vat: n(r.paidGross),
          net_revenue: n(r.netRevenue),
          cogs: n(r.cogs),
          marketing: n(r.marketing),
          cml: n(r.profit),
          cml_margin: n(r.margin, 4),
          ad_cost_set_as: adCostText(offer),
          cost_per_placed_order_usd: n(r.cpaUsd),
          platform_roas: n(r.platformRoas),
          roas_needed: roasTarget ? { a: n(roasA), b: n(roasB) } : null,
          max_cost_per_order_usd: roasTarget ? { a: n(cpaA), b: n(cpaB) } : null,
          status: overall === "b" ? "reaches B" : overall === "a" ? "reaches A" : overall === "miss" ? "misses A" : null,
        })),
    })),
    plan:
      plan && b
        ? {
            name: plan.name,
            orders_per_day: plan.ordersPerDay,
            over_days: MONTH_DAYS,
            orders: n(b.orders * MONTH_DAYS, 0),
            delivered_orders: n(b.delivered * MONTH_DAYS, 0),
            units: n(b.units * MONTH_DAYS, 0),
            net_revenue: n(b.netRevenue * MONTH_DAYS, 0),
            ad_spend: n(b.adSpend * MONTH_DAYS, 0),
            ad_spend_usd: n((b.adSpend * MONTH_DAYS) / data.settings.usdToSar, 0),
            cml: n(b.profit * MONTH_DAYS, 0),
            cml_margin: n(b.margin, 4),
            platform_roas: n(b.platformRoas),
            mix: lines
              .filter((l) => l.share > 0)
              .map((l) => ({
                product: l.product.name,
                offer: l.offer.name,
                share_of_orders: n(l.share, 4),
                share_of_ad_spend: pct(l.orders * l.r.adSpend, b.adSpend),
              })),
          }
        : null,
  };
}
