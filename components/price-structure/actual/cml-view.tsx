"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bar, CartesianGrid, Cell, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from "recharts";
import { Banknote, Coins, Megaphone, Package, Receipt } from "lucide-react";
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
import {
  computeActual,
  dailyCml,
  daysWithoutAds,
  marginOf,
  productOrdersPace,
  withoutDays,
  type ActualResult,
  type DayCml,
} from "@/price-structure/actual/engine";
import type { ActualFacts } from "@/price-structure/actual/facts";
import { int0, money0, pct1 } from "@/price-structure/format";
import { Num } from "../num";
import { PART_COLOR, productColor } from "../palette";
import { PsPageHeader } from "../ps-page-header";
import { SectionCard } from "../section-card";
import { useVersion } from "../version-provider";
import { StepBars, type StepBar } from "./step-bars";

const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const longDayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const dayLabel = (iso: string, long = false) => (long ? longDayFmt : dayFmt).format(new Date(`${iso}T00:00:00Z`));

/** "Dec 3", "Dec 3 – Dec 4", or "Dec 3, Dec 5 and 2 more days". */
/** Days whose ads aren't uploaded: margins leave them out (CML and Plan · vs actual). */
export function MissingAdsCallout({ missing }: { missing: readonly string[] }) {
  if (missing.length === 0) return null;
  return (
    <Callout tone="warn" size="md">
      No ad spend uploaded for {daysText(missing)}: margins leave {missing.length === 1 ? "that day" : "those days"} out until it is.{" "}
      <Link href="/uploads" className="text-brand hover:underline">
        Upload ads
      </Link>
    </Callout>
  );
}

function daysText(days: readonly string[]): string {
  if (days.length === 0) return "";
  const contiguous = days.every((d, i) => i === 0 || Date.parse(d) - Date.parse(days[i - 1]!) === 86_400_000);
  if (days.length === 1) return dayLabel(days[0]!);
  if (contiguous) return `${dayLabel(days[0]!)} – ${dayLabel(days[days.length - 1]!)}`;
  return days.length <= 3 ? days.map((d) => dayLabel(d)).join(", ") : `${dayLabel(days[0]!)}, ${dayLabel(days[1]!)} and ${days.length - 2} more days`;
}

/**
 * Pricing · CML (2026-12-04; percent first 2026-12-05): the REAL CML of a
 * range, read as a MARGIN — what share of net revenue is left after COGS and
 * ads (and Budget's extra costs), day by day and product by product. Money totals stay for the store
 * total → CML walk. Days whose ads aren't uploaded yet are left out of every
 * margin (shown hollow), so a missing upload never reads as a good day.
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
  const model = useMemo(() => {
    if (!data) return null;
    const r = computeActual(facts, data, plan);
    const missing = daysWithoutAds(facts);
    // Margins over the days that have their ads; totals over every day.
    const m = missing.length > 0 ? computeActual(withoutDays(facts, missing), data, plan) : r;
    return { r, m, missing, days: dailyCml(facts, data, r) };
  }, [facts, data, plan]);

  function setRange(nf: string | null, nt: string | null) {
    const p = new URLSearchParams(sp.toString());
    if (nf) p.set("from", nf);
    else p.delete("from");
    if (nt) p.set("to", nt);
    else p.delete("to");
    startNav(() => router.push(`?${p.toString()}`, { scroll: false }));
  }

  const hasData = facts.orders.length > 0 || facts.adSpend.length > 0 || facts.extraCosts.length > 0;
  return (
    <div className="space-y-4">
      <PsPageHeader
        title="CML"
        info="CML margin = what's left of net revenue after COGS, ad spend and extra costs. Real money from the store: delivered orders, plus open orders as far as the brand's delivery rate still expects them to arrive (each order day held to it, after its lost orders), minus COGS on each order's day, every platform's ad spend, and the extra costs in Budget (influencer deals, partnership ads) whose day has come. Shipping and COD fees count as revenue; the shipping cost is outside CML."
      />
      <FilterShell
        filters={[]}
        tier1={({ fullWidth }) => (
          <DateRangePicker from={from} to={to} onChange={setRange} remember fullWidth={fullWidth} fallback={resolvedRange} />
        )}
      />
      {!model ? null : !hasData ? (
        <Callout tone="info" size="md">
          No store orders or ad spend in this range.
        </Callout>
      ) : (
        <CmlBody {...model} />
      )}
    </div>
  );
}

function CmlBody({ r, m, missing, days }: { r: ActualResult; m: ActualResult; missing: string[]; days: DayCml[] }) {
  // Withheld while ANY sold unit in the RANGE has no cost (user decision,
  // 2026-12-06) — not only on the days with ads (`m`): r's CML and COGS money
  // showed beside the "withheld" callout when today sold an uncosted SKU.
  const withheld = !r.complete || !m.complete;
  // What open and uploaded orders are still expected to bring: the part of net revenue not yet delivered.
  const expectedNet = r.openExpectedNet + r.uploadedExpectedNet;
  const planMargin = m.plan ? marginOf(m.plan.netRevenue, m.plan.cogs, m.plan.adSpend, m.plan.cml).cml : null;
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
      <MissingAdsCallout missing={missing} />

      <div className="grid grid-cols-2 gap-3 @5xl/main:grid-cols-5">
        {/* The figure the three money tiles are a share of: a full row on the phone, the 2×2 under it. */}
        <div className="col-span-2 grid @5xl/main:col-span-1">
          <MetricCard
            label="Net revenue"
            icon={Banknote}
            value={`${money0(r.netRevenue)} SAR`}
            caption={
              <span className="tabular-nums">
                {expectedNet !== 0 && (
                  <>
                    {money0(expectedNet)} expected<span className="sr-only"> from open orders</span> ·{" "}
                  </>
                )}
                of {money0(r.netAll)} sales<span className="sr-only"> after VAT, before lost and expected-to-fail orders</span>
              </span>
            }
            hideBreakdown
          />
        </div>
        <MetricCard
          label="CML margin"
          icon={Coins}
          value={withheld ? "Incomplete" : pct1(m.cmlPct)}
          caption={
            withheld ? undefined : (
              <span className="tabular-nums">
                {money0(r.cml)} SAR{planMargin !== null ? ` · plan ${pct1(planMargin)}` : ""}
              </span>
            )
          }
          hideBreakdown
        />
        <MetricCard
          label="COGS"
          icon={Package}
          value={withheld ? "—" : pct1(m.cogsPct)}
          caption={withheld ? undefined : <span className="tabular-nums">{money0(r.cogs)} SAR</span>}
          hideBreakdown
        />
        <MetricCard
          label="Ad spend"
          icon={Megaphone}
          value={pct1(m.adPct)}
          caption={
            <span className="tabular-nums">
              {money0(r.adSpend)} SAR
              {r.extraCosts > 0 && ` · extra costs ${money0(r.extraCosts)}`}
            </span>
          }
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

      <DailyChart r={r} m={m} days={days} planMargin={planMargin} />
      <RevenueSplit m={m} withheld={withheld} />
      <ByProduct r={r} m={m} withheld={withheld} />
      <div className="grid grid-cols-1 gap-4 @5xl/main:grid-cols-2">
        <Waterfall r={r} withheld={withheld} />
        <OpenOrders r={r} />
      </div>
    </>
  );
}

const ALL = "__all__";

/**
 * CML margin day by day — the whole brand, or one product — against the
 * plan's margin. A day whose ads aren't uploaded shows hollow: its margin is
 * too high to judge by.
 */
function DailyChart({ r, m, days, planMargin }: { r: ActualResult; m: ActualResult; days: DayCml[]; planMargin: number | null }) {
  const [productKey, setProductKey] = useState(ALL);
  const product = productKey === ALL ? null : (r.products.find((p) => p.key === productKey) ?? null);
  const planLine = product
    ? product.planProduct
      ? (m.planCompare.find((c) => c.id === product.planProduct!.id)?.planMargin ?? null)
      : null
    : planMargin;
  const rows = days.map((d) => {
    const p = product ? d.byProduct[product.key] : null;
    const net = product ? (p?.netRevenue ?? 0) : d.netRevenue;
    const cml = product ? (p?.cml ?? 0) : d.cml;
    return {
      day: d.day,
      margin: net === 0 ? null : cml / net,
      cml,
      net,
      complete: d.complete,
      adsUploaded: d.adsUploaded,
      placed: d.placed,
      cogs: d.cogs,
      adSpend: d.adSpend,
      extraCosts: d.extraCosts,
    };
  });
  const judged = rows.filter((x) => x.adsUploaded && x.margin !== null);
  const anyIncomplete = rows.some((x) => !x.complete);
  const anyMissing = rows.some((x) => !x.adsUploaded);
  const best = judged.reduce<number | null>((mx, x) => (mx === null || x.margin! > mx ? x.margin : mx), null);
  const worst = judged.reduce<number | null>((mn, x) => (mn === null || x.margin! < mn ? x.margin : mn), null);
  return (
    <SectionCard
      title="CML margin by day"
      info="Each day's CML as a share of its net revenue, from that day's orders, ad spend and extra costs. The dashed line is the active plan's margin. Hollow days have no ad spend uploaded yet: their margin is too high to judge by."
      actions={
        <Select value={product ? product.key : ALL} onValueChange={setProductKey}>
          <SelectTrigger size="sm" className="h-8 max-w-[12rem] text-xs" aria-label="Product">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value={ALL}>All products</SelectItem>
            {r.products
              .filter((p) => p.revenue > 0)
              .map((p) => (
                <SelectItem key={p.key} value={p.key}>
                  <bdi>{p.name}</bdi>
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      }
    >
      {/* The line's key sits above the plot: drawn on the line, its words landed
          on the bars. */}
      {planLine !== null && (
        <p aria-hidden className="flex items-center justify-end gap-1.5 text-[11px] tabular-nums text-brand">
          <span className="w-5 border-t border-dashed border-brand" />
          Plan {pct1(planLine)}
        </p>
      )}
      <div
        className="h-56"
        role="img"
        aria-label={`CML margin by day${product ? ` for ${product.name}` : ""}: best ${pct1(best)}, worst ${pct1(worst)}${planLine !== null ? `, plan ${pct1(planLine)}` : ""}${anyMissing ? ". Some days have no ad spend uploaded" : ""}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart accessibilityLayer data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="day" tickFormatter={(d: string) => dayLabel(d)} tick={{ fill: "var(--ink-3)", fontSize: 10 }} stroke="var(--line-2)" minTickGap={16} />
            <YAxis
              tick={{ fill: "var(--ink-3)", fontSize: 10 }}
              stroke="var(--line-2)"
              width={44}
              tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
              // The plan's line always in view, however far from the days.
              domain={[(lo: number) => Math.min(0, lo, planLine ?? 0), (hi: number) => Math.max(0, hi, planLine ?? 0)]}
            />
            <ReferenceLine y={0} stroke="var(--line-2)" />
            {planLine !== null && (
              <ReferenceLine
                y={planLine}
                stroke="var(--brand)"
                strokeDasharray="4 3"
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
                    <div className="mt-1 tabular-nums text-ink">
                      {!d.complete ? "Incomplete: a unit has no cost" : d.margin === null ? "No sales" : `CML margin ${pct1(d.margin)}`}
                    </div>
                    {!d.adsUploaded && <div className="text-warn">No ad spend uploaded</div>}
                    <div className="tabular-nums text-ink-3">
                      CML {money0(d.cml)} of {money0(d.net)} SAR
                      {!product && ` · ${int0(d.placed)} orders · COGS ${money0(d.cogs)} · ads ${money0(d.adSpend)}${d.extraCosts > 0 ? ` · extra costs ${money0(d.extraCosts)}` : ""}`}
                    </div>
                  </ChartTooltip>
                );
              }}
            />
            <Bar dataKey="margin" isAnimationActive={false} radius={[2, 2, 0, 0]}>
              {rows.map((d) =>
                !d.adsUploaded ? (
                  <Cell key={d.day} fill="transparent" stroke={PART_COLOR.cml} strokeDasharray="3 2" />
                ) : (
                  <Cell key={d.day} fill={!d.complete ? "var(--ink-3)" : (d.margin ?? 0) < 0 ? "var(--neg)" : PART_COLOR.cml} />
                ),
              )}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {(anyIncomplete || anyMissing) && (
        <p className="mt-2 text-xs text-ink-2">
          {anyMissing ? "Hollow = no ad spend uploaded. " : ""}
          {anyIncomplete ? "Grey = a unit with no cost: not final." : ""}
        </p>
      )}
    </SectionCard>
  );
}

/** Products under this share of net revenue fold into one "Other products" bar. */
const SPLIT_MIN_SHARE = 0.01;

/**
 * Where each product's net revenue goes: COGS, ads, and the CML left — one
 * 100% bar per product, biggest first, the plan's margin as a tick.
 */
function RevenueSplit({ m, withheld }: { m: ActualResult; withheld: boolean }) {
  const rows = useMemo(() => {
    const sold = m.products.filter((p) => p.revenue > 0).sort((a, b) => b.revenue - a.revenue);
    const small = sold.filter((p) => p.revenue / m.netRevenue < SPLIT_MIN_SHARE);
    // One small product is shown by name: a group of one says less than the product.
    const big = small.length === 1 ? sold : sold.filter((p) => p.revenue / m.netRevenue >= SPLIT_MIN_SHARE);
    const rest = small.length === 1 ? [] : small;
    const out = big.map((p) => ({
      key: p.key,
      name: p.name,
      share: p.revenue / m.netRevenue,
      margin: p.margin,
      plan: p.planProduct ? (m.planCompare.find((c) => c.id === p.planProduct!.id)?.planMargin ?? null) : null,
    }));
    if (rest.length > 0) {
      const sum = (f: (p: (typeof rest)[number]) => number) => rest.reduce((s, p) => s + f(p), 0);
      const rev = sum((p) => p.revenue);
      out.push({
        key: "other",
        name: `${rest.length} other products`,
        share: rev / m.netRevenue,
        margin: marginOf(rev, sum((p) => p.cogs), sum((p) => p.adSpend), sum((p) => p.cml)),
        plan: null,
      });
    }
    return out;
  }, [m]);
  if (withheld || rows.length === 0) return null;
  return (
    <SectionCard
      title="Where each product's revenue goes"
      info="Each bar is one product's net revenue: COGS, ad spend, and the CML left, as shares of it. The black tick is the plan's margin for that product. Biggest products first; products under 1% of net revenue are grouped."
    >
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <Swatch color={PART_COLOR.cogs} label="COGS" />
        <Swatch color={PART_COLOR.marketing} label="Ad spend" />
        <Swatch color={PART_COLOR.cml} label="CML" />
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-ink" aria-hidden />
          Plan margin
        </span>
      </div>
      <ul className="space-y-2">
        {rows.map((x) => {
          const cogs = x.margin.cogs ?? 0;
          const ads = x.margin.ads ?? 0;
          const cml = x.margin.cml ?? 0;
          // A loss: COGS and ads fill the bar between them; the margin shows in the loss colour.
          const scale = Math.max(1, cogs + ads);
          return (
            <li
              key={x.key}
              className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3.5rem] items-center gap-3 text-xs @2xl/main:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_4rem]"
              aria-label={`${x.name}: CML margin ${pct1(cml)}, COGS ${pct1(cogs)}, ad spend ${pct1(ads)}${x.plan !== null ? `, plan ${pct1(x.plan)}` : ""}, ${pct1(x.share)} of net revenue`}
            >
              <span className="min-w-0">
                <span className="block truncate font-medium text-ink" dir="auto">
                  {x.name}
                </span>
                <span className="block tabular-nums text-ink-2">{pct1(x.share)} of revenue</span>
              </span>
              <span className="relative flex h-4 overflow-visible rounded-sm bg-surface-2">
                <span style={{ width: `${(cogs / scale) * 100}%`, background: PART_COLOR.cogs }} className="h-full first:rounded-l-sm" />
                <span style={{ width: `${(ads / scale) * 100}%`, background: PART_COLOR.marketing }} className="h-full" />
                <span style={{ width: `${(Math.max(0, cml) / scale) * 100}%`, background: PART_COLOR.cml }} className="h-full rounded-r-sm" />
                {x.plan !== null && x.plan > 0 && x.plan < 1 && (
                  <span className="absolute -inset-y-1 w-0.5 bg-ink" style={{ right: `${x.plan * 100}%` }} title={`Plan ${pct1(x.plan)}`} aria-hidden />
                )}
              </span>
              <span className={`text-right font-medium tabular-nums ${cml < 0 ? "text-neg" : "text-ink"}`}>{pct1(cml)}</span>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="size-2.5 rounded-sm" style={{ background: color }} aria-hidden />
      {label}
    </span>
  );
}

function pctCell(withheld: boolean, v: number | null | undefined) {
  return withheld || v === null || v === undefined ? "" : <Num value={v} kind="pct1" />;
}

type PRow =
  | {
      kind: "product";
      key: string;
      name: string;
      sub: string;
      color: string | null;
      placed: number;
      revenue: number;
      cml: number;
      margin: number | null;
      cogsPct: number | null;
      adPct: number | null;
    }
  | { kind: "other"; key: string; name: string; revenue: number | null; cml: number; warn?: boolean };

/**
 * Every product: its margins over the days with ads (`m`), its money over the
 * whole range (`r`); then what no product holds.
 */
function ByProduct({ r, m, withheld }: { r: ActualResult; m: ActualResult; withheld: boolean }) {
  const rows = useMemo<PRow[]>(() => {
    const mOf = new Map(m.products.map((p) => [p.key, p.margin]));
    const out: PRow[] = r.products.map((p) => {
      const mg = mOf.get(p.key);
      return {
        kind: "product",
        key: p.key,
        name: p.name,
        sub: `${p.skus.length > 1 ? `${p.skus.length} SKUs` : (p.skus[0] ?? "")}${p.unassigned ? " · unassigned" : ""}`,
        color: p.planProduct ? productColor(p.planProduct.colorSlot) : null,
        placed: p.placed,
        revenue: p.revenue,
        cml: p.cml,
        margin: mg?.cml ?? null,
        cogsPct: mg?.cogs ?? null,
        adPct: mg?.ads ?? null,
      };
    });
    out.sort((a, b) => (b.revenue ?? 0) - (a.revenue ?? 0));
    if (r.fees !== 0) out.push({ kind: "other", key: "fees", name: "Shipping and COD fees", revenue: r.fees, cml: r.fees });
    if (r.withoutProductsNet !== 0) out.push({ kind: "other", key: "noproducts", name: "Orders without products", revenue: r.withoutProductsNet, cml: r.withoutProductsNet, warn: true });
    for (const a of r.adsNotTied) out.push({ kind: "other", key: `ads:${a.productId}`, name: `Ads for ${a.productName}, not linked to a product`, revenue: null, cml: -a.spend, warn: true });
    for (const c of r.extraCostRows) out.push({ kind: "other", key: `cost:${c.id}`, name: `Extra cost: ${c.name}`, revenue: null, cml: -c.spend });
    return out;
  }, [r, m]);

  const columns: DataColumn<PRow>[] = useMemo(
    () => [
      {
        key: "name",
        label: "Product",
        pinned: true,
        render: (x) =>
          x.kind === "product" ? (
            <span className="flex min-w-0 max-w-[11rem] items-center gap-2 sm:max-w-[20rem]" title={x.name}>
              <span className="size-2 shrink-0 rounded-full" style={{ background: x.color ?? "var(--ink-3)" }} aria-hidden />
              <span className="min-w-0">
                <span className="block truncate font-medium" dir="auto">
                  {x.name}
                </span>
                {x.sub && <span className="block truncate text-xs text-ink-2">{x.sub}</span>}
              </span>
            </span>
          ) : (
            <span className={`block max-w-[11rem] truncate sm:max-w-[20rem] ${x.warn ? "text-warn" : ""}`} title={x.name}>{x.name}</span>
          ),
        total: () => "Total",
      },
      {
        key: "cmlPct",
        label: "CML margin",
        align: "right",
        render: (x) => (x.kind === "product" ? <span className="font-medium">{pctCell(withheld, x.margin)}</span> : ""),
        total: () => <span className="font-medium">{pctCell(withheld, m.cmlPct)}</span>,
      },
      { key: "cogsPct", label: "COGS", align: "right", render: (x) => (x.kind === "product" ? pctCell(withheld, x.cogsPct) : ""), total: () => pctCell(withheld, m.cogsPct) },
      { key: "adPct", label: "Ad spend", align: "right", render: (x) => (x.kind === "product" ? pctCell(withheld, x.adPct) : ""), total: () => pctCell(withheld, m.adPct) },
      {
        key: "revenue",
        label: "Net revenue",
        align: "right",
        render: (x) => <span className="tabular-nums text-ink-2">{x.revenue === null ? "" : money0(x.revenue)}</span>,
        total: () => <span className="tabular-nums text-ink-2">{money0(r.netRevenue)}</span>,
      },
      {
        key: "cml",
        label: "CML",
        align: "right",
        render: (x) => (withheld ? "" : <Num value={x.cml} kind="money0" />),
        total: () => (withheld ? "—" : <Num value={r.cml} kind="money0" />),
      },
      {
        key: "placed",
        label: "Orders",
        align: "right",
        render: (x) => <span className="tabular-nums">{x.kind === "other" ? "" : int0(x.placed)}</span>,
        // The column's own total — orders per product, as its rows and the plan
        // count them; the Orders tile above counts each order once.
        total: () => <span className="tabular-nums">{int0(productOrdersPace(r).placed)}</span>,
      },
    ],
    [r, m, withheld],
  );
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_PRODUCTS, hideable, defaults: hideable });
  return (
    <SectionCard
      title="By product"
      subtitle="margins, then SAR before VAT"
      info="A product is yours, from Store → Products: every SKU attached to it (a SKU no product holds shows on its own, unassigned). Margins are shares of its net revenue over the days with ads uploaded; Net revenue, CML and Orders cover every day. Its ad spend comes from the Library products linked to it (“Ads from” on Store → Products); one linked to several products is shared by their net revenue."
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
          ...(r.extraCosts > 0 ? [{ key: "extra", label: "Extra costs", value: neg(r.extraCosts), kind: "step" as const, color: PART_COLOR.marketing }] : []),
          { key: "cml", label: "CML", value: r.cml, kind: "total", color: PART_COLOR.cml, strong: true },
        ] satisfies StepBar[])),
  ];
  return (
    <SectionCard
      title="From the store total to CML"
      subtitle="SAR, every day of the range"
      info="The store total is every order in the range, as Store · Insights counts it. Lost = cancelled, deleted or returned. Open orders: what each order day still expects to fail under the brand's delivery rate, after the orders it has already lost."
    >
      <StepBars bars={bars} />
      <p className="mt-3 border-t border-line pt-2 text-xs text-ink-2 tabular-nums">
        Includes {money0(r.fees)} of shipping and COD fees
        {withheld ? "" : ` · CML ${money0(r.settledCml)} settled, ${money0(r.expectedCml)} expected from open orders`}
      </p>
    </SectionCard>
  );
}

/** Open-orders columns a person opts into: the rest of the day's story, kept off the phone's width by default. */
const OPEN_DEFAULT_HIDDEN = ["delivered", "openNet"];

/** A count that can be fractional (an expected number of orders): whole when it is, one decimal otherwise. */
const count1 = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? int0(v) : v.toFixed(1));

function OpenOrders({ r }: { r: ActualResult }) {
  type Row = ActualResult["open"][number];
  const t = r.openTotal;
  const num = (v: string) => <span className="tabular-nums">{v}</span>;
  const columns: DataColumn<Row>[] = useMemo(
    () => [
      { key: "day", label: "Order day", pinned: true, render: (o) => num(o.day), total: () => "Total" },
      { key: "placed", label: "Orders", align: "right", render: (o) => num(int0(o.placed)), total: () => num(int0(t.placed)) },
      { key: "delivered", label: "Delivered", align: "right", render: (o) => num(int0(o.delivered)), total: () => num(int0(t.delivered)) },
      { key: "lost", label: "Lost", align: "right", render: (o) => num(int0(o.lost)), total: () => num(int0(t.lost)) },
      { key: "open", label: "Open", align: "right", render: (o) => num(int0(o.open)), total: () => num(int0(t.open)) },
      {
        key: "fail",
        label: "Expected to fail",
        align: "right",
        render: (o) => num(count1(o.projectedFail)),
        total: () => num(count1(t.projectedFail)),
      },
      { key: "factor", label: "Each counts at", align: "right", render: (o) => num(pct1(o.factor)), total: () => num(pct1(t.factor)) },
      { key: "openNet", label: "Open net revenue", align: "right", render: (o) => num(money0(o.openNet)), total: () => num(money0(t.openNet)) },
      { key: "expected", label: "Expected", align: "right", render: (o) => num(money0(o.expectedNet)), total: () => num(money0(t.expectedNet)) },
    ],
    [t],
  );
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_OPEN, hideable, defaults: hideable, defaultHidden: OPEN_DEFAULT_HIDDEN });
  return (
    <SectionCard
      title="Open orders"
      subtitle={`Held to ${pct1(r.deliveryRate)} delivered`}
      info="Each order day is held to the brand's delivery rate (Configuration → Brands), counted in orders, not money. The rate says how many of the day's orders end undelivered; the ones already lost count toward that, and only the rest is expected to fail, spread evenly over the day's open orders. A day already past the rate expects nothing more. Uploaded orders with no status count as open. Money is SAR before VAT."
      contentClassName="px-0"
    >
      <DataTable<Row>
        columns={columns}
        rows={r.open}
        rowKey={(o) => o.day}
        showTotals={r.open.length > 1}
        empty={<span className="text-xs text-ink-2">Every order in this range is closed.</span>}
        {...cols.tableProps}
      />
    </SectionCard>
  );
}

