"use client";

import { PlatformLogo } from "@/components/platform/platform-logo";
import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { MetricCard } from "@/components/overview/metric-card";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/info-tip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { FilterShell } from "@/components/filters/filter-shell";
import { useFilterParams } from "@/components/filters/use-filter-params";
import type { FilterDef } from "@/components/filters/filter-model";
import { ALL_PLATFORMS } from "@/lib/palette";
import { monthLabel, round2, spendInDisplayCurrency } from "@/lib/budget";
import {
  COST_NO_PLATFORM,
  COST_STATUSES,
  costStatus,
  costTotals,
  costsByMonth,
} from "@/lib/budget-costs";
import type { ExtraCostFilters } from "@/validators/budget-costs";
import type { CostWindow, ExtraCostRow } from "@/db/queries/budget-costs";
import {
  CurrencyToggle,
  formatSpend,
  platformLabel,
  useBudgetCurrency,
} from "@/components/budget/budget-shared";
import { keepSwitchFocus } from "@/lib/switch-focus";
import { STATUS_LABEL } from "@/components/budget/extra-cost-words";
import { useExtraCosts } from "@/components/budget/use-extra-costs";
import { CostsTable, MonthsTable } from "@/components/budget/budget-cost-tables";

type View = "costs" | "months";
const FUNDING_LABEL = { on_top: "On top of the plan", from_plan: "Taken from the plan" } as const;

/**
 * Budget → Extra costs (2026-12-24): every deal the brand has made outside the
 * ad platforms, across months, planned against what was really paid. Costs are
 * added here or on the Plan page — the same form, the same rows.
 */
export function BudgetCosts({
  costs,
  filters,
  today,
  rate,
  window,
  canManage,
  brand,
}: {
  costs: ExtraCostRow[];
  filters: ExtraCostFilters;
  today: string;
  rate: number;
  window: CostWindow;
  canManage: boolean;
  brand: string;
}) {
  const [currency, pickCurrency] = useBudgetCurrency();
  const [view, setView] = useState<View>("costs");
  const fmt = (usd: number) => formatSpend(usd, currency, rate);
  const money = (usd: number) => round2(spendInDisplayCurrency(usd, currency, rate));
  const { update } = useFilterParams();
  const actions = useExtraCosts({ month: today.slice(0, 7), today, rate, window, brand });

  const set = (key: keyof ExtraCostFilters, value: string | null) =>
    update((params) => {
      if (value) params.set(key, value);
      else params.delete(key);
    });
  const months = useMemo(
    () => [...new Set(costs.flatMap((c) => c.days.map((d) => d.date.slice(0, 7))))].sort().reverse(),
    [costs],
  );
  const defs: FilterDef[] = [
    {
      key: "coststatus",
      label: "Status",
      type: "multi",
      persist: false,
      options: COST_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })),
      values: filters.coststatus,
      onChange: (next) => set("coststatus", next.join(",")),
    },
    {
      key: "costplatforms",
      label: "Platform",
      type: "multi",
      persist: false,
      options: [
        ...ALL_PLATFORMS.map((p) => ({
          value: p as string,
          label: platformLabel(p),
          icon: <PlatformLogo platform={p} />,
        })),
        { value: COST_NO_PLATFORM, label: "No platform" },
      ],
      values: filters.costplatforms,
      onChange: (next) => set("costplatforms", next.join(",")),
    },
    {
      key: "costfunding",
      label: "Paid from",
      type: "single",
      persist: false,
      options: Object.entries(FUNDING_LABEL).map(([value, label]) => ({ value, label })),
      value: filters.costfunding ?? null,
      onChange: (next) => set("costfunding", next),
    },
    {
      key: "costmonth",
      label: "Month",
      type: "single",
      persist: false,
      options: months.map((m) => ({ value: m, label: monthLabel(m) })),
      value: filters.costmonth ?? null,
      onChange: (next) => set("costmonth", next),
    },
  ];

  const shown = useMemo(
    () =>
      costs.filter(
        (c) =>
          (filters.coststatus.length === 0 || filters.coststatus.includes(costStatus(c, today))) &&
          (filters.costplatforms.length === 0 ||
            (c.platforms.length === 0
              ? filters.costplatforms.includes(COST_NO_PLATFORM)
              : c.platforms.some((p) => (filters.costplatforms as readonly string[]).includes(p.key)))) &&
          (!filters.costfunding || c.funding === filters.costfunding) &&
          (!filters.costmonth || c.days.some((d) => d.date.slice(0, 7) === filters.costmonth)),
      ),
    [costs, filters, today],
  );
  const totals = useMemo(() => costTotals(shown, today, rate), [shown, today, rate]);

  const addButton = canManage && (
    <Button type="button" onClick={actions.add}>
      <Plus className="h-4 w-4" />
      Add cost
    </Button>
  );

  const viewSwitch = (
    <SegmentedControl<View>
      ariaLabel="Costs view"
      value={view}
      onChange={(v) => {
        keepSwitchFocus("Costs view");
        setView(v);
      }}
      options={[
        { value: "costs", label: "Costs" },
        { value: "months", label: "By month" },
      ]}
    />
  );

  if (costs.length === 0) {
    return (
      <>
        <PageHeader eyebrow="Budget" title="Extra costs" />
        <EmptyState
          title="No extra costs yet."
          hint="Influencer deals, partnership ads: anything no ad platform reports."
          action={addButton || undefined}
        />
        {canManage && actions.dialogs}
      </>
    );
  }

  return (
    <>
      <PageHeader eyebrow="Budget" title="Extra costs" rightSlot={addButton || undefined} />
      <div className="space-y-4">
        <FilterShell
          filters={defs}
          toolbar={() => <CurrencyToggle currency={currency} onChange={pickCurrency} />}
        />

        <div className="grid grid-cols-2 gap-4 @2xl/main:grid-cols-4">
          <MetricCard label="Planned" value={fmt(totals.planned)} hideBreakdown explain={{ k: "budget.costsPlanned" }} />
          <MetricCard label="Spent so far" value={fmt(totals.spent)} hideBreakdown explain={{ k: "budget.costsSpent" }} />
          <MetricCard label="Still to come" value={fmt(totals.toCome)} hideBreakdown explain={{ k: "budget.costsToCome" }} />
          <MetricCard
            label="Paid vs planned"
            value={
              totals.difference === 0
                ? "—"
                : `${totals.difference > 0 ? "+" : "−"}${fmt(Math.abs(totals.difference))}`
            }
            aside={
              <InfoTip label="About these figures">
                A cost counts as spent on its days. Until you enter what was really paid, it counts as
                planned. Cancelled costs count for nothing.
              </InfoTip>
            }
            hideBreakdown
            explain={{ k: "budget.costsPaidVsPlanned" }}
          />
        </div>

        {view === "costs" ? (
          <CostsTable
            viewSwitch={viewSwitch}
            rows={shown}
            today={today}
            rate={rate}
            fmt={fmt}
            money={money}
            onEdit={canManage ? actions.edit : undefined}
            menu={canManage ? actions.menu : undefined}
          />
        ) : (
          <MonthsTable
            viewSwitch={viewSwitch}
            rows={costsByMonth(shown, today, rate).filter(
              (r) => !filters.costmonth || r.month === filters.costmonth,
            )}
            fmt={fmt}
            money={money}
          />
        )}
        {canManage && actions.dialogs}
      </div>
    </>
  );
}
