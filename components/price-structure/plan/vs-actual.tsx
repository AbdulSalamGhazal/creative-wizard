"use client";

import { useId, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Coins, Crosshair, Package } from "lucide-react";
import Link from "@/components/nav/link";
import { MetricCard } from "@/components/overview/metric-card";
import { Callout } from "@/components/ui/callout";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { Switch } from "@/components/ui/switch";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { FilterShell } from "@/components/filters/filter-shell";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { useNavTransition } from "@/lib/nav-progress";
import { useRouter } from "@/lib/brand-nav";
import type { DateRangeValue } from "@/lib/date-presets";
import { computeActual, daysWithoutAds, marginOf, productOrdersPace, withoutDays, type ActualResult, type BridgeStep } from "@/price-structure/actual/engine";
import type { ActualFacts } from "@/price-structure/actual/facts";
import type { Plan, VersionData } from "@/price-structure/engine/types";
import { int0, pct1, pp1, signedPct1 } from "@/price-structure/format";
import { MissingAdsCallout } from "../actual/cml-view";
import { StepBars, type StepBar } from "../actual/step-bars";
import { PART_COLOR, productColor } from "../palette";
import { SectionCard } from "../section-card";

const BRIDGE_LABEL: Record<BridgeStep["key"], string> = {
  plan: "Plan CML, same days",
  volume: "Orders",
  mix: "Product mix",
  delivery: "Delivery rate",
  price: "Prices sold",
  cogs: "Unit costs",
  ads: "Ad spend",
  extraCosts: "Extra costs",
  notInPlan: "Not in the plan",
  actual: "Actual CML",
};
const BRIDGE_TIP: Partial<Record<BridgeStep["key"], string>> = {
  volume: "More or fewer orders of the planned products than the plan, at the plan's mix and prices.",
  mix: "A different share of products, discounts and multi-unit orders than the plan.",
  delivery: "More or fewer of those orders delivered than the plan assumed.",
  price: "What each delivered order really brought in (sale prices, coupons, offers) against the plan's price.",
  cogs: "The real unit costs on each order's day against the version's unit costs.",
  ads: "Real ad spend against the plan's CPA or ROAS.",
  extraCosts: "Influencer deals, partnership ads and the like, from Budget. A Pricing plan holds none.",
  notInPlan: "Shipping and COD fees, products the plan doesn't have, ways of selling it doesn't plan (a discount bracket or 2+ units), and orders without products.",
};

/**
 * A signed gap in the direction colour: ahead blue when better than plan,
 * behind amber when worse. The words stay for screen readers.
 */
function Gap({ value, text }: { value: number | null; text: string }) {
  if (value === null || !Number.isFinite(value)) return null;
  const good = Math.abs(value) < 1e-9 ? null : value > 0;
  return (
    <span className={good === null ? "tabular-nums" : good ? "tabular-nums text-ahead" : "tabular-nums text-behind"}>
      {text}
      {good !== null && <span className="sr-only">{good ? " ahead of plan" : " behind plan"}</span>}
    </span>
  );
}
const Pace = ({ v }: { v: number | null }) => <Gap value={v} text={signedPct1(v)} />;
const Pts = ({ v }: { v: number | null }) => <Gap value={v} text={pp1(v)} />;

/**
 * Plan · vs actual (2026-12-04; percent first 2026-12-05): two questions,
 * answered first — how far is the store from the plan, and which product
 * needs adjusting most (the one furthest behind its planned orders, user
 * decision). Orders count every day of the range; margins leave out the days
 * whose ads aren't uploaded. The plan is its orders per day × the days (flat).
 */
export function PlanVsActual({
  facts,
  from,
  to,
  resolvedRange,
  data,
  plan,
}: {
  facts: ActualFacts;
  from: string | null;
  to: string | null;
  resolvedRange: DateRangeValue;
  data: VersionData;
  plan: Plan;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const [, startNav] = useNavTransition();
  const model = useMemo(() => {
    const r = computeActual(facts, data, plan);
    const missing = daysWithoutAds(facts);
    const m = missing.length > 0 ? computeActual(withoutDays(facts, missing), data, plan) : r;
    return { r, m, missing };
  }, [facts, data, plan]);

  function setRange(nf: string | null, nt: string | null) {
    const p = new URLSearchParams(sp.toString());
    if (nf) p.set("from", nf);
    else p.delete("from");
    if (nt) p.set("to", nt);
    else p.delete("to");
    startNav(() => router.push(`?${p.toString()}`, { scroll: false }));
  }

  return (
    <>
      <FilterShell
        filters={[]}
        tier1={({ fullWidth }) => (
          <DateRangePicker from={from} to={to} onChange={setRange} remember fullWidth={fullWidth} fallback={resolvedRange} />
        )}
      />
      {!model.r.plan ? (
        <Callout tone="info" size="md">
          The plan <bdi>{plan.name}</bdi> has no orders per day yet.
        </Callout>
      ) : facts.orders.length === 0 && facts.adSpend.length === 0 ? (
        <Callout tone="info" size="md">
          No store orders or ad spend in this range.
        </Callout>
      ) : (
        <VsBody {...model} planName={plan.name} />
      )}
    </>
  );
}

function VsBody({ r, m, missing, planName }: { r: ActualResult; m: ActualResult; missing: string[]; planName: string }) {
  const p = r.plan!;
  // Withheld while ANY sold unit in the RANGE has no cost (user decision,
  // 2026-12-06) — not only on the days with ads (`m`): r's CML and COGS money
  // showed beside the "withheld" callout when today sold an uncosted SKU.
  const withheld = !r.complete || !m.complete;
  // Orders as the plan counts them: one per product sold (an order of two products is two).
  const { placed, pace } = productOrdersPace(r);
  const planMargin = m.plan ? marginOf(m.plan.netRevenue, m.plan.cogs, m.plan.adSpend, m.plan.cml).cml : null;
  const marginGap = planMargin !== null && m.cmlPct !== null ? m.cmlPct - planMargin : null;
  const worst = r.planCompare.find((c) => c.id === r.needsAdjusting) ?? null;
  const unlinked = r.products.filter((x) => !x.planProduct && x.placed > 0);
  return (
    <>
      {withheld && (
        <Callout tone="warn" size="md">
          CML is withheld until every sold product has a cost.{" "}
          <Link href="/store/products" className="text-brand hover:underline">
            Add the costs
          </Link>
        </Callout>
      )}
      <MissingAdsCallout missing={missing} />
      <div className="grid grid-cols-1 gap-3 @2xl/main:grid-cols-3">
        <MetricCard
          label="Orders vs plan"
          icon={Package}
          value={signedPct1(pace)}
          figure={
            <span className="font-display text-[2.6rem] leading-none">
              <Pace v={pace} />
            </span>
          }
          caption={
            <span className="tabular-nums">
              {int0(placed)} · plan {int0(p.placed)}
            </span>
          }
          hideBreakdown
        />
        <MetricCard
          label="CML margin"
          icon={Coins}
          value={withheld ? "Incomplete" : pct1(m.cmlPct)}
          caption={
            withheld || planMargin === null ? undefined : (
              <>
                <Pts v={marginGap} /> <span className="tabular-nums">· plan {pct1(planMargin)}</span>
              </>
            )
          }
          hideBreakdown
        />
        <MetricCard
          label="Needs adjusting most"
          icon={Crosshair}
          value={worst ? worst.name : "None behind plan"}
          caption={
            worst ? (
              <>
                orders <Pace v={worst.pace} /> ·{" "}
                <span className="tabular-nums">
                  share {pct1(worst.actualShare)} vs {pct1(worst.planShare)}
                </span>
              </>
            ) : undefined
          }
          hideBreakdown
        />
      </div>
      {unlinked.length > 0 && (
        <Callout tone="info" size="md">
          {unlinked.length === 1 ? "1 product sold" : `${unlinked.length} products sold`} with no Pricing product (
          {unlinked.slice(0, 3).map((x, i) => (
            <span key={x.key}>
              {i > 0 ? ", " : ""}
              <bdi>{x.name}</bdi>
            </span>
          ))}
          {unlinked.length > 3 ? ", …" : ""}): they count under Not in the plan.{" "}
          <Link href="/store/products" className="text-brand hover:underline">
            Set their Plan product
          </Link>
        </Callout>
      )}
      <ByPlanProduct r={r} m={m} withheld={withheld} placed={placed} pace={pace} marginGap={marginGap} planName={planName} />
      <Bridge r={r} planName={planName} />
    </>
  );
}

type VRow =
  | {
      kind: "product";
      key: string;
      name: string;
      sub: string;
      color: string;
      worst: boolean;
      actualPlaced: number;
      planPlaced: number;
      pace: number | null;
      actualShare: number;
      planShare: number;
      margin: number | null;
      marginGap: number | null;
    }
  | { kind: "bucket"; key: string; name: string; actualPlaced: number; planPlaced: number; pace: number | null; actualShare: number; planShare: number }
  | { kind: "other"; key: string; name: string; actualPlaced: number; actualShare: number };

/**
 * One row per planned product, worst first: its orders against the plan, its
 * share of all orders against the plan's, and its CML margin against the
 * plan's. "Break down by offer" opens each into how it sold.
 */
function ByPlanProduct({
  r,
  m,
  withheld,
  placed,
  pace,
  marginGap,
  planName,
}: {
  r: ActualResult;
  m: ActualResult;
  withheld: boolean;
  placed: number;
  pace: number | null;
  marginGap: number | null;
  planName: string;
}) {
  const [byOffer, setByOffer] = useState(false);
  const switchId = useId();
  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [];
    const marginOfId = new Map(m.planCompare.map((c) => [c.id, c]));
    let matched = 0;
    for (const c of r.planCompare) {
      matched += c.actual.placed;
      const mc = marginOfId.get(c.id);
      const margin = mc?.actualMargin ?? null;
      const planM = mc?.planMargin ?? c.planMargin;
      out.push({
        kind: "product",
        key: c.id,
        name: c.name,
        sub: c.storeProducts.length === 0 ? "nothing sold" : c.storeProducts.length === 1 ? c.storeProducts[0]! : `${c.storeProducts.length} store products`,
        color: productColor(c.colorSlot),
        worst: c.id === r.needsAdjusting,
        actualPlaced: c.actual.placed,
        planPlaced: c.plan.placed,
        pace: c.pace,
        actualShare: c.actualShare,
        planShare: c.planShare,
        margin,
        marginGap: margin !== null && planM !== null ? margin - planM : null,
      });
      if (byOffer)
        for (const b of c.buckets)
          out.push({
            kind: "bucket",
            key: `${c.id}:${b.key}`,
            name: b.label,
            actualPlaced: b.actualPlaced,
            planPlaced: b.planPlaced,
            pace: b.planPlaced > 0 ? b.actualPlaced / b.planPlaced - 1 : null,
            actualShare: b.actualShare,
            planShare: b.planShare,
          });
    }
    if (placed - matched > 0) out.push({ kind: "other", key: "other", name: "Not in the plan", actualPlaced: placed - matched, actualShare: placed === 0 ? 0 : (placed - matched) / placed });
    return out;
  }, [r, m, placed, byOffer]);

  const columns: DataColumn<VRow>[] = useMemo(
    () => [
      {
        key: "name",
        label: byOffer ? "Product · sold as" : "Product",
        pinned: true,
        render: (x) =>
          x.kind === "product" ? (
            <span className="flex min-w-0 max-w-[11rem] items-center gap-2 sm:max-w-[20rem]" title={x.name}>
              <span className="size-2 shrink-0 rounded-full" style={{ background: x.color }} aria-hidden />
              <span className="min-w-0">
                <span className={`block truncate font-medium ${x.worst ? "text-behind" : ""}`} dir="auto">
                  {x.name}
                  {x.worst && <span className="sr-only"> — needs adjusting most</span>}
                </span>
                <span className="block truncate text-xs text-ink-2" dir="auto">
                  {x.sub}
                </span>
              </span>
            </span>
          ) : x.kind === "bucket" ? (
            <span className="block max-w-[11rem] truncate pl-4 text-ink-2 sm:max-w-[20rem]">{x.name}</span>
          ) : (
            <span className="block max-w-[11rem] truncate text-ink-2 sm:max-w-[20rem]">{x.name}</span>
          ),
        total: () => "Total",
      },
      {
        key: "orders",
        label: "Orders",
        align: "right",
        render: (x) => (
          <span className="tabular-nums">
            {int0(x.actualPlaced)}
            {x.kind !== "other" && <span className="text-ink-2"> / {int0(x.planPlaced)}</span>}
          </span>
        ),
        total: () => (
          <span className="tabular-nums">
            {int0(placed)}
            <span className="text-ink-2"> / {int0(r.plan!.placed)}</span>
          </span>
        ),
      },
      {
        key: "pace",
        label: "vs plan",
        align: "right",
        render: (x) => (x.kind === "other" ? "" : <Pace v={x.pace} />),
        total: () => <Pace v={pace} />,
      },
      {
        key: "share",
        label: "Share of orders",
        align: "right",
        render: (x) => (
          <span className={`tabular-nums ${x.kind === "bucket" ? "text-ink-2" : ""}`}>
            {pct1(x.actualShare)}
            {x.kind !== "other" && <span className="text-ink-2"> / {pct1(x.planShare)}</span>}
          </span>
        ),
        total: () => <span className="tabular-nums">100%</span>,
      },
      {
        key: "margin",
        label: "CML margin",
        align: "right",
        render: (x) =>
          withheld || x.kind !== "product" || x.margin === null ? (
            ""
          ) : (
            <span className="tabular-nums">
              {pct1(x.margin)} <Pts v={x.marginGap} />
            </span>
          ),
        total: () =>
          withheld ? (
            "—"
          ) : (
            <span className="tabular-nums">
              {pct1(m.cmlPct)} <Pts v={marginGap} />
            </span>
          ),
      },
    ],
    [r, m, withheld, placed, pace, marginGap, byOffer],
  );
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_PLAN, hideable, defaults: hideable });
  return (
    <SectionCard
      title="By product"
      subtitle={`${planName} over the same ${int0(r.days)} ${r.days === 1 ? "day" : "days"}`}
      info="Actual / plan. The plan is its orders per day × the range's days. An order of two products counts once per product, as the plan counts them. Worst first: furthest behind its planned orders. CML margin = CML ÷ net revenue, against the plan's margin for that product, over the days with ads uploaded. Break down by offer: how each product sold — full price, a discount from its Pricing list price, or 2 or more units. Blue = ahead of plan, amber = behind."
      actions={
        <label htmlFor={switchId} className="flex cursor-pointer items-center gap-2 text-xs text-ink-2">
          <Switch id={switchId} checked={byOffer} onCheckedChange={setByOffer} />
          Break down by offer
        </label>
      }
      contentClassName="px-0"
    >
      <DataTable<VRow>
        columns={columns}
        rows={rows}
        rowKey={(x) => x.key}
        rowClassName={(x) => (byOffer && x.kind === "product" ? "bg-surface-2/40" : "")}
        showTotals
        minWidthClass="min-w-[560px]"
        {...cols.tableProps}
      />
    </SectionCard>
  );
}

function Bridge({ r, planName }: { r: ActualResult; planName: string }) {
  const reason =
    r.bridgeUnavailable === "incomplete"
      ? "Shown once CML is complete."
      : r.bridgeUnavailable === "no-plan"
        ? "The plan has no orders."
        : r.bridgeUnavailable === "no-matched-orders"
          ? r.products.some((p) => p.planProduct && p.placed > 0)
            ? "Nothing sold the way the plan sells it: the plan's products sold, but not at the plan's discounts or units."
            : "No product sold in this range counts toward a product of the plan. Set each product's Plan product on Store → Products."
          : null;
  const bars: StepBar[] = (r.bridge ?? []).map((s) => ({
    key: s.key,
    label: BRIDGE_LABEL[s.key],
    title: BRIDGE_TIP[s.key],
    value: s.value,
    kind: s.key === "plan" || s.key === "actual" ? "total" : "step",
    color: s.key === "actual" ? PART_COLOR.cml : s.key === "plan" ? undefined : s.value >= 0 ? "var(--ahead)" : "var(--behind)",
    strong: s.key === "actual",
  }));
  return (
    <SectionCard
      title="Why CML differs from the plan"
      subtitle={`${planName}, SAR`}
      info="The gap between the plan's CML over the same days and the real CML, step by step. Blue = better than plan, amber = worse."
    >
      {reason ? <p className="text-sm text-ink-2">{reason}</p> : <StepBars bars={bars} signed />}
    </SectionCard>
  );
}
