"use client";

import { useSearchParams } from "next/navigation";
import { Banknote, Coins, Megaphone, Package, Percent, Receipt } from "lucide-react";
import Link from "@/components/nav/link";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { FilterShell } from "@/components/filters/filter-shell";
import { PageHeader } from "@/components/layout/page-header";
import { MetricCard } from "@/components/overview/metric-card";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useRouter } from "@/lib/brand-nav";
import type { DateRangeValue } from "@/lib/date-presets";
import { useNavTransition } from "@/lib/nav-progress";
import { deltaVsLabel } from "@/lib/period";
import type { Figure, PlanAgainst, ResultsModel } from "@/price-structure/actual/results";
import { int0, money0, pct1, pp1, signedPct1, usd0 } from "@/price-structure/format";
import { PART_LABEL } from "../palette";
import { DailyChart } from "./daily-chart";
import { dayLabel, daysText } from "./days";
import { Gap, GapPct, GapPts } from "./gap";
import { PeriodTable } from "./period-table";
import { ProductResults } from "./product-results";
import { StoreMoney } from "./store-money";
import { WhyGap } from "./why-gap";

/**
 * Pricing · Results (2026-12-25; was CML and Plan · vs actual): what the
 * brand really kept over a range, beside what was planned for it. CML share
 * and net revenue lead; then where the rest went, day by day, product by
 * product, and why it differs from the plan. Everything is worked out on the
 * server (`price-structure/actual/results.ts`).
 */
export function ResultsView({
  model,
  from,
  to,
  resolvedRange,
  canEdit,
}: {
  model: ResultsModel;
  /** Raw URL range (null when absent) and what it resolved to. */
  from: string | null;
  to: string | null;
  resolvedRange: DateRangeValue;
  /** `price_structure.edit`: may choose how ad spend is shared. */
  canEdit: boolean;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const [, startNav] = useNavTransition();
  const go = (set: Record<string, string | null>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(set)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    startNav(() => router.push(`?${p.toString()}`, { scroll: false }));
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Pricing"
        title="Results"
        info="CML = what's left of net revenue after COGS, ad spend and Budget's extra costs. SAR, before VAT. Delivered orders count in full; open orders count as far as the brand's delivery rate still expects them to arrive; lost orders bring nothing. The shipping cost and payment fees are not in it."
      />
      <FilterShell
        filters={[]}
        tier1={({ fullWidth }) => (
          <DateRangePicker from={from} to={to} onChange={(f, t) => go({ from: f, to: t })} remember fullWidth={fullWidth} fallback={resolvedRange} />
        )}
        toolbar={() => (
          <SegmentedControl<PlanAgainst>
            ariaLabel="Compare with"
            value={model.against}
            onChange={(v) => go({ against: v === "now" ? "now" : null })}
            options={[
              { value: "then", label: "Plan at the time", title: "Each day against the setup that was live that day" },
              { value: "now", label: "Current plan", title: "Every day against the setup that is live now" },
            ]}
          />
        )}
      />
      {!model.hasData ? (
        <EmptyState size="lg" title="No orders or ad spend in these dates" hint="Choose other dates." />
      ) : (
        <Body model={model} canEdit={canEdit} />
      )}
    </div>
  );
}

function Body({ model, canEdit }: { model: ResultsModel; canEdit: boolean }) {
  const f = model.figures;
  const prev = (value: string) => deltaVsLabel(model.from, model.to, value);
  return (
    <>
      <Notices model={model} />
      {/* The two that lead, each on its own half; the four that explain them under. */}
      <div className="grid grid-cols-1 gap-3 @2xl/main:grid-cols-2">
        <MetricCard
          label="CML"
          icon={Percent}
          value={model.withheld ? "Incomplete" : pct1(f.cmlPct.value)}
          caption={<Against f={f.cmlPct} kind="share" />}
          footer={<Before f={f.cmlPct} kind="share" title={prev(pct1(f.cmlPct.prev))} />}
          hideBreakdown
        />
        <MetricCard
          label="Net revenue"
          icon={Banknote}
          value={`${money0(f.netRevenue.value)} SAR`}
          caption={<Against f={f.netRevenue} kind="money" />}
          footer={<Before f={f.netRevenue} kind="money" title={prev(money0(f.netRevenue.prev))} />}
          hideBreakdown
        />
      </div>
      <div className="grid grid-cols-2 gap-3 @4xl/main:grid-cols-4">
        <MetricCard
          size="sm"
          label="COGS"
          icon={Package}
          value={pct1(f.cogsPct.value)}
          caption={<Against f={f.cogsPct} kind="share" lowerIsBetter />}
          footer={<Before f={f.cogsPct} kind="share" title={prev(pct1(f.cogsPct.prev))} />}
          hideBreakdown
        />
        <MetricCard
          size="sm"
          label={PART_LABEL.marketing}
          icon={Megaphone}
          value={pct1(f.adPct.value)}
          caption={<Against f={f.adPct} kind="share" lowerIsBetter />}
          footer={
            <>
              <Before f={f.adPct} kind="share" title={prev(pct1(f.adPct.prev))} />
              <span className="block tabular-nums">
                {usd0(model.adSpendUsd)}
                {(f.extraPct.value ?? 0) > 0 && ` · extra costs ${pct1(f.extraPct.value)}`}
              </span>
            </>
          }
          hideBreakdown
        />
        <MetricCard
          size="sm"
          label="CML"
          icon={Coins}
          value={model.withheld ? "Incomplete" : f.cml.value === null ? "—" : `${money0(f.cml.value)} SAR`}
          caption={<Against f={f.cml} kind="money" />}
          footer={<Before f={f.cml} kind="money" title={prev(money0(f.cml.prev))} />}
          hideBreakdown
        />
        <MetricCard
          size="sm"
          label="Orders"
          icon={Receipt}
          value={int0(f.orders.value)}
          caption={<Against f={f.orders} kind="count" />}
          footer={<Before f={f.orders} kind="count" title={prev(int0(f.orders.prev))} />}
          hideBreakdown
        />
      </div>
      <DailyChart model={model} />
      <PeriodTable model={model} />
      <ProductResults model={model} canEdit={canEdit} />
      <WhyGap model={model} />
      <StoreMoney model={model} />
    </>
  );
}

type Kind = "share" | "money" | "count";
const show = (kind: Kind, v: number) => (kind === "share" ? pct1(v) : kind === "money" ? money0(v) : int0(v));

/** The plan beside a figure, and how far from it: "plan 40.2% · −3.4 pp". */
function Against({ f, kind, lowerIsBetter = false }: { f: Figure; kind: Kind; lowerIsBetter?: boolean }) {
  if (f.plan === null) return null;
  return (
    <span className="tabular-nums">
      plan {show(kind, f.plan)}
      {f.value !== null && (
        <>
          {" · "}
          {kind === "share" ? (
            <GapPts v={f.value - f.plan} lowerIsBetter={lowerIsBetter} />
          ) : f.plan > 0 ? (
            <GapPct v={f.value / f.plan - 1} />
          ) : (
            <Gap value={f.value - f.plan} text={money0(f.value - f.plan)} />
          )}
        </>
      )}
    </span>
  );
}

/** The change from the equal period before, small and uncoloured: the plan owns the colour. */
function Before({ f, kind, title }: { f: Figure; kind: Kind; title: string }) {
  if (f.value === null || f.prev === null) return null;
  const change = kind === "share" ? pp1(f.value - f.prev) : f.prev > 0 ? signedPct1(f.value / f.prev - 1) : null;
  if (change === null) return null;
  return (
    <span className="block tabular-nums" title={title}>
      {change} vs the period before
    </span>
  );
}

function Notices({ model }: { model: ResultsModel }) {
  const w = model.withheld;
  return (
    <>
      {w && (
        <Callout tone="warn" size="md">
          CML waits for the cost of{" "}
          {w.units > 0 ? (
            <>
              <Names names={w.products} />.{" "}
              <Link href="/store/products" className="text-brand hover:underline">
                Add the cost
              </Link>
            </>
          ) : (
            <>
              {int0(w.ordersWithoutProducts)} uploaded {w.ordersWithoutProducts === 1 ? "order that lists" : "orders that list"} no products. Choose
              dates inside the Salla feed.
            </>
          )}
        </Callout>
      )}
      {model.missingAds.length > 0 && (
        <Callout tone="warn" size="md">
          No ads uploaded for {daysText(model.missingAds)}: CML and the percentages leave {model.missingAds.length === 1 ? "it" : "them"} out.{" "}
          <Link href="/uploads" className="text-brand hover:underline">
            Upload ads
          </Link>
        </Callout>
      )}
      {model.setups.length === 0 ? (
        <Callout tone="info" size="md">
          Nothing was planned for these dates.{" "}
          <Link href="/price-structure/plan" className="text-brand hover:underline">
            Open the plan
          </Link>
        </Callout>
      ) : (
        <p className="text-xs text-ink-2">
          Plan:{" "}
          {model.setups.map((s, i) => (
            <span key={`${s.name}${s.from}`}>
              {i > 0 && ", "}
              <bdi>{s.name}</bdi>
              {model.setups.length > 1 && ` (${dayLabel(s.from)} – ${dayLabel(s.to)})`}
            </span>
          ))}
        </p>
      )}
      {model.notInPlan.length > 0 && (
        <Callout tone="info" size="md">
          Sold, but not in the plan: <Names names={model.notInPlan} />.
        </Callout>
      )}
    </>
  );
}

/** Up to three names, then how many more. */
function Names({ names }: { names: readonly string[] }) {
  return (
    <>
      {names.slice(0, 3).map((n, i) => (
        <span key={n}>
          {i > 0 && ", "}
          <bdi>{n}</bdi>
        </span>
      ))}
      {names.length > 3 && ` and ${names.length - 3} more`}
    </>
  );
}

