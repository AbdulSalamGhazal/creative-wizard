"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { Banknote, Coins, Package, Truck } from "lucide-react";
import Link from "@/components/nav/link";
import { MetricCard } from "@/components/overview/metric-card";
import { Callout } from "@/components/ui/callout";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { FilterShell } from "@/components/filters/filter-shell";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { useNavTransition } from "@/lib/nav-progress";
import { useRouter } from "@/lib/brand-nav";
import type { DateRangeValue } from "@/lib/date-presets";
import { computeActual, type ActualResult, type BridgeStep } from "@/price-structure/actual/engine";
import type { ActualFacts } from "@/price-structure/actual/facts";
import type { Plan, VersionData } from "@/price-structure/engine/types";
import { int0, money0, pct1 } from "@/price-structure/format";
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
  notInPlan: "Shipping and COD fees, products the plan doesn't have, ways of selling it doesn't plan (a discount bracket or 2+ units), and orders without products.",
};

/** actual ÷ plan − 1, null when the plan is 0. */
const pace = (actual: number, plan: number) => (plan === 0 ? null : actual / plan - 1);

/** A signed gap in the direction colour: ahead blue when better than plan, behind amber when worse. */
function Gap({ value, better = "more", text }: { value: number | null; better?: "more" | "less"; text?: string }) {
  if (value === null || !Number.isFinite(value)) return null;
  const good = value === 0 ? null : better === "more" ? value > 0 : value < 0;
  return (
    <span className={good === null ? "tabular-nums" : good ? "tabular-nums text-ahead" : "tabular-nums text-behind"}>
      {text ?? `${value > 0 ? "+" : value < 0 ? "−" : ""}${pct1(Math.abs(value))}`}
      {good !== null && <span className="sr-only">{good ? " ahead of plan" : " behind plan"}</span>}
    </span>
  );
}

/**
 * Plan · vs actual (2026-12-04): what the store really sold over a range
 * against the plan over the same days — the plan's orders per day × the
 * range's days (flat per day, user decision). Live store data; no periods to
 * load. A store product counts toward the Pricing product its "Plan product"
 * names on Store → Products, else the one its name or SKU matches.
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
  const r = useMemo(() => computeActual(facts, data, plan), [facts, data, plan]);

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
      {!r.plan ? (
        <Callout tone="info" size="md">
          The plan <bdi>{plan.name}</bdi> has no orders per day yet.
        </Callout>
      ) : facts.orders.length === 0 && facts.adSpend.length === 0 ? (
        <Callout tone="info" size="md">
          No store orders or ad spend in this range.
        </Callout>
      ) : (
        <VsBody r={r} planName={plan.name} />
      )}
    </>
  );
}

function VsBody({ r, planName }: { r: ActualResult; planName: string }) {
  const p = r.plan!;
  const withheld = !r.complete;
  // Orders as the plan counts them: one per product sold (an order of two products is two).
  const placed = r.products.reduce((s, x) => s + x.placed, 0);
  const delivered = r.products.reduce((s, x) => s + x.delivered, 0);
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
      <div className="grid grid-cols-2 gap-3 @5xl/main:grid-cols-4">
        <MetricCard
          label="Orders"
          icon={Package}
          value={int0(placed)}
          caption={
            <>
              <span className="tabular-nums">plan {int0(p.placed)}</span> · <Gap value={pace(placed, p.placed)} />
            </>
          }
          hideBreakdown
        />
        <MetricCard
          label="Delivered"
          icon={Truck}
          value={int0(delivered)}
          caption={
            <>
              <span className="tabular-nums">plan {int0(p.delivered)}</span> · <Gap value={pace(delivered, p.delivered)} />
            </>
          }
          hideBreakdown
        />
        <MetricCard
          label="Net revenue"
          icon={Banknote}
          value={money0(r.netRevenue)}
          caption={
            <>
              <span className="tabular-nums">plan {money0(p.netRevenue)}</span> · <Gap value={pace(r.netRevenue, p.netRevenue)} />
            </>
          }
          hideBreakdown
        />
        <MetricCard
          label="CML"
          icon={Coins}
          value={withheld ? "Incomplete" : money0(r.cml)}
          caption={
            <>
              <span className="tabular-nums">plan {money0(p.cml)}</span>
              {!withheld && (
                <>
                  {" · "}
                  <Gap value={r.cml - p.cml} text={`${r.cml - p.cml > 0 ? "+" : r.cml - p.cml < 0 ? "−" : ""}${money0(Math.abs(r.cml - p.cml))}`} />
                </>
              )}
            </>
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
      <ByPlanProduct r={r} withheld={withheld} placed={placed} planName={planName} />
      <Bridge r={r} planName={planName} />
    </>
  );
}

type VRow =
  | { kind: "product"; key: string; name: string; sub: string; color: string; planPlaced: number; actualPlaced: number; planCml: number; actualCml: number }
  | { kind: "bucket"; key: string; name: string; planPlaced: number; actualPlaced: number }
  | { kind: "other"; key: string; name: string; actualPlaced: number; actualCml: number };

/** Per Pricing product: plan orders and CML against what sold, and how it sold (bucket by bucket). */
function ByPlanProduct({ r, withheld, placed, planName }: { r: ActualResult; withheld: boolean; placed: number; planName: string }) {
  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [];
    let matchedCml = 0;
    let matchedPlaced = 0;
    for (const c of r.planCompare) {
      matchedCml += c.actual.cml;
      matchedPlaced += c.actual.placed;
      out.push({
        kind: "product",
        key: c.id,
        name: c.name,
        sub: c.storeProducts.length === 0 ? "nothing sold" : c.storeProducts.length === 1 ? c.storeProducts[0]! : `${c.storeProducts.length} store products`,
        color: productColor(c.colorSlot),
        planPlaced: c.plan.placed,
        actualPlaced: c.actual.placed,
        planCml: c.plan.cml,
        actualCml: c.actual.cml,
      });
      for (const b of c.buckets) out.push({ kind: "bucket", key: `${c.id}:${b.key}`, name: b.label, planPlaced: b.planPlaced, actualPlaced: b.actualPlaced });
    }
    // Everything no planned product holds: products without a Pricing product, fees, orders without products, ads tied to nothing.
    out.push({ kind: "other", key: "other", name: "Not in the plan", actualPlaced: placed - matchedPlaced, actualCml: r.cml - matchedCml });
    return out;
  }, [r, placed]);

  const columns: DataColumn<VRow>[] = useMemo(
    () => [
      {
        key: "name",
        label: "Product · sold as",
        pinned: true,
        render: (x) =>
          x.kind === "product" ? (
            <span className="flex min-w-0 items-center gap-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: x.color }} aria-hidden />
              <span className="min-w-0">
                <span className="block truncate font-medium" dir="auto">
                  {x.name}
                </span>
                <span className="block truncate text-xs text-ink-2" dir="auto">
                  {x.sub}
                </span>
              </span>
            </span>
          ) : x.kind === "bucket" ? (
            <span className="truncate pl-4 text-ink-2">{x.name}</span>
          ) : (
            <span className="truncate">{x.name}</span>
          ),
        total: () => "Total",
      },
      {
        key: "planOrders",
        label: "Plan orders",
        align: "right",
        render: (x) => <span className="tabular-nums text-ink-2">{x.kind === "other" ? "" : int0(x.planPlaced)}</span>,
        total: () => <span className="tabular-nums text-ink-2">{int0(r.plan!.placed)}</span>,
      },
      {
        key: "orders",
        label: "Orders",
        align: "right",
        render: (x) => <span className="tabular-nums">{int0(x.actualPlaced)}</span>,
        total: () => <span className="tabular-nums">{int0(placed)}</span>,
      },
      {
        key: "pace",
        label: "vs plan",
        align: "right",
        render: (x) => (x.kind === "other" ? "" : <Gap value={pace(x.actualPlaced, x.planPlaced)} />),
        total: () => <Gap value={pace(placed, r.plan!.placed)} />,
      },
      {
        key: "planCml",
        label: "Plan CML",
        align: "right",
        render: (x) => <span className="tabular-nums text-ink-2">{x.kind === "product" ? money0(x.planCml) : ""}</span>,
        total: () => <span className="tabular-nums text-ink-2">{money0(r.plan!.cml)}</span>,
      },
      {
        key: "cml",
        label: "CML",
        align: "right",
        render: (x) => <span className="tabular-nums">{withheld || x.kind === "bucket" ? "" : money0(x.actualCml)}</span>,
        total: () => <span className="tabular-nums">{withheld ? "—" : money0(r.cml)}</span>,
      },
      {
        key: "gap",
        label: "Gap",
        align: "right",
        render: (x) =>
          withheld || x.kind !== "product" ? "" : (
            <Gap value={x.actualCml - x.planCml} text={`${x.actualCml - x.planCml > 0 ? "+" : x.actualCml - x.planCml < 0 ? "−" : ""}${money0(Math.abs(x.actualCml - x.planCml))}`} />
          ),
        total: () =>
          withheld ? "" : <Gap value={r.cml - r.plan!.cml} text={`${r.cml - r.plan!.cml > 0 ? "+" : r.cml - r.plan!.cml < 0 ? "−" : ""}${money0(Math.abs(r.cml - r.plan!.cml))}`} />,
      },
    ],
    [r, withheld, placed],
  );
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_PLAN, hideable, defaults: hideable });
  return (
    <SectionCard
      title="By product"
      subtitle={`${planName} over the same ${int0(r.days)} ${r.days === 1 ? "day" : "days"}, SAR`}
      info="The plan's orders per day × the range's days, against what sold. An order of two products counts once per product, as the plan counts them. Under each product, how it sold: full price, a discount bracket, or 2 or more units. Not in the plan = products with no Pricing product, shipping and COD fees, orders without products, and ads tied to no product. Blue = ahead of plan, amber = behind."
      contentClassName="px-0"
    >
      <DataTable<VRow>
        columns={columns}
        rows={rows}
        rowKey={(x) => x.key}
        rowClassName={(x) => (x.kind === "product" ? "bg-surface-2/40" : "")}
        showTotals
        minWidthClass="min-w-[640px]"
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
