import type { HomeCml, HomeMoney } from "@/db/queries/home";
import type { RangeSide } from "@/lib/budget-range";
import { homeTotals, type HomeAccess } from "@/lib/home";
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
}: {
  see: HomeAccess;
  money: HomeMoney | null;
  cml: HomeCml | null;
  items: HomeItem[];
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
