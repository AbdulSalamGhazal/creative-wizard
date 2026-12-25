import type { VersionRow } from "@/db/queries/price-structure";
import { evaluateAll } from "@/price-structure/engine/all-offers";
import { mechanicText } from "@/price-structure/engine/mechanics";
import { METRICS } from "@/price-structure/engine/metrics";
import { computePlan, planDates, planExtraPerDay, planOf, planSells, type ExtraDay } from "@/price-structure/engine/plan";
import { roasFor } from "@/price-structure/engine/blend";
import { isRoasTargetMetric } from "@/price-structure/engine/targets";
import { adCostText } from "@/price-structure/changes";

/** Rounded for reading; null where the engine has no answer (÷ 0, out of reach). */
const n = (v: number, dp = 2): number | null => {
  if (!Number.isFinite(v)) return null;
  const f = 10 ** dp;
  return Math.round(v * f) / f;
};

/**
 * One Pricing setup as the Lab and Plan show it (2026-12-25): the same
 * `evaluateAll` and `computePlan` the pages run, so the two can't disagree.
 * `extras` = Budget's planned extra costs over the plan's dates.
 */
export function pricingSetupPayload(setup: VersionRow, all: readonly VersionRow[], extras: readonly ExtraDay[] = []) {
  const { data } = setup;
  const { rows, roasTarget } = evaluateAll(data);
  const plan = planOf(data);
  const r = plan ? computePlan(plan, data.products, data.settings, planExtraPerDay(plan, extras)) : null;
  const needed = (level: "a" | "b") => (r && roasTarget && isRoasTargetMetric(roasTarget.metric) ? n(roasFor(r.total, roasTarget.metric, roasTarget[level])) : null);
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
      plan && r
        ? {
            dates: planDates(plan),
            over_days: r.days,
            starts_from: plan.goalBy === "revenue" ? { revenue_incl_vat: plan.revenueGoal ?? 0 } : { orders_per_day: plan.ordersPerDay },
            ad_spend_from: plan.adBy === "cml" ? { cml_target: plan.cmlGoal ?? 0, out_of_reach: r.outOfReach } : "each offer's own ad cost",
            sells: planSells(r),
            revenue_target_incl_vat: n(r.total.gross * r.days, 0),
            ad_spend_target: n(r.total.adSpend * r.days, 0),
            ad_spend_target_usd: n((r.total.adSpend * r.days) / data.settings.usdToSar, 0),
            orders: n(r.total.orders * r.days, 0),
            delivered_orders: n(r.total.delivered * r.days, 0),
            units: n(r.total.units * r.days, 0),
            net_revenue: n(r.total.netRevenue * r.days, 0),
            cogs: n(r.total.cogs * r.days, 0),
            extra_costs: n(r.extra * r.days, 0),
            cml: n(r.total.profit * r.days, 0),
            cml_margin: n(r.total.margin, 4),
            platform_roas: n(r.total.platformRoas),
            roas_needed: roasTarget ? { a: needed("a"), b: needed("b") } : null,
            other_products: plan.other ? { revenue_incl_vat: plan.other.revenue, cml_margin: plan.other.margin } : null,
            mix: r.lines
              .filter((l) => l.orders > 0)
              .map((l) => ({
                product: l.product.name,
                offer: l.offer.name,
                orders: n(l.orders * r.days, 0),
                units: n(l.orders * r.days * l.r.deliveryRate * l.r.units, 0),
                share_of_orders: n(l.share, 4),
                share_of_ad_spend: pct(l.orders * l.r.adSpend, r.total.adSpend),
              })),
          }
        : null,
  };
}
