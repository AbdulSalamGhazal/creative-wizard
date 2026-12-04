"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { Banknote, Coins, Megaphone, Package, Percent, Receipt } from "lucide-react";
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
import { computeActual, type ActualResult, type BridgeStep, type RateSource } from "@/price-structure/actual/engine";
import type { ActualFacts } from "@/price-structure/actual/facts";
import { int0, money0, pct1 } from "@/price-structure/format";
import { Num } from "../num";
import { PART_COLOR, productColor } from "../palette";
import { PsPageHeader } from "../ps-page-header";
import { SectionCard } from "../section-card";
import { useVersion } from "../version-provider";
import { StepBars, type StepBar } from "./step-bars";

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
const RATE_SOURCE: Record<RateSource, string> = {
  method: "its own closed orders",
  brand: "the brand's closed orders (too few of its own)",
  version: "the version's delivery rate (no closed orders yet)",
};

export function ActualView({
  facts,
  from,
  to,
  resolvedRange,
}: {
  facts: ActualFacts;
  /** Raw URL range (null when absent) and what it resolved to. */
  from: string | null;
  to: string | null;
  resolvedRange: DateRangeValue;
}) {
  const { open } = useVersion();
  const router = useRouter();
  const sp = useSearchParams();
  const [, startNav] = useNavTransition();

  const data = open?.data ?? null;
  const plan = data ? (data.plans.find((p) => p.id === data.activePlanId) ?? null) : null;
  const r = useMemo(() => (data ? computeActual(facts, data, plan) : null), [facts, data, plan]);

  function setRange(nf: string | null, nt: string | null) {
    const p = new URLSearchParams(sp.toString());
    if (nf) p.set("from", nf);
    else p.delete("from");
    if (nt) p.set("to", nt);
    else p.delete("to");
    startNav(() => router.push(`?${p.toString()}`, { scroll: false }));
  }

  return (
    <div className="space-y-4">
      <PsPageHeader
        title="Actual"
        info="Real money from the store: delivered orders, plus open orders at their payment method's real delivery rate, minus COGS on each order's day and every platform's ad spend. Shipping and COD fees count as revenue; the shipping cost is outside CML."
      />
      <FilterShell
        filters={[]}
        tier1={({ fullWidth }) => (
          <DateRangePicker from={from} to={to} onChange={setRange} remember fullWidth={fullWidth} fallback={resolvedRange} />
        )}
      />
      {!data || !r ? null : facts.orders.length === 0 ? (
        <Callout tone="info" size="md">
          No store orders in this range.
        </Callout>
      ) : (
        <ActualBody r={r} hasPlan={plan !== null} planName={plan?.name ?? ""} />
      )}
    </div>
  );
}

function ActualBody({ r, hasPlan, planName }: { r: ActualResult; hasPlan: boolean; planName: string }) {
  const withheld = !r.complete;
  return (
    <>
      {withheld && (
        <Callout tone="warn" size="md">
          CML is withheld until every sold product has a cost:{" "}
          {r.uncostedUnits > 0 && (
            <>
              {int0(r.uncostedUnits)} {r.uncostedUnits === 1 ? "unit" : "units"} of {r.uncostedProducts.length}{" "}
              {r.uncostedProducts.length === 1 ? "product" : "products"} (<bdi>{r.uncostedProducts.slice(0, 3).join("، ")}</bdi>
              {r.uncostedProducts.length > 3 ? ", …" : ""}) have no cost on their order&rsquo;s day.{" "}
              <Link href="/store/products" className="text-brand hover:underline">
                Add the costs
              </Link>
              {r.ordersWithoutProducts > 0 ? " · " : ""}
            </>
          )}
          {r.ordersWithoutProducts > 0 && (
            <>
              {int0(r.ordersWithoutProducts)} uploaded {r.ordersWithoutProducts === 1 ? "order has" : "orders have"} no products
              to cost. Choose a range inside the Salla feed.
            </>
          )}
        </Callout>
      )}

      <div className="grid grid-cols-2 gap-3 @2xl/main:grid-cols-3 @5xl/main:grid-cols-6">
        <MetricCard
          label="CML"
          icon={Coins}
          value={withheld ? "Incomplete" : money0(r.cml)}
          caption={
            withheld ? undefined : (
              <span className="tabular-nums">
                {money0(r.settledCml)} settled · {money0(r.expectedCml)} expected
              </span>
            )
          }
          hideBreakdown
        />
        <MetricCard label="CML %" icon={Percent} value={withheld ? "—" : pct1(r.cmlPct)} hideBreakdown />
        <MetricCard label="Net revenue" icon={Banknote} value={money0(r.netRevenue)} caption="before VAT" hideBreakdown />
        <MetricCard
          label="COGS"
          icon={Package}
          value={withheld ? "—" : money0(r.cogs)}
          caption={withheld ? undefined : <span className="tabular-nums">{pct1(r.cogsPct)}</span>}
          hideBreakdown
        />
        <MetricCard
          label="Ad spend"
          icon={Megaphone}
          value={money0(r.adSpend)}
          caption={<span className="tabular-nums">{pct1(r.adPct)}</span>}
          hideBreakdown
        />
        <MetricCard
          label="Orders"
          icon={Receipt}
          value={int0(r.counts.all)}
          caption={
            <span className="tabular-nums">
              {int0(r.counts.delivered)} delivered · {int0(r.counts.open)} open · {int0(r.counts.lost)} lost
              {r.counts.uploaded > 0 ? ` · ${int0(r.counts.uploaded)} uploaded` : ""}
            </span>
          }
          hideBreakdown
        />
      </div>

      <div className="grid gap-4 @5xl/main:grid-cols-2">
        <Waterfall r={r} withheld={withheld} />
        <PlanSideBySide r={r} withheld={withheld} hasPlan={hasPlan} planName={planName} />
      </div>
      <SoldTable r={r} withheld={withheld} />
      <Bridge r={r} hasPlan={hasPlan} planName={planName} />
      <OpenOrders r={r} />
    </>
  );
}

/** A deduction as a step: 0 stays 0 (never "−0"). */
const neg = (v: number) => (v === 0 ? 0 : -v);

function Waterfall({ r, withheld }: { r: ActualResult; withheld: boolean }) {
  const bars: StepBar[] = [
    { key: "total", label: "Store total", value: r.storeTotalInclVat, kind: "total" },
    { key: "vat", label: "VAT", value: neg(r.vat), kind: "step", color: "var(--ink-3)" },
    { key: "lost", label: "Lost orders", value: neg(r.lostNet), kind: "step", color: "var(--neg)" },
    { key: "fail", label: "Open, expected to fail", value: neg(r.openFailNet), kind: "step", color: "var(--neg)" },
    ...(r.uploadedNet !== 0
      ? ([{ key: "upfail", label: "Uploaded, expected to fail", value: neg(r.uploadedFailNet), kind: "step", color: "var(--neg)" }] satisfies StepBar[])
      : []),
    { key: "net", label: "Net revenue", value: r.netRevenue, kind: "total" },
    ...(withheld
      ? []
      : ([
          { key: "cogs", label: "COGS", value: neg(r.cogs), kind: "step", color: PART_COLOR.cogs },
          { key: "ads", label: "Ad spend", value: neg(r.adSpend), kind: "step", color: PART_COLOR.marketing },
          { key: "cml", label: "CML", value: r.cml, kind: "total", color: PART_COLOR.cml, strong: true },
        ] satisfies StepBar[])),
  ];
  return (
    <SectionCard
      title="From the store total to CML"
      subtitle="SAR"
      info="The store total is every order in the range, as Store · Insights counts it. Lost = cancelled, deleted or refunded; open orders count at their payment method's delivery rate."
    >
      <StepBars bars={bars} />
      <p className="mt-3 border-t border-line pt-2 text-xs text-ink-2 tabular-nums">
        Includes {money0(r.fees)} of shipping and COD fees
      </p>
    </SectionCard>
  );
}

function Bridge({ r, hasPlan, planName }: { r: ActualResult; hasPlan: boolean; planName: string }) {
  const reason =
    r.bridgeUnavailable === "incomplete"
      ? "Shown once CML is complete."
      : r.bridgeUnavailable === "no-plan" || !hasPlan
        ? "The open version's active plan has no orders."
        : r.bridgeUnavailable === "no-matched-orders"
          ? "No product sold in this range matches a product of the plan. A Pricing product matches by its name, or by the Salla SKU in its SKU field."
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
      subtitle={planName ? `${planName}, SAR` : "SAR"}
      info="The gap between the active plan's CML over the same days and the real CML, step by step. Blue = better than plan, amber = worse."
    >
      {reason ? <p className="text-sm text-ink-2">{reason}</p> : <StepBars bars={bars} signed />}
    </SectionCard>
  );
}

function OpenOrders({ r }: { r: ActualResult }) {
  type Row = ActualResult["open"][number];
  const columns: DataColumn<Row>[] = useMemo(
    () => [
      { key: "pm", label: "Payment method", pinned: true, render: (o) => o.paymentMethod, total: () => "Total" },
      { key: "open", label: "Open", align: "right", render: (o) => <span className="tabular-nums">{int0(o.open)}</span>, total: () => <span className="tabular-nums">{int0(r.counts.open)}</span> },
      {
        key: "rate",
        label: "Delivered when closed",
        align: "right",
        render: (o) => (
          <span className="tabular-nums" title={`From ${RATE_SOURCE[o.rateSource]}`}>
            {pct1(o.rate)}
            {o.rateSource !== "method" ? "*" : ""}
          </span>
        ),
        total: () => <span className="tabular-nums">{pct1(r.openNet === 0 ? 0 : r.openExpectedNet / r.openNet)}</span>,
      },
      { key: "openNet", label: "Net revenue", align: "right", render: (o) => <span className="tabular-nums">{money0(o.openNet)}</span>, total: () => <span className="tabular-nums">{money0(r.openNet)}</span> },
      { key: "expected", label: "Expected", align: "right", render: (o) => <span className="tabular-nums">{money0(o.expectedNet)}</span>, total: () => <span className="tabular-nums">{money0(r.openExpectedNet)}</span> },
    ],
    [r],
  );
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_OPEN, hideable, defaults: hideable });
  return (
    <SectionCard
      title="Open orders"
      subtitle="SAR, before VAT"
      info="Each open order counts at the share of its payment method's orders that ended delivered, over the closed orders of the last 90 days. * = too few closed orders of its own: the brand's rate is used."
      contentClassName="px-0"
    >
      <DataTable<Row>
        columns={columns}
        rows={r.open}
        rowKey={(o) => o.paymentMethod}
        showTotals={r.open.length > 0}
        empty={<span className="text-xs text-ink-2">Every order in this range is closed.</span>}
        {...cols.tableProps}
      />
    </SectionCard>
  );
}

type PlanRow = { key: string; label: string; plan: number; actual: number | null; kind: "count" | "money"; strong?: boolean; better: "more" | "less" };

function PlanSideBySide({ r, withheld, hasPlan, planName }: { r: ActualResult; withheld: boolean; hasPlan: boolean; planName: string }) {
  const p = r.plan;
  const rows = useMemo<PlanRow[]>(
    () =>
      p
        ? [
            { key: "placed", label: "Orders", plan: p.placed, actual: r.counts.all, kind: "count", better: "more" },
            {
              key: "delivered",
              label: "Delivered",
              plan: p.delivered,
              actual: r.counts.delivered + (r.openNet === 0 ? 0 : r.counts.open * (r.openExpectedNet / r.openNet)),
              kind: "count",
              better: "more",
            },
            { key: "revenue", label: "Net revenue", plan: p.netRevenue, actual: r.netRevenue, kind: "money", better: "more" },
            { key: "cogs", label: "COGS", plan: p.cogs, actual: withheld ? null : r.cogs, kind: "money", better: "less" },
            { key: "ads", label: "Ad spend", plan: p.adSpend, actual: r.adSpend, kind: "money", better: "less" },
            { key: "cml", label: "CML", plan: p.cml, actual: withheld ? null : r.cml, kind: "money", strong: true, better: "more" },
          ]
        : [],
    [p, r, withheld],
  );
  const fmt = (v: number, kind: "count" | "money") => (kind === "count" ? int0(v) : money0(v));
  const columns: DataColumn<PlanRow>[] = useMemo(
    () => [
      { key: "label", label: "", pinned: true, render: (x) => <span className={x.strong ? "font-medium" : undefined}>{x.label}</span> },
      { key: "plan", label: "Plan", align: "right", render: (x) => <span className="tabular-nums text-ink-2">{fmt(x.plan, x.kind)}</span> },
      {
        key: "actual",
        label: "Actual",
        align: "right",
        render: (x) => <span className={x.strong ? "font-medium tabular-nums" : "tabular-nums"}>{x.actual === null ? "—" : fmt(x.actual, x.kind)}</span>,
      },
      {
        key: "gap",
        label: "Gap",
        align: "right",
        render: (x) => {
          const gap = x.actual === null ? null : x.actual - x.plan;
          if (gap === null) return "";
          const good = gap === 0 ? null : x.better === "more" ? gap > 0 : gap < 0;
          return (
            <span className={good === null ? "tabular-nums" : good ? "tabular-nums text-ahead" : "tabular-nums text-behind"}>
              {`${gap > 0 ? "+" : gap < 0 ? "−" : ""}${fmt(Math.abs(gap), x.kind)}`}
              {good !== null && <span className="sr-only">{good ? " better than plan" : " worse than plan"}</span>}
            </span>
          );
        },
      },
    ],
    [],
  );
  const hideable = ["plan", "actual", "gap"];
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_PLAN, hideable, defaults: hideable });
  return (
    <SectionCard
      title="Plan and actual"
      subtitle={planName ? `${planName} over the same ${int0(r.days)} days, SAR` : "SAR"}
      info="The open version's active plan, over the same days as the range, next to what really happened. Blue = better than plan, amber = worse."
      contentClassName="px-0"
    >
      {!p || !hasPlan ? (
        <p className="px-4 text-sm text-ink-2">The open version&rsquo;s active plan has no orders.</p>
      ) : (
        <DataTable<PlanRow> columns={columns} rows={rows} rowKey={(x) => x.key} minWidthClass="min-w-[280px]" {...cols.tableProps} />
      )}
    </SectionCard>
  );
}

type SRow =
  | { kind: "product"; key: string; name: string; sub: string; color: string | null; placed: number; revenue: number; cogs: number; ads: number; cml: number }
  | { kind: "bucket"; key: string; name: string; placed: number; share: number; planShare: number | null; revenue: number; cogs: number }
  | { kind: "other"; key: string; name: string; revenue: number | null; ads: number | null; cml: number; warn?: boolean };

/** "How we sold": every product (colours folded) and what it sold as, with the plan's share beside it. */
function SoldTable({ r, withheld }: { r: ActualResult; withheld: boolean }) {
  const anyPlan = r.products.some((p) => p.buckets.some((b) => b.planShare !== null));
  const rows = useMemo<SRow[]>(() => {
    const out: SRow[] = [];
    for (const p of r.products) {
      const colours = `${p.skus.length > 1 ? `${p.skus.length} SKUs` : (p.skus[0] ?? "")}${p.unassigned ? " · unassigned" : ""}`;
      out.push({
        kind: "product",
        key: `p:${p.key}`,
        name: p.name,
        sub: p.planProduct && p.planProduct.name !== p.name ? `${colours} · plan: ${p.planProduct.name}` : colours,
        color: p.planProduct ? productColor(p.planProduct.colorSlot) : null,
        placed: p.placed,
        revenue: p.revenue,
        cogs: p.cogs,
        ads: p.adSpend,
        cml: p.cml,
      });
      for (const b of p.buckets)
        out.push({ kind: "bucket", key: `b:${p.key}:${b.key}`, name: b.label, placed: b.placed, share: b.share, planShare: b.planShare, revenue: b.revenue, cogs: b.cogs });
    }
    if (r.fees !== 0) out.push({ kind: "other", key: "fees", name: "Shipping and COD fees", revenue: r.fees, ads: null, cml: r.fees });
    if (r.withoutProductsNet !== 0) out.push({ kind: "other", key: "noproducts", name: "Orders without products", revenue: r.withoutProductsNet, ads: null, cml: r.withoutProductsNet, warn: true });
    for (const a of r.adsNotTied)
      out.push({ kind: "other", key: `ads:${a.productId}`, name: `Ads for ${a.productName}, not linked to a product`, revenue: null, ads: a.spend, cml: -a.spend, warn: true });
    return out;
  }, [r]);

  const money = (v: number | null) => (v === null ? "" : money0(v));
  const columns: DataColumn<SRow>[] = useMemo(
    () => [
      {
        key: "name",
        label: "Product · sold as",
        pinned: true,
        render: (x) =>
          x.kind === "product" ? (
            <span className="flex min-w-0 items-center gap-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: x.color ?? "var(--ink-3)" }} aria-hidden />
              <span className="min-w-0">
                <span className="block truncate font-medium" dir="auto">
                  {x.name}
                </span>
                {x.sub && <span className="block truncate text-xs text-ink-2">{x.sub}</span>}
              </span>
            </span>
          ) : x.kind === "bucket" ? (
            <span className="truncate pl-4 text-ink-2">{x.name}</span>
          ) : (
            <span className={x.warn ? "truncate text-warn" : "truncate"}>{x.name}</span>
          ),
        total: () => "Total",
      },
      { key: "placed", label: "Orders", align: "right", render: (x) => <span className="tabular-nums">{x.kind === "other" ? "" : int0(x.placed)}</span> },
      { key: "share", label: "Share", align: "right", render: (x) => <span className="tabular-nums">{x.kind === "bucket" ? pct1(x.share) : ""}</span> },
      ...(anyPlan
        ? ([
            {
              key: "plan",
              label: "Plan",
              align: "right",
              render: (x) => <span className="tabular-nums text-ink-2">{x.kind === "bucket" && x.planShare !== null ? pct1(x.planShare) : ""}</span>,
            },
          ] satisfies DataColumn<SRow>[])
        : []),
      { key: "revenue", label: "Net revenue", align: "right", render: (x) => <span className="tabular-nums">{money(x.revenue)}</span>, total: () => <span className="tabular-nums">{money0(r.netRevenue)}</span> },
      {
        key: "cogs",
        label: "COGS",
        align: "right",
        render: (x) => <span className="tabular-nums">{withheld || x.kind === "other" ? "" : money0(x.cogs)}</span>,
        total: () => <span className="tabular-nums">{withheld ? "—" : money0(r.cogs)}</span>,
      },
      { key: "ads", label: "Ad spend", align: "right", render: (x) => <span className="tabular-nums">{x.kind === "bucket" ? "" : money(x.ads)}</span>, total: () => <span className="tabular-nums">{money0(r.adSpend)}</span> },
      {
        key: "cml",
        label: "CML",
        align: "right",
        render: (x) => (x.kind === "bucket" || withheld ? "" : <Num value={x.cml} kind="money0" />),
        total: () => (withheld ? "—" : <Num value={r.cml} kind="money0" />),
      },
    ],
    [r, withheld, anyPlan],
  );
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_PRODUCTS, hideable, defaults: hideable });
  return (
    <SectionCard
      title="How we sold"
      subtitle="SAR, before VAT"
      info="A product is yours, from Store → Products: every SKU attached to it (a SKU no product holds shows on its own, unassigned). Under it, how its orders sold: full price, a discount bracket (to the nearest 5%, from Salla's regular price, after coupons), or 2 or more units; a bracket under 3% of the product's orders folds into Other discounts. Share = of the product's orders; Plan = the active plan's share, when a Pricing product matches by name or SKU. A product's ad spend comes from the Library products linked to it (“Ads from” on Store → Products); one linked to several products is shared by their net revenue. The rows add up to the totals."
      contentClassName="px-0"
    >
      <DataTable<SRow>
        columns={columns}
        rows={rows}
        rowKey={(x) => x.key}
        rowClassName={(x) => (x.kind === "product" ? "bg-surface-2/40" : "")}
        showTotals={rows.length > 0}
        minWidthClass="min-w-[760px]"
        empty={<span className="text-xs text-ink-2">No products sold in this range.</span>}
        {...cols.tableProps}
      />
    </SectionCard>
  );
}
