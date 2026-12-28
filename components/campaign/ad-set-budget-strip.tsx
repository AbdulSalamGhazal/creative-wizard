import { ArrowUpRight } from "lucide-react";
import Link from "@/components/nav/link";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Panel } from "@/components/ui/panel";
import { Explain } from "@/components/explain/explain";
import { Utilization } from "@/components/campaign/campaign-budget-section";
import { isoDate, usd } from "@/lib/format";
import { BUDGET_TYPE_LABEL, isBudgetSetUp, wholePct } from "@/lib/campaign-budget";
import type { CampaignBudgetView } from "@/db/queries/campaign-budget";

/**
 * An AD SET's budget, in one line (2026-12). Under ad-set budgets it is its
 * own (IG and FB rows of the same ad set share it); under a campaign budget
 * (CBO) it is the campaign's, shared with its sibling ad sets — said so, with
 * the way up. The history lives on the campaign's page.
 */
export function AdSetBudgetStrip({
  view,
  adsetName,
  campaignHref,
}: {
  view: CampaignBudgetView;
  adsetName: string;
  campaignHref: string;
}) {
  const { setup } = view;
  if (!isBudgetSetUp(setup)) {
    return (
      <Callout tone="warn" className="flex flex-wrap items-center justify-between gap-2">
        <span>Its campaign has no budget setup — uploads refuse it.</span>
        <Button asChild size="sm" variant="outline">
          <Link href={`${campaignHref}?budget=setup`}>Set the budget</Link>
        </Button>
      </Callout>
    );
  }

  const shared = setup.level === "campaign";
  const fig = shared ? { ...view.total } : view.owners.find((o) => o.ownerName === adsetName);
  const type = BUDGET_TYPE_LABEL[setup.type!].toLowerCase();

  return (
    <Panel padding="sm" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="text-ink-2">{shared ? `Campaign ${type} budget` : `${BUDGET_TYPE_LABEL[setup.type!]} budget`}</span>
        {fig && fig.current !== null ? (
          <>
            <span className="tabular-nums text-sm text-ink">{usd(fig.current)}</span>
            <span className="text-ink-2">
              Used{" "}
              <Explain
                k="ads.budgetUsed"
                value={wholePct(fig.utilization)}
                steps={[
                  { label: "Spend on the days counted", value: usd(fig.spend) },
                  { label: "Budget on those days", value: usd(fig.budget) },
                ]}
              >
                <Utilization value={fig.utilization} band={fig.band} />
              </Explain>
            </span>
            {view.lastRecorded && (
              <span className="tabular-nums text-ink-2">as of {isoDate(view.lastRecorded)}</span>
            )}
          </>
        ) : (
          <span className="text-ink-2">Not recorded yet</span>
        )}
      </div>
      <Link
        href={campaignHref}
        className="inline-flex items-center gap-1 text-ink-2 hover:text-ink"
      >
        {shared ? "Shared with the campaign" : "History"}
        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden />
      </Link>
    </Panel>
  );
}
