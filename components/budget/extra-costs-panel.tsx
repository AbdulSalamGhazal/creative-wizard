"use client";

import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { panelClass } from "@/components/ui/panel";
import Link from "@/components/nav/link";
import { round2 } from "@/lib/budget";
import { costPaid, costTotal, costUsd, type ExtraCost } from "@/lib/budget-costs";
import { cn } from "@/lib/utils";
import type { CostWindow } from "@/db/queries/budget-costs";
import {
  CostPlatforms,
  CostStatusChip,
  paidFromText,
  spanText,
} from "@/components/budget/extra-cost-words";
import { useExtraCosts } from "@/components/budget/use-extra-costs";

/**
 * One month's extra costs beside its plan: what each is, when, where, what
 * pays for it, and — for whoever manages the budget — everything that can be
 * done to it. The amount is what falls in THIS month.
 */
export function ExtraCostsPanel({
  month,
  today,
  rate,
  costs,
  window,
  brand,
  canManage,
  fmtSpend,
}: {
  month: string;
  today: string;
  rate: number;
  costs: readonly ExtraCost[];
  window: CostWindow;
  brand: string;
  canManage: boolean;
  fmtSpend: (usd: number) => string;
}) {
  const actions = useExtraCosts({ month, today, rate, window, brand });
  if (costs.length === 0 && !canManage) return null;
  return (
    <section className={cn(panelClass(), "space-y-3")} aria-label="Extra costs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-ink">Extra costs</h3>
        <span className="inline-flex items-center gap-2">
          <Link href="/budget/costs" className="text-xs text-ink-2 hover:text-brand hover:underline">
            All months
          </Link>
          {canManage && (
            <Button type="button" variant="outline" size="xs" onClick={actions.add}>
              <Plus className="h-3 w-3" />
              Add cost
            </Button>
          )}
        </span>
      </div>
      {costs.length === 0 ? (
        <p className="text-xs text-ink-3">
          Influencer deals, partnership ads: anything no ad platform reports.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {costs.map((cost) => {
            const inMonth = round2(
              cost.days.filter((d) => d.date.slice(0, 7) === month).reduce((s, d) => s + d.amount, 0),
            );
            const total = costTotal(cost);
            const cancelled = cost.cancelledAt !== null;
            return (
              <li key={cost.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={cn("text-sm text-ink", cancelled && "line-through")} dir="auto">
                      {cost.name}
                    </span>
                    <CostStatusChip cost={cost} today={today} />
                  </p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
                    <span className="tabular-nums">{spanText(cost)}</span>
                    <CostPlatforms cost={cost} />
                    <span>{cost.funding === "on_top" ? "On top of the plan" : `From ${paidFromText(cost)}`}</span>
                  </p>
                  {cost.note && (
                    <p className="text-xs text-ink-3" dir="auto">
                      {cost.note}
                    </p>
                  )}
                </div>
                <div className="shrink-0 text-right text-sm tabular-nums">
                  <p className={cn("text-ink", cancelled && "text-ink-3 line-through")}>
                    {fmtSpend(costUsd(cost, inMonth, rate))}
                  </p>
                  {inMonth !== total && (
                    <p className="text-[11px] text-ink-3">of {fmtSpend(costUsd(cost, total, rate))}</p>
                  )}
                  {!cancelled && cost.paid !== null && cost.paid !== total && (
                    <p className="text-[11px] text-ink-2">{fmtSpend(costUsd(cost, costPaid(cost), rate))} paid</p>
                  )}
                </div>
                {canManage && actions.menu(cost)}
              </li>
            );
          })}
        </ul>
      )}
      {canManage && actions.dialogs}
    </section>
  );
}
