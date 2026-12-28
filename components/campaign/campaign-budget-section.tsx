import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { MetricCard } from "@/components/overview/metric-card";
import { Explain } from "@/components/explain/explain";
import { BudgetSetupDialog } from "@/components/campaign/budget-setup-dialog";
import { BudgetChart } from "@/components/campaign/budget-chart";
import { int, isoDate, usd } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  BUDGET_LEVEL_LABEL,
  BUDGET_TYPE_LABEL,
  UTILIZATION_BAND_LABEL,
  bandClass,
  isBudgetSetUp,
  wholePct,
  type UtilizationBand,
} from "@/lib/campaign-budget";
import type { CampaignBudgetView } from "@/db/queries/campaign-budget";

/** The figure, coloured by its band, its band in words for a screen reader. */
export function Utilization({ value, band }: { value: number | null; band: UtilizationBand | null }) {
  return (
    <span className={cn("tabular-nums", bandClass(band))}>
      {wholePct(value)}
      {band && <span className="sr-only"> — {UTILIZATION_BAND_LABEL[band]}</span>}
    </span>
  );
}

/**
 * A CAMPAIGN's budget (2026-12) — right under its KPI tiles: where the budget
 * lives and its kind, the budget now, how much of it the campaign used, the
 * daily budget against the spend, each ad set's own budget (ad-set level), and
 * every change an upload recorded. Spend is RAW (no exclusions): it is the
 * platform's budget, measured against what the platform spent.
 */
export function CampaignBudgetSection({
  parentId,
  view,
  autoOpenSetup,
}: {
  parentId: string;
  view: CampaignBudgetView;
  autoOpenSetup: boolean;
}) {
  const { setup } = view;
  const setUp = isBudgetSetUp(setup);
  const lifetime = setup.type === "lifetime";
  const adSetLevel = setup.level === "adset";
  const hasBudget = view.total.current !== null;

  const dialog = (trigger?: React.ReactNode) => (
    <BudgetSetupDialog
      ids={[parentId]}
      networks={[view.network]}
      initial={setup}
      autoOpen={autoOpenSetup}
      trigger={trigger}
    />
  );

  return (
    <section className="space-y-3" aria-labelledby="campaign-budget-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="campaign-budget-title" className="text-base font-bold tracking-tight text-ink">
          Budget
        </h2>
        {setUp && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip>
              {BUDGET_LEVEL_LABEL[setup.level!]} · {BUDGET_TYPE_LABEL[setup.type!]}
              {lifetime && setup.endDate && (
                <span className="tabular-nums"> · ends {isoDate(setup.endDate)}</span>
              )}
            </Chip>
            {dialog(
              <Button variant="ghost" size="sm" aria-label="Edit the budget setup">
                <Pencil className="w-3.5 h-3.5" />
              </Button>,
            )}
          </div>
        )}
      </div>

      {!setUp ? (
        <Callout tone="warn" className="flex flex-wrap items-center justify-between gap-2">
          <span>No budget setup — uploads refuse this campaign.</span>
          {dialog(<Button size="sm">Set the budget</Button>)}
        </Callout>
      ) : !hasBudget ? (
        <EmptyState
          title="No budget recorded yet"
          hint={`The next upload records the ${
            adSetLevel ? "ad set budget" : "campaign budget"
          } its export carries.`}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 @lg/main:grid-cols-3">
            <MetricCard
              label={lifetime ? "Lifetime budget" : adSetLevel ? "Daily budget, all ad sets" : "Daily budget"}
              value={usd(view.total.current)}
              explain={!lifetime && adSetLevel ? { k: "ads.dailyBudgetAll" } : undefined}
              hideBreakdown
              caption={
                view.lastRecorded ? (
                  <span className="tabular-nums">as of {isoDate(view.lastRecorded)}</span>
                ) : undefined
              }
            />
            <MetricCard
              label="Used"
              value={wholePct(view.total.utilization)}
              figure={
                <Explain
                  k="ads.budgetUsed"
                  value={wholePct(view.total.utilization)}
                  steps={[
                    { label: "Spend on the days counted", value: usd(view.total.spend) },
                    { label: "Budget on those days", value: usd(view.total.budget) },
                  ]}
                >
                  <Utilization value={view.total.utilization} band={view.total.band} />
                </Explain>
              }
              hideBreakdown
              empty={view.total.utilization === null}
              caption={
                <span className="tabular-nums">
                  {usd(view.total.spend)} of {usd(view.total.budget)}
                  {lifetime && view.elapsed !== null && (
                    <>
                      {" "}
                      ·{" "}
                      <Explain k="ads.flightShare" value={wholePct(view.elapsed)}>
                        {wholePct(view.elapsed)}
                      </Explain>{" "}
                      of the flight
                    </>
                  )}
                </span>
              }
            >
              {lifetime && view.total.utilization !== null && (
                <FlightBar used={view.total.utilization} elapsed={view.elapsed} />
              )}
            </MetricCard>
            <MetricCard
              label="Changes"
              value={int(view.changes.length)}
              hideBreakdown
              caption={
                view.changes[0] ? (
                  <span className="tabular-nums">last {isoDate(view.changes[0].date)}</span>
                ) : undefined
              }
            />
          </div>

          {!lifetime && view.daily.length > 0 && <BudgetChart days={view.daily} />}

          <div className={cn("grid grid-cols-1 gap-3", adSetLevel && "@3xl/main:grid-cols-2")}>
            {adSetLevel && (
              <Panel padding="none">
                <h3 className="px-4 pt-4 pb-2 text-sm font-semibold text-ink">By ad set</h3>
                <ul className="divide-y divide-line text-xs">
                  {view.owners.map((o) => (
                    <li key={o.ownerName} className="flex items-center justify-between gap-3 px-4 py-2">
                      <span className="min-w-0 truncate text-ink" dir="auto" title={o.ownerName}>
                        {o.ownerName}
                      </span>
                      <span className="flex shrink-0 items-center gap-3 tabular-nums">
                        <span className="text-ink-2">{usd(o.current)}</span>
                        <span className="w-10 text-right">
                          <Utilization value={o.utilization} band={o.band} />
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            <Panel padding="none">
              <h3 className="px-4 pt-4 pb-2 text-sm font-semibold text-ink">Changes</h3>
              <ul className="max-h-72 overflow-y-auto divide-y divide-line text-xs">
                {view.changes.map((c) => (
                  <li
                    key={`${c.date}\u0001${c.ownerName}`}
                    className="flex items-center justify-between gap-3 px-4 py-2"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 tabular-nums text-ink-2">{isoDate(c.date)}</span>
                      {adSetLevel && (
                        <span className="min-w-0 truncate text-ink-2" dir="auto" title={c.ownerName}>
                          {c.ownerName}
                        </span>
                      )}
                    </span>
                    <span
                      className="shrink-0 tabular-nums text-ink"
                      title={c.fileName ? `From ${c.fileName}` : undefined}
                    >
                      {c.from === null ? (
                        <>
                          <span className="sr-only">first recorded: </span>
                          {usd(c.to)}
                        </>
                      ) : (
                        <>
                          {usd(c.from)} → {usd(c.to)}
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * A lifetime budget's use against the flight: the bar is the share spent,
 * the tick the share of the flight gone — spend ahead of the tick is pacing
 * fast, behind it slow.
 */
function FlightBar({ used, elapsed }: { used: number; elapsed: number | null }) {
  return (
    <div className="relative mt-2 h-1.5 rounded-full bg-surface-2" aria-hidden>
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-brand"
        style={{ width: `${Math.min(100, used * 100)}%` }}
      />
      {elapsed !== null && (
        <div
          className="absolute -top-0.5 h-2.5 w-0.5 rounded-full bg-ink-2"
          style={{ left: `calc(${Math.min(100, elapsed * 100)}% - 1px)` }}
        />
      )}
    </div>
  );
}
