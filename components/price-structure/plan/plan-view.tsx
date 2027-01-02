"use client";

import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Banknote, Boxes, Coins, Gauge, Megaphone, Package, PackageCheck, Target as TargetIcon } from "lucide-react";
import Link from "@/components/nav/link";
import { MetricCard } from "@/components/overview/metric-card";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Chip } from "@/components/ui/chip";
import { Explain } from "@/components/explain/explain";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";
import { blend, roasFor } from "@/price-structure/engine/blend";
import { METRICS } from "@/price-structure/engine/metrics";
import { computePlan, planDates, planExtraPerDay, planOf, planSells } from "@/price-structure/engine/plan";
import { evenPlan } from "@/price-structure/engine/sample";
import { isRoasTargetMetric, resolveRoasTarget } from "@/price-structure/engine/targets";
import type { Plan, VersionData } from "@/price-structure/engine/types";
import { formatMetric, money0, num2, pct1, roas2, usd0, usd2 } from "@/price-structure/format";
import { LADDER_COLOR, productColor } from "../palette";
import { PsPageHeader } from "../ps-page-header";
import { RiyalBars, type RiyalRow } from "../riyal-bars";
import { RoasTargetPicker } from "../roas-target-picker";
import { LeadFigure, SectionCard } from "../section-card";
import { useVersion } from "../version-provider";
import { useViewPref } from "../view-prefs";
import { PlanBreakdown } from "./plan-breakdown";
import { PlanBodySkeleton } from "./plan-skeleton";
import { PER_OPTIONS, PerSwitch, PlanPeriod, PlanSetup, type Per } from "./plan-setup";
import { RoasLadder, type LadderMark } from "./roas-ladder";
import { CommitToBudget, BudgetDrift, type BudgetSide } from "./commit-to-budget";
import { SalesMix } from "./sales-mix";

const INTRO =
  "How much to sell and how much to spend on ads. Start from orders or revenue, split them over products and offers, and read the CML that is left. CML counts delivered orders, before VAT, after COGS, ads and Budget's extra costs on the plan's dates.";

/** Plan (2026-12-25): one plan per setup; volume, mix and ad spend → a revenue target, a spend target and the CML. */
export function PlanView({ budget }: { budget: BudgetSide }) {
  const { open: version, updateData, access, extras } = useVersion();
  const v = useSearchParams().get("v");
  const [perPref, setPer] = useViewPref<Per>("plan.per", "plan", PER_OPTIONS);
  const data = version?.data;
  const plan = data ? planOf(data) : null;
  const planId = plan?.id;
  const extra = plan ? planExtraPerDay(plan, extras) : 0;
  const result = useMemo(() => (data && plan ? computePlan(plan, data.products, data.settings, extra) : null), [data, plan, extra]);
  const setPlan = useCallback(
    (fn: (p: Plan) => Plan) => {
      if (planId) updateData(`data.plans.${planId}`, (d) => ({ ...d, plans: d.plans.map((p) => (p.id === planId ? fn(p) : p)) }));
    },
    [updateData, planId],
  );

  if (!version || !data) {
    return (
      <>
        <PsPageHeader title="Plan" info={INTRO} />
        <PlanBodySkeleton />
      </>
    );
  }
  const labHref = `/price-structure/lab${v ? `?v=${v}` : ""}`;
  if (data.products.length === 0) {
    return (
      <>
        <PsPageHeader title="Plan" info={INTRO} />
        <EmptyState
          title="No products yet"
          hint="A plan splits orders over products and offers."
          action={
            <Button asChild size="sm">
              <Link href={labHref}>Add your first product</Link>
            </Button>
          }
        />
      </>
    );
  }
  if (!plan || !result) {
    const add = () => {
      const next = evenPlan("Plan", data.products);
      updateData([`data.plans.${next.id}`, "data.activePlanId"], (d) => ({ ...d, plans: [...d.plans, next], activePlanId: next.id }));
    };
    return (
      <>
        <PsPageHeader title="Plan" info={INTRO} />
        <EmptyState title="No plan yet" hint="Start with 100 orders a day, split evenly." action={access.edit ? <Button size="sm" onClick={add}>Start a plan</Button> : undefined} />
      </>
    );
  }

  const s = data.settings;
  const dates = planDates(plan);
  const per: Per = perPref === "plan" && !dates ? "month" : perPref;
  const mult = per === "plan" ? result.days : per === "day" ? 1 : per === "week" ? 7 : 30;
  const perLabel = per === "plan" ? "in the plan" : per === "day" ? "a day" : per === "week" ? "a week" : dates ? "in 30 days" : "a month";
  const b = result.total;
  const sells = planSells(result);
  const roasTarget = resolveRoasTarget(data.targets, data.roasTargetId);
  const target = roasTarget && isRoasTargetMetric(roasTarget.metric) ? { ...roasTarget, metric: roasTarget.metric } : null;
  const roasA = target ? roasFor(b, target.metric, target.a) : NaN;
  const roasB = target ? roasFor(b, target.metric, target.b) : NaN;
  const short = target ? METRICS[target.metric].short : "";
  // What both ROAS figures are worked out from, as the tiles above already show them.
  const roasSteps = [
    { label: "Revenue, incl. VAT", value: `${money0(b.gross * mult)} SAR` },
    { label: "Net revenue", value: `${money0(b.netRevenue * mult)} SAR` },
    { label: "Ad spend", value: `${money0(b.adSpend * mult)} SAR` },
  ];
  // What is left of net revenue, as the engine takes it apart (plan.ts: profit = net revenue − COGS − extra costs − ads).
  const cmlSteps = [
    { label: "Net revenue", value: `${money0(b.netRevenue * mult)} SAR` },
    { label: "COGS", value: `${money0(b.cogs * mult)} SAR` },
    { label: "Ad spend", value: `${money0(b.adSpend * mult)} SAR` },
    ...(result.extra > 0 ? [{ label: "Extra costs", value: `${money0(result.extra * mult)} SAR` }] : []),
  ];
  const goalShort = plan.goalBy === "revenue" ? (plan.revenueGoal ?? 0) - b.gross * result.days : 0;

  const marks: LadderMark[] = [
    ...(target
      ? [
          { key: "a", label: `Target A (${short} ${formatMetric(target.metric, target.a)})`, value: roasA, color: LADDER_COLOR.targetA },
          { key: "b", label: `Target B (${formatMetric(target.metric, target.b)})`, value: roasB, color: LADDER_COLOR.targetB },
        ]
      : []),
    { key: "plan", label: "This plan", value: b.platformRoas, color: LADDER_COLOR.baked },
  ];
  const riyalRows: RiyalRow[] = [
    { key: "all", label: "Whole plan", netRevenue: b.netRevenue, parts: { cml: b.profit, cogs: b.cogs, marketing: b.adSpend }, extra: result.extra, emphasis: true },
    ...data.products
      .map((p) => ({ p, pb: blend(result.lines.filter((l) => l.product.id === p.id), s) }))
      .filter(({ pb }) => pb.orders > 0)
      .map(({ p, pb }) => ({
        key: p.id,
        label: p.name,
        color: productColor(p.colorSlot),
        netRevenue: pb.netRevenue,
        parts: { cml: pb.profit, cogs: pb.cogs, marketing: pb.adSpend },
      })),
    ...(result.other.netRevenue > 0
      ? [{ key: "other", label: "Other products", netRevenue: result.other.netRevenue, parts: { cml: result.other.cml, cogs: result.other.cogs, marketing: 0 } }]
      : []),
  ];

  return (
    <>
      <PsPageHeader
        title="Plan"
        info={INTRO}
        action={<CommitToBudget budget={budget} plan={plan} result={result} usdToSar={s.usdToSar} />}
        bar={<PlanPeriod plan={plan} onChange={setPlan} extrasExist={extras.length > 0} readOnly={!access.edit} />}
        tools={<PerSwitch per={per} onPer={setPer} dated={dates !== null} />}
      />
      <OtherPlans data={data} current={plan} setupName={version.name} />
      <BudgetDrift budget={budget} plan={plan} result={result} usdToSar={s.usdToSar} />
      {result.outOfReach && (
        <Callout tone="neg" size="md">
          A {pct1(plan.cmlGoal ?? 0)} CML is out of reach: with no ads at all this plan keeps {pct1(b.margin)}.
        </Callout>
      )}
      {goalShort > 1 && result.offers.orders > 0 && (
        <Callout tone="warn" size="md">
          This mix brings {money0(b.gross * result.days)} SAR, not {money0(plan.revenueGoal ?? 0)}: every order is typed. Give a product a share instead.
        </Callout>
      )}
      <div className="grid items-start gap-4 @4xl/main:grid-cols-12">
        <SectionCard className="min-w-0 @4xl/main:col-span-8" title="What the plan asks for" subtitle={perLabel} contentClassName="space-y-4">
          <PlanSetup plan={plan} result={result} onChange={setPlan} readOnly={!access.edit} />
          {/* The two targets lead, the six numbers behind them under. */}
          <div className="grid grid-cols-1 gap-3 @2xl/main:grid-cols-2">
            <LeadFigure>
              <MetricCard
                variant="quiet"
                label="Revenue target"
                value={`${money0(b.gross * mult)} SAR`}
                icon={Banknote}
                hideBreakdown
                caption="incl. VAT"
                explain={{ k: "pricing.revenueTarget" }}
                footer={<span className="tabular-nums">Net revenue {money0(b.netRevenue * mult)}{sells && ` · COGS ${pct1(b.cogsPct)}`}</span>}
              />
            </LeadFigure>
            <LeadFigure>
              <MetricCard
                variant="quiet"
                label="Spend target"
                value={usd0((b.adSpend / s.usdToSar) * mult)}
                icon={Megaphone}
                hideBreakdown
                explain={{ k: "pricing.spendTarget" }}
                aside={
                  <Chip tone={sells && b.margin < 0 ? "neg" : "brand"} className="tabular-nums" title="CML ÷ net revenue">
                    CML {sells ? `${pct1(b.margin)} of net` : "—"}
                  </Chip>
                }
                caption={<span className="tabular-nums">{money0(b.adSpend * mult)} SAR</span>}
                footer={<span className="tabular-nums">{sells ? `${usd2(b.cpaUsd)} per order · ${pct1(b.marketingPct)} of net revenue` : "—"}</span>}
              />
            </LeadFigure>
          </div>
          <div className="grid grid-cols-2 gap-3 @2xl/main:grid-cols-3 @min-[130rem]/main:grid-cols-6">
            <MetricCard size="sm" variant="quiet" label="Orders" value={num2(Math.round(b.orders * mult * 10) / 10)} icon={Package} hideBreakdown explain={{ k: "pricing.planOrders" }} />
            <MetricCard size="sm" variant="quiet" label="Delivered" value={money0(b.delivered * mult)} icon={PackageCheck} hideBreakdown explain={{ k: "pricing.planOrders" }} />
            <MetricCard size="sm" variant="quiet" label="Units" value={money0(b.units * mult)} icon={Boxes} hideBreakdown />
            <MetricCard
              size="sm"
              variant="quiet"
              label="CML"
              value={`${money0(b.profit * mult)} SAR`}
              icon={Coins}
              hideBreakdown
              explain={{ k: "pricing.planCml", steps: sells ? cmlSteps : undefined }}
              footer={
                result.extra > 0 ? (
                  <Link href="/budget/costs" className="tabular-nums hover:text-ink hover:underline">
                    after {money0(result.extra * mult)} extra costs{sells && ` (${pct1(result.extraPct)})`}
                  </Link>
                ) : undefined
              }
            />
            <MetricCard
              size="sm"
              variant="quiet"
              label="Blended ROAS"
              value={sells ? roas2(b.platformRoas) : "—"}
              icon={Gauge}
              hideBreakdown
              explain={{ k: "pricing.blendedRoas", steps: sells ? roasSteps : undefined }}
              footer={
                sells ? (
                  <span className="tabular-nums">
                    <Explain k="pricing.blendedRoas" value={roas2(b.accountantRoas)} steps={roasSteps}>
                      Accountant {roas2(b.accountantRoas)}
                    </Explain>
                  </span>
                ) : undefined
              }
            />
            <MetricCard
              size="sm"
              variant="quiet"
              label="ROAS needed, A / B"
              value={target && sells ? `${roas2(roasA)} / ${roas2(roasB)}` : "—"}
              icon={TargetIcon}
              hideBreakdown
              explain={{ k: "pricing.planRoasNeeded" }}
              footer={
                target ? (
                  `${short} ${formatMetric(target.metric, target.a)} / ${formatMetric(target.metric, target.b)}`
                ) : (
                  <Link href={labHref} className="text-module-ink hover:underline">
                    Set a CML target
                  </Link>
                )
              }
            />
          </div>
        </SectionCard>
        {sells && (
          <div className="min-w-0 space-y-4 @4xl/main:col-span-4">
            <RiyalCard rows={riyalRows} />
            <RoasLadder
              title="ROAS ladder"
              info="The ROAS the ad platforms report for the whole account. Below target A the plan misses it."
              actions={<RoasTargetPicker />}
              marks={marks}
              targetA={target ? roasA : null}
            />
          </div>
        )}
      </div>
      <div className="grid items-start gap-4 @4xl/main:grid-cols-12">
        <div className={cn("min-w-0", sells ? "@4xl/main:col-span-6" : "@4xl/main:col-span-12")}>
          <SalesMix plan={plan} products={data.products} settings={s} result={result} mult={mult} perLabel={perLabel} onChange={setPlan} readOnly={!access.edit} />
        </div>
        {sells && (
          <div className="min-w-0 @4xl/main:col-span-6">
            <PlanBreakdown result={result} products={data.products} settings={s} mult={mult} perLabel={perLabel} />
          </div>
        )}
      </div>
    </>
  );
}

/** A setup holds one plan since 2026-12-25; one that still carries others offers each of them a home. */
function OtherPlans({ data, current, setupName }: { data: VersionData; current: Plan; setupName: string }) {
  const { access, updateData, create } = useVersion();
  const [busy, setBusy] = useState(false);
  const others = data.plans.filter((p) => p.id !== current.id);
  if (others.length === 0 || !access.edit) return null;
  const drop = (id: string) => updateData(`data.plans.${id}`, (d) => ({ ...d, plans: d.plans.filter((p) => p.id !== id) }));
  const save = async (p: Plan) => {
    setBusy(true);
    const name = `${setupName} · ${p.name}`.slice(0, 120);
    const res = await create({ name, notes: "", from: { kind: "document", data: { ...data, plans: [p], activePlanId: p.id } } });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    drop(p.id);
    toast.success(`Saved as the scenario “${res.version.name}”`);
  };
  return (
    <>
      {others.map((p) => (
        <Callout key={p.id} tone="info" size="md" className="flex flex-wrap items-center justify-between gap-2">
          <span>
            This setup also holds the plan &ldquo;<bdi>{p.name}</bdi>&rdquo;. A setup has one plan now.
          </span>
          <span className="flex gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void save(p)}>
              Save as scenario
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => drop(p.id)}>
              Remove
            </Button>
          </span>
        </Callout>
      ))}
    </>
  );
}

function RiyalCard({ rows }: { rows: RiyalRow[] }) {
  const [mode, setMode] = useViewPref<"pct" | "sar">("plan.riyalMode", "pct", ["pct", "sar"]);
  return (
    <SectionCard
      title="Where each riyal goes"
      actions={
        <SegmentedControl<"pct" | "sar">
          ariaLabel="Riyal bars unit"
          value={mode}
          onChange={setMode}
          options={[
            { value: "pct", label: "%" },
            { value: "sar", label: "SAR" },
          ]}
        />
      }
    >
      <RiyalBars rows={rows} mode={mode} />
    </SectionCard>
  );
}
