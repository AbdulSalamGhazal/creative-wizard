import type { HomeBrandFigures, HomeCml, HomeMoney, HomeStats, HomeStoreStats } from "@/db/queries/home";
import type { RangeSide } from "@/lib/budget-range";
import { brandTotals, homeTotals, type HomeAccess } from "@/lib/home";
import type { HomeItem } from "@/lib/home-attention";

const r2 = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 100) / 100);
const r4 = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 10_000) / 10_000);

/** Budget's verdict on a figure, or nothing when there is no plan to hold it to. */
const against = (side: RangeSide) =>
  side.bar.plan > 0 && side.unplanned.months === 0
    ? { plan: r2(side.bar.plan), plan_to_date: r2(side.bar.planToDate), deviation: r4(side.bar.deviation), uploaded_through: side.through }
    : { plan: null, uploaded_through: side.through };

/** `get_home`: the page's own parts, cut to what the member may open. */
export function homePayload({
  see,
  money,
  cml,
  items,
  stats,
}: {
  see: HomeAccess;
  money: HomeMoney | null;
  cml: HomeCml | null;
  items: HomeItem[];
  stats: HomeStats;
}): Record<string, unknown> {
  const totals = money && homeTotals(money.model, see.plan);
  const y = money?.yesterday;
  const both = see.spend && see.revenue;
  return {
    ...(money && totals && see.spend
      ? {
          spend_usd: {
            actual: totals.spend,
            ...(see.plan ? against(money.model.card.spend) : {}),
            parts: Object.fromEntries(totals.parts.map((p) => [p.key === "costs" ? "extra_costs" : p.key, p.usd])),
          },
        }
      : {}),
    ...(money && totals && see.revenue
      ? { revenue_sar: { actual: totals.revenue, ...(see.plan ? against(money.model.card.revenue) : {}) } }
      : {}),
    ...(money && totals && both
      ? {
          roas: {
            actual: r2(totals.roas),
            ...(see.plan
              ? { plan: r2(money.model.card.roas.rangeTarget), plan_to_date: r2(money.model.card.roas.target) }
              : {}),
          },
          usd_to_sar_rate: money.rate,
        }
      : {}),
    ...(see.cml
      ? {
          cml: cml && {
            pct: r4(cml.pct),
            plan_pct: r4(cml.planPct),
            sar: r2(cml.sar),
            plan_sar: r2(cml.planSar),
            cogs_pct: r4(cml.split?.cogs ?? null),
            ads_pct: r4(cml.split?.ads ?? null),
            extra_costs_pct: r4(cml.split?.extra ?? null),
            incomplete_because: cml.withheld && (cml.withheld === "cost" ? "something sold has no cost" : "an order lists no products"),
            days_without_ads: cml.missingAds,
          },
        }
      : {}),
    ...(stats.orders
      ? { orders: { actual: stats.orders.now, period_before: stats.orders.before, yesterday: stats.orders.yesterday } }
      : {}),
    ...(see.cml
      ? { net_revenue_sar: cml && { actual: r2(cml.netRevenue.value), plan: r2(cml.netRevenue.plan), period_before: r2(cml.netRevenue.prev) } }
      : {}),
    ...(stats.adCostPerOrder
      ? { ad_cost_per_order_usd: { actual: r2(stats.adCostPerOrder.now), period_before: r2(stats.adCostPerOrder.before) } }
      : {}),
    ...(stats.store ? { store: { ...storeFigures(stats.store.now), period_before: storeFigures(stats.store.before) } } : {}),
    ...(stats.ads ? { ads_running_now: stats.ads.running, ...(stats.ads.tired === null ? {} : { ads_getting_tired: stats.ads.tired }) } : {}),
    period_before: stats.before,
    yesterday:
      y || cml
        ? {
            ...(y && see.spend ? { spend_usd: y.spendUsd, platforms_uploaded: `${y.uploaded} of ${y.running}` } : {}),
            ...(y && see.revenue ? { revenue_sar: y.revenueSar } : {}),
            ...(y && both ? { roas: r2(y.roas) } : {}),
            ...(cml ? { cml_pct: r4(cml.yesterdayPct) } : {}),
          }
        : null,
    by_day: money
      ? money.days.map((d) => ({
          day: d.day,
          ...(see.spend ? { ad_spend_usd: d.spendUsd, platforms_uploaded: `${d.uploaded} of ${d.running}` } : {}),
          ...(see.revenue ? { revenue_sar: d.revenueSar } : {}),
        }))
      : [],
    needs_attention: items,
  };
}

const storeFigures = (s: HomeStoreStats) => ({
  average_order_sar: r2(s.averageOrder),
  gross_profit_sar: r2(s.grossProfit),
  units_without_cost: s.unitsWithoutCost,
  delivered_pct: r4(s.deliveryRate),
  on_the_way_pct: r4(s.onTheWayShare),
  lost_pct: r4(s.lostShare),
  new_customers_pct: r4(s.newShare),
});

const brandLine = (f: Omit<HomeBrandFigures, "parts">, see: HomeAccess) => ({
  ...(see.revenue ? { orders: f.orders, revenue_sar: r2(f.revenue), average_order_sar: r2(f.averageOrder) } : {}),
  ...(see.cml ? { net_revenue_sar: r2(f.netRevenue), cml_pct: r4(f.cmlPct), cml_incomplete: f.cmlWithheld } : {}),
  ...(see.spend ? { spend_usd: r2(f.spend) } : {}),
  ...(see.spend && see.revenue ? { roas: r2(f.roas) } : {}),
  ...(see.spend && see.plan ? { spend_vs_plan: r4(f.spendDeviation) } : {}),
  ...(see.revenue && see.plan ? { revenue_vs_plan: r4(f.revenueDeviation) } : {}),
});

/** `get_brands_overview`: Home's "All your brands" part, the totals worked out as the page works them out. */
export function brandsPayload(
  brands: { id: string; name: string; figures: HomeBrandFigures }[],
  see: HomeAccess,
): Record<string, unknown> {
  const t = brandTotals(brands.map((b) => b.figures.parts));
  return {
    all_brands: {
      ...(see.revenue ? { orders: t.orders, revenue_sar: r2(t.revenue), average_order_sar: r2(t.averageOrder) } : {}),
      ...(see.cml ? { net_revenue_sar: r2(t.net), cml_pct: r4(t.cmlPct), brands_without_cml: t.cmlMissing } : {}),
      ...(see.spend ? { spend_usd: r2(t.spend) } : {}),
      ...(see.spend && see.revenue ? { roas: r2(t.roas) } : {}),
    },
    brands: brands.map((b) => ({ id: b.id, name: b.name, ...brandLine(b.figures, see) })),
  };
}
