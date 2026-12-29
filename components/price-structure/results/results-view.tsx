"use client";

import { useSearchParams } from "next/navigation";
import { Banknote, Coins, Megaphone, Package, Percent, Receipt, Wallet } from "lucide-react";
import Link from "@/components/nav/link";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { FilterShell } from "@/components/filters/filter-shell";
import { PageHeader } from "@/components/layout/page-header";
import { MetricCard } from "@/components/overview/metric-card";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Chip } from "@/components/ui/chip";
import { Explain } from "@/components/explain/explain";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useRouter } from "@/lib/brand-nav";
import type { DateRangeValue } from "@/lib/date-presets";
import { useNavTransition } from "@/lib/nav-progress";
import { deltaVsLabel } from "@/lib/period";
import { cn } from "@/lib/utils";
import type { Figure, PlanAgainst, ResultsModel } from "@/price-structure/actual/results";
import { int0, money0, pct1, pp1, signedPct1, usd0 } from "@/price-structure/format";
import { PART_LABEL } from "../palette";
import { LeadFigure, SectionCard } from "../section-card";
import { DailyChart } from "./daily-chart";
import { SalesMixSection } from "./mix";
import { dayLabel, daysText } from "./days";
import { Against, type Kind } from "./against";
import { PeriodTable } from "./period-table";
import { ProductResults } from "./product-results";
import { OpenOrdersSection, StoreTotal, storeTotalBars } from "./store-money";
import { explainsGap, WhyGap } from "./why-gap";

/**
 * Pricing · Results (2026-12-25; was CML and Plan · vs actual): what the
 * brand really kept over a range, beside what was planned for it. CML share
 * and net revenue lead; then where the rest went, day by day, product by
 * product (the sales mix beside the plan's, then each one's margins), and why it differs from the plan. Everything is worked out on the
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
    <div className="space-y-6">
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
        notes={model.hasData && model.setups.length > 0 ? <PlannedBy setups={model.setups} /> : undefined}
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
      <div className="grid gap-4 @4xl/main:grid-cols-12">
        <SectionCard className={cn("min-w-0", model.withheld ? "@4xl/main:col-span-8" : "@4xl/main:col-span-12")} title="What was really kept" contentClassName="space-y-3">
          {/* The two that lead, then the five that explain them. */}
          <div className="grid grid-cols-1 gap-3 @2xl/main:grid-cols-2">
            <LeadFigure>
              <MetricCard
                variant="quiet"
                label="Real CML"
                icon={Percent}
                value={model.withheld ? "Incomplete" : pct1(f.cmlPct.value)}
                caption={<Against f={f.cmlPct} kind="share" />}
                footer={<Before f={f.cmlPct} kind="share" title={prev(pct1(f.cmlPct.prev))} />}
                hideBreakdown
                explain={{
                  k: "pricing.realCml",
                  steps: model.withheld
                    ? undefined
                    : [
                        { label: "COGS", value: pct1(f.cogsPct.value) },
                        { label: PART_LABEL.marketing, value: pct1(f.adPct.value) },
                        { label: "Extra costs", value: pct1(f.extraPct.value) },
                      ],
                }}
              />
            </LeadFigure>
            <LeadFigure>
              <MetricCard
                variant="quiet"
                label="Net revenue"
                icon={Banknote}
                value={`${money0(f.netRevenue.value)} SAR`}
                caption={<Against f={f.netRevenue} kind="money" />}
                footer={<Before f={f.netRevenue} kind="money" title={prev(money0(f.netRevenue.prev))} />}
                hideBreakdown
                explain={{
                  k: "pricing.netRevenue",
                  // The same steps the card at the foot of the page draws, without the result itself.
                  steps: storeTotalBars(model.store)
                    .filter((b) => b.key !== "net")
                    .map((b) => ({ label: b.label, value: money0(Math.round(b.value) || 0) })),
                }}
              />
            </LeadFigure>
          </div>
          <div className={cn("grid grid-cols-2 gap-3 [&>:last-child]:col-span-2 @2xl/main:grid-cols-3", !model.withheld && "@4xl/main:grid-cols-5 @4xl/main:[&>:last-child]:col-span-1")}>
            <MetricCard
              size="sm"
              variant="quiet"
              label="COGS"
              icon={Package}
              value={pct1(f.cogsPct.value)}
              caption={<Against f={f.cogsPct} kind="share" lowerIsBetter />}
              footer={<Before f={f.cogsPct} kind="share" title={prev(pct1(f.cogsPct.prev))} />}
              hideBreakdown
              explain={{ k: "pricing.cogs" }}
            />
            <MetricCard
              size="sm"
              variant="quiet"
              label={PART_LABEL.marketing}
              icon={Megaphone}
              value={pct1(f.adPct.value)}
              caption={<Against f={f.adPct} kind="share" lowerIsBetter />}
              footer={
                <>
                  <Before f={f.adPct} kind="share" title={prev(pct1(f.adPct.prev))} />
                  <span className="block tabular-nums">{usd0(model.adSpendUsd)}</span>
                </>
              }
              hideBreakdown
              explain={{ k: "pricing.marketing" }}
            />
            <MetricCard
              size="sm"
              variant="quiet"
              label="Extra costs"
              icon={Wallet}
              value={pct1(f.extraPct.value)}
              caption={<Against f={f.extraPct} kind="share" lowerIsBetter />}
              footer={<Before f={f.extraPct} kind="share" title={prev(pct1(f.extraPct.prev))} />}
              hideBreakdown
              explain={{ k: "pricing.extraCosts" }}
            />
            <MetricCard
              size="sm"
              variant="quiet"
              label="CML"
              icon={Coins}
              value={model.withheld ? "Incomplete" : f.cml.value === null ? "—" : `${money0(f.cml.value)} SAR`}
              caption={<Against f={f.cml} kind="money" />}
              footer={<Before f={f.cml} kind="money" title={prev(money0(f.cml.prev))} />}
              hideBreakdown
              explain={{ k: "pricing.cmlSar" }}
            />
            <MetricCard
              size="sm"
              variant="quiet"
              label="Orders"
              icon={Receipt}
              value={int0(f.orders.value)}
              caption={<Against f={f.orders} kind="count" />}
              footer={<Before f={f.orders} kind="count" title={prev(int0(f.orders.prev))} />}
              hideBreakdown
              explain={{ k: "pricing.orders" }}
            />
          </div>
        </SectionCard>
        {model.withheld && <HeldBack w={model.withheld} />}
      </div>
      <DailyChart model={model} />
      <PeriodTable model={model} />
      <SalesMixSection model={model} />
      <ProductResults model={model} canEdit={canEdit} />
      <div className="grid items-start gap-4 @4xl/main:grid-cols-12">
        {explainsGap(model) && (
          <div className="min-w-0 @4xl/main:col-span-7">
            <WhyGap model={model} />
          </div>
        )}
        <div className={cn("min-w-0", explainsGap(model) ? "@4xl/main:col-span-5" : "@4xl/main:col-span-12")}>
          <StoreTotal model={model} />
        </div>
      </div>
      <OpenOrdersSection model={model} />
    </>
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
  return (
    <>
      {model.missingAds.length > 0 && (
        <Callout tone="warn" size="md">
          No ads uploaded for{" "}
          <Explain k="pricing.notFinal" value={daysText(model.missingAds)}>
            {daysText(model.missingAds)}
          </Explain>
          : CML and the percentages leave {model.missingAds.length === 1 ? "it" : "them"} out.{" "}
          <Link href="/uploads" className="text-module-ink hover:underline">
            Upload ads
          </Link>
        </Callout>
      )}
      {model.setups.length === 0 ? (
        <Callout tone="info" size="md">
          Nothing was planned for these dates.{" "}
          <Link href="/price-structure/plan" className="text-module-ink hover:underline">
            Open the plan
          </Link>
        </Callout>
      ) : null}
      {model.notInPlan.length > 0 && (
        <Callout tone="info" size="md">
          Sold, but not in the plan: <Names names={model.notInPlan} />.
        </Callout>
      )}
    </>
  );
}

/** Which setup was the plan, and when, under the dates. */
function PlannedBy({ setups }: { setups: ResultsModel["setups"] }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
      <Explain k="pricing.vsPlan">Plan</Explain>
      {setups.map((s) => (
        <Chip key={`${s.name}${s.from}`} tone="brand" className="max-w-full tabular-nums">
          <bdi className="truncate">{s.name}</bdi>
          {setups.length > 1 && ` ${dayLabel(s.from)} – ${dayLabel(s.to)}`}
        </Chip>
      ))}
    </div>
  );
}

/** CML is not shown while a sold unit has no cost: which, and the way to add it, beside the figures. */
function HeldBack({ w }: { w: NonNullable<ResultsModel["withheld"]> }) {
  return (
    <SectionCard
      className="min-w-0 @4xl/main:col-span-4"
      title="CML is held back"
      info="A margin with a missing cost would look better than it is, so none is shown."
      contentClassName="flex flex-1 flex-col gap-4"
    >
      {w.units > 0 ? (
        <>
          <p className="text-sm text-ink-2">
            It waits for the cost of <span className="font-semibold text-ink"><Names names={w.products} /></span>.
          </p>
          <Button asChild size="sm" className="self-start">
            <Link href="/store/products">Add the cost</Link>
          </Button>
        </>
      ) : (
        <p className="text-sm text-ink-2">
          It waits for the cost of {int0(w.ordersWithoutProducts)} uploaded {w.ordersWithoutProducts === 1 ? "order that lists" : "orders that list"} no
          products. Choose dates inside the Salla feed.
        </p>
      )}
    </SectionCard>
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

