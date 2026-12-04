"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bar, CartesianGrid, Cell, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from "recharts";
import { Banknote, CalendarDays, Coins, Megaphone, Package, Receipt } from "lucide-react";
import Link from "@/components/nav/link";
import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { MetricCard } from "@/components/overview/metric-card";
import { Callout } from "@/components/ui/callout";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { FilterShell } from "@/components/filters/filter-shell";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { useNavTransition } from "@/lib/nav-progress";
import { useRouter } from "@/lib/brand-nav";
import type { DateRangeValue } from "@/lib/date-presets";
import { computeActual, dailyCml, type ActualResult, type DayCml, type RateSource } from "@/price-structure/actual/engine";
import type { ActualFacts } from "@/price-structure/actual/facts";
import { int0, money0, pct1 } from "@/price-structure/format";
import { Num } from "../num";
import { PART_COLOR, productColor } from "../palette";
import { PsPageHeader } from "../ps-page-header";
import { SectionCard } from "../section-card";
import { useVersion } from "../version-provider";
import { StepBars, type StepBar } from "./step-bars";

const RATE_SOURCE: Record<RateSource, string> = {
  method: "its own closed orders",
  brand: "the brand's closed orders (too few of its own)",
  version: "the version's delivery rate (no closed orders yet)",
};

/**
 * Pricing · CML (2026-12-04; "Actual" until then): the REAL CML of a range and
 * where it came from — day by day, product by product, store total down to
 * CML. The plan comparison lives on Plan · vs actual. The engine runs here
 * against the open version (for its USD rate and delivery-rate fallback).
 */
export function CmlView({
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
  const days = useMemo(() => (data && r ? dailyCml(facts, data, r) : []), [facts, data, r]);

  function setRange(nf: string | null, nt: string | null) {
    const p = new URLSearchParams(sp.toString());
    if (nf) p.set("from", nf);
    else p.delete("from");
    if (nt) p.set("to", nt);
    else p.delete("to");
    startNav(() => router.push(`?${p.toString()}`, { scroll: false }));
  }

  const hasData = facts.orders.length > 0 || facts.adSpend.length > 0;
  return (
    <div className="space-y-4">
      <PsPageHeader
        title="CML"
        info="Real money from the store: delivered orders, plus open orders at their payment method's real delivery rate, minus COGS on each order's day and every platform's ad spend. Shipping and COD fees count as revenue; the shipping cost is outside CML."
      />
      <FilterShell
        filters={[]}
        tier1={({ fullWidth }) => (
          <DateRangePicker from={from} to={to} onChange={setRange} remember fullWidth={fullWidth} fallback={resolvedRange} />
        )}
      />
      {!data || !r ? null : !hasData ? (
        <Callout tone="info" size="md">
          No store orders or ad spend in this range.
        </Callout>
      ) : (
        <CmlBody r={r} days={days} planPerDay={r.plan ? r.plan.cml / r.days : null} />
      )}
    </div>
  );
}

function CmlBody({ r, days, planPerDay }: { r: ActualResult; days: DayCml[]; planPerDay: number | null }) {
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
          caption={withheld ? undefined : <span className="tabular-nums">{pct1(r.cmlPct)} of net revenue</span>}
          hideBreakdown
        />
        <MetricCard
          label="CML per day"
          icon={CalendarDays}
          value={withheld ? "—" : money0(r.cml / r.days)}
          caption={<span className="tabular-nums">over {int0(r.days)} {r.days === 1 ? "day" : "days"}</span>}
          hideBreakdown
        />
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

      <DailyChart r={r} days={days} planPerDay={planPerDay} />
      <ByProduct r={r} withheld={withheld} />
      <div className="grid grid-cols-1 gap-4 @5xl/main:grid-cols-2">
        <Waterfall r={r} withheld={withheld} />
        <OpenOrders r={r} />
      </div>
    </>
  );
}

const ALL = "__all__";
const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const longDayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const dayLabel = (iso: string, long = false) => (long ? longDayFmt : dayFmt).format(new Date(`${iso}T00:00:00Z`));

/** CML day by day — the whole brand, or one product; the plan's CML per day as a line. */
function DailyChart({ r, days, planPerDay }: { r: ActualResult; days: DayCml[]; planPerDay: number | null }) {
  const [productKey, setProductKey] = useState(ALL);
  const product = productKey === ALL ? null : (r.products.find((p) => p.key === productKey) ?? null);
  const rows = days.map((d) => ({
    day: d.day,
    cml: product ? (d.byProduct[product.key] ?? 0) : d.cml,
    complete: d.complete,
    placed: d.placed,
    netRevenue: d.netRevenue,
    cogs: d.cogs,
    adSpend: d.adSpend,
  }));
  const anyIncomplete = rows.some((x) => !x.complete);
  const showPlan = !product && planPerDay !== null;
  const best = rows.reduce((m, x) => Math.max(m, x.cml), rows[0]?.cml ?? 0);
  const worst = rows.reduce((m, x) => Math.min(m, x.cml), rows[0]?.cml ?? 0);
  return (
    <SectionCard
      title="CML by day"
      subtitle="SAR"
      info="Each day's CML from that day's orders and that day's ad spend; the days add up to the range. A product's ad spend shared with others splits by their net revenue over the whole range. The dashed line is the active plan's CML per day."
      actions={
        <Select value={product ? product.key : ALL} onValueChange={setProductKey}>
          <SelectTrigger size="sm" className="h-8 max-w-[12rem] text-xs" aria-label="Product">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value={ALL}>All products</SelectItem>
            {r.products.map((p) => (
              <SelectItem key={p.key} value={p.key}>
                <bdi>{p.name}</bdi>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    >
      <div
        className="h-56"
        role="img"
        aria-label={`CML by day${product ? ` for ${product.name}` : ""}: best ${money0(best)}, worst ${money0(worst)}${showPlan ? `, plan ${money0(planPerDay)} per day` : ""}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart accessibilityLayer data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="day" tickFormatter={(d: string) => dayLabel(d)} tick={{ fill: "var(--ink-3)", fontSize: 10 }} stroke="var(--line-2)" minTickGap={16} />
            <YAxis
              tick={{ fill: "var(--ink-3)", fontSize: 10 }}
              stroke="var(--line-2)"
              width={56}
              tickFormatter={(v: number) => money0(v)}
              // The plan's line always in view, however far from the days.
              domain={[(lo: number) => Math.min(0, lo, showPlan ? planPerDay : 0), (hi: number) => Math.max(0, hi, showPlan ? planPerDay : 0)]}
            />
            <ReferenceLine y={0} stroke="var(--line-2)" />
            {showPlan && (
              <ReferenceLine
                y={planPerDay}
                stroke="var(--brand)"
                strokeDasharray="4 3"
                label={{ value: `Plan ${money0(planPerDay)}`, position: "insideTopRight", fill: "var(--brand)", fontSize: 10 }}
              />
            )}
            <Tooltip
              cursor={{ fill: "var(--surface-2)" }}
              content={(p: TooltipProps<number, string>) => {
                if (!p.active || !p.payload?.length) return null;
                const d = p.payload[0]!.payload as (typeof rows)[number];
                return (
                  <ChartTooltip>
                    <div className="font-medium text-ink">{dayLabel(d.day, true)}</div>
                    {product && (
                      <div className="text-ink-3" dir="auto">
                        {product.name}
                      </div>
                    )}
                    <div className="mt-1 tabular-nums text-ink">{d.complete ? `CML ${money0(d.cml)}` : "CML incomplete: a unit has no cost"}</div>
                    {!product && (
                      <div className="tabular-nums text-ink-3">
                        {int0(d.placed)} orders · net {money0(d.netRevenue)} · COGS {money0(d.cogs)} · ads {money0(d.adSpend)}
                      </div>
                    )}
                  </ChartTooltip>
                );
              }}
            />
            <Bar dataKey="cml" isAnimationActive={false} radius={[2, 2, 0, 0]}>
              {rows.map((d) => (
                <Cell key={d.day} fill={!d.complete ? "var(--ink-3)" : d.cml < 0 ? "var(--neg)" : PART_COLOR.cml} />
              ))}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {anyIncomplete && <p className="mt-2 text-xs text-ink-2">Grey days have a unit with no cost: their CML is not final.</p>}
    </SectionCard>
  );
}

type PRow =
  | { kind: "product"; key: string; name: string; sub: string; color: string | null; placed: number; revenue: number; cogs: number; ads: number; cml: number }
  | { kind: "other"; key: string; name: string; revenue: number | null; ads: number | null; cml: number; warn?: boolean };

/** CML per product: every product of Store → Products that sold or carries ad spend, then what no product holds. */
function ByProduct({ r, withheld }: { r: ActualResult; withheld: boolean }) {
  const rows = useMemo<PRow[]>(() => {
    const out: PRow[] = r.products.map((p) => ({
      kind: "product",
      key: p.key,
      name: p.name,
      sub: `${p.skus.length > 1 ? `${p.skus.length} SKUs` : (p.skus[0] ?? "")}${p.unassigned ? " · unassigned" : ""}`,
      color: p.planProduct ? productColor(p.planProduct.colorSlot) : null,
      placed: p.placed,
      revenue: p.revenue,
      cogs: p.cogs,
      ads: p.adSpend,
      cml: p.cml,
    }));
    out.sort((a, b) => b.cml - a.cml);
    if (r.fees !== 0) out.push({ kind: "other", key: "fees", name: "Shipping and COD fees", revenue: r.fees, ads: null, cml: r.fees });
    if (r.withoutProductsNet !== 0) out.push({ kind: "other", key: "noproducts", name: "Orders without products", revenue: r.withoutProductsNet, ads: null, cml: r.withoutProductsNet, warn: true });
    for (const a of r.adsNotTied)
      out.push({ kind: "other", key: `ads:${a.productId}`, name: `Ads for ${a.productName}, not linked to a product`, revenue: null, ads: a.spend, cml: -a.spend, warn: true });
    return out;
  }, [r]);

  const money = (v: number | null) => (v === null ? "" : money0(v));
  const columns: DataColumn<PRow>[] = useMemo(
    () => [
      {
        key: "name",
        label: "Product",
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
          ) : (
            <span className={x.warn ? "truncate text-warn" : "truncate"}>{x.name}</span>
          ),
        total: () => "Total",
      },
      {
        key: "placed",
        label: "Orders",
        align: "right",
        render: (x) => <span className="tabular-nums">{x.kind === "other" ? "" : int0(x.placed)}</span>,
        total: () => <span className="tabular-nums">{int0(r.counts.all)}</span>,
      },
      { key: "revenue", label: "Net revenue", align: "right", render: (x) => <span className="tabular-nums">{money(x.revenue)}</span>, total: () => <span className="tabular-nums">{money0(r.netRevenue)}</span> },
      {
        key: "cogs",
        label: "COGS",
        align: "right",
        render: (x) => <span className="tabular-nums">{withheld || x.kind === "other" ? "" : money0(x.cogs)}</span>,
        total: () => <span className="tabular-nums">{withheld ? "—" : money0(r.cogs)}</span>,
      },
      { key: "ads", label: "Ad spend", align: "right", render: (x) => <span className="tabular-nums">{money(x.ads)}</span>, total: () => <span className="tabular-nums">{money0(r.adSpend)}</span> },
      {
        key: "cml",
        label: "CML",
        align: "right",
        render: (x) => (withheld ? "" : <Num value={x.cml} kind="money0" />),
        total: () => (withheld ? "—" : <Num value={r.cml} kind="money0" />),
      },
      {
        key: "cmlPct",
        label: "CML %",
        align: "right",
        render: (x) => (withheld || x.kind === "other" || x.revenue === 0 ? "" : <Num value={x.cml / x.revenue} kind="pct1" />),
        total: () => (withheld ? "—" : <Num value={r.cmlPct} kind="pct1" />),
      },
    ],
    [r, withheld],
  );
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_PRODUCTS, hideable, defaults: hideable });
  return (
    <SectionCard
      title="CML by product"
      subtitle="SAR, before VAT"
      info="A product is yours, from Store → Products: every SKU attached to it (a SKU no product holds shows on its own, unassigned). Its ad spend comes from the Library products linked to it (“Ads from” on Store → Products); one linked to several products is shared by their net revenue. The rows add up to the totals."
      contentClassName="px-0"
    >
      <DataTable<PRow>
        columns={columns}
        rows={rows}
        rowKey={(x) => x.key}
        showTotals={rows.length > 0}
        minWidthClass="min-w-[640px]"
        empty={<span className="text-xs text-ink-2">No products sold in this range.</span>}
        {...cols.tableProps}
      />
    </SectionCard>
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
        {withheld ? "" : ` · CML ${money0(r.settledCml)} settled, ${money0(r.expectedCml)} expected from open orders`}
      </p>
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
