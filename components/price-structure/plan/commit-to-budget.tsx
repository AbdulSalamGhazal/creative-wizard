"use client";

import { useState } from "react";
import { ArrowRight, Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import Link from "@/components/nav/link";
import { commitPlanToBudget, previewBudgetCommit, type CommitMonthPreview, type CommitPreview } from "@/app/actions/budget";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Chip } from "@/components/ui/chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { FormError } from "@/components/ui/form-error";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { safeAction, UNKNOWN_FAILURE_MESSAGE } from "@/lib/action-failure";
import { monthLabel } from "@/lib/budget";
import { planTotals, sameTotals, totalsOver, type BudgetDay, type BudgetTotals, type RestChoice } from "@/lib/budget-commit";
import { monthDay, plural } from "@/lib/format";
import { planDates, planSells, type PlanResult } from "@/price-structure/engine/plan";
import type { Plan } from "@/price-structure/engine/types";
import { money0, usd0 } from "@/price-structure/format";
import { useVersion } from "../version-provider";

/** What the page knows about Budget: its targets per day, and which setups were ever committed to it. */
export interface BudgetSide {
  brand: string;
  committed: readonly string[];
  days: readonly BudgetDay[];
  /** May change Budget's plan. */
  canCommit: boolean;
}

interface Props {
  budget: BudgetSide;
  plan: Plan;
  result: PlanResult;
  usdToSar: number;
}

/** The plan against Budget over its dates; null for a setup never committed. */
function useBudgetMatch({ budget, plan, result, usdToSar }: Props) {
  const { open } = useVersion();
  const dates = planDates(plan);
  if (!open || !dates || !budget.committed.includes(open.id)) return null;
  const mine = planTotals(result, usdToSar);
  const theirs = totalsOver(budget.days, dates.from, dates.to);
  return { mine, theirs, same: sameTotals(mine, theirs), month: dates.from.slice(0, 7) };
}

/** "Commit to Budget": opens the window that shows every month before anything is written. */
export function CommitToBudget(props: Props) {
  const { budget, plan, result } = props;
  const { open: setup, isTrial, flush } = useVersion();
  const match = useBudgetMatch(props);
  const [shown, setShown] = useState(false);
  if (!setup) return null;
  if (match?.same) {
    return (
      <Link href={`/budget/plan?month=${match.month}`} title="Budget holds this plan's revenue and ad spend" className="rounded-full">
        <Chip tone="pos" size="md">In Budget</Chip>
      </Link>
    );
  }
  const reason = !budget.canCommit
    ? "This needs the Manage budget plans permission."
    : !planDates(plan)
      ? "Choose the plan's dates first."
      : !planSells(result)
        ? "This plan sells nothing yet."
        : result.outOfReach
          ? "The CML target is out of reach."
          : isTrial
            ? "Apply your changes, or save them as a scenario, first."
            : null;
  return (
    <>
      <DisabledReason disabled={reason !== null} reason={reason ?? ""}>
        <Button type="button" disabled={reason !== null} onClick={() => setShown(true)}>
          <Wallet aria-hidden />
          Commit to Budget
        </Button>
      </DisabledReason>
      {shown && <CommitDialog versionId={setup.id} name={setup.name} brand={budget.brand} flush={flush} onClose={() => setShown(false)} />}
    </>
  );
}

/** After a commit Budget wins: when the two part, both numbers are shown and nothing changes by itself. */
export function BudgetDrift(props: Props) {
  const match = useBudgetMatch(props);
  if (!match || match.same) return null;
  const { mine, theirs } = match;
  return (
    <Callout tone="warn" size="md" className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <span className="font-medium">Budget no longer matches</span>
      <Pair label="Revenue" plan={`${money0(mine.revenueSar)} SAR`} budget={`${money0(theirs.revenueSar)} SAR`} />
      <Pair label="Ad spend" plan={usd0(mine.spendUsd)} budget={usd0(theirs.spendUsd)} />
      <Link href={`/budget/plan?month=${match.month}`} className="ml-auto text-brand hover:underline">
        Open Budget
      </Link>
    </Callout>
  );
}

function Pair({ label, plan, budget }: { label: string; plan: string; budget: string }) {
  return (
    <span className="tabular-nums">
      <span className="text-ink-2">{label}: plan </span>
      {plan}
      <span className="text-ink-2"> · Budget </span>
      {budget}
    </span>
  );
}

function CommitDialog({
  versionId,
  name,
  brand,
  flush,
  onClose,
}: {
  versionId: string;
  name: string;
  brand: string;
  flush: () => Promise<void>;
  onClose: () => void;
}) {
  const [preview, setPreview] = useState<CommitPreview | null>(null);
  const [rest, setRest] = useState<Record<string, RestChoice>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [started, setStarted] = useState(false);

  /** The server reads what is saved, so the last keystroke goes first. */
  const load = async () => {
    await flush();
    const res = await safeAction(() => previewBudgetCommit({ versionId, brand }));
    if (res.ok) setPreview(res.preview);
    else setError(res.error ?? UNKNOWN_FAILURE_MESSAGE);
  };
  if (!started) {
    setStarted(true);
    void load();
  }

  const confirm = async () => {
    if (!preview) return;
    setSaving(true);
    setError(null);
    const res = await safeAction(() =>
      commitPlanToBudget({
        versionId,
        brand,
        total: preview.total,
        months: preview.months.map((m) => ({ month: m.month, rest: rest[m.month] ?? "keep", baseRevisionId: m.baseRevisionId })),
      }),
    );
    if (!res.ok) {
      setError(res.error ?? UNKNOWN_FAILURE_MESSAGE);
      await load();
      setSaving(false);
      return;
    }
    toast.success(`Budget now follows “${name}”`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-md bg-module-soft-2 text-module-ink">
              <Wallet className="size-4.5" />
            </span>
            Commit to Budget
          </DialogTitle>
          <DialogDescription>
            {preview
              ? `${monthDay(preview.from)} – ${monthDay(preview.to)}: ${money0(preview.total.revenueSar)} SAR revenue, ${usd0(preview.total.spendUsd)} ad spend.`
              : "Reading what Budget holds now."}
          </DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-3">
          {preview
            ? preview.months.map((m) => (
                <MonthRow key={m.month} month={m} rest={rest[m.month] ?? "keep"} onRest={(r) => setRest((all) => ({ ...all, [m.month]: r }))} disabled={saving} />
              ))
            : !error && <Skeleton className="h-28 w-full" />}
        </div>
        <FormError>{error}</FormError>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void confirm()} disabled={saving || !preview}>
            {saving && <Loader2 className="animate-spin" aria-hidden />}
            Commit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MonthRow({
  month: m,
  rest,
  onRest,
  disabled,
}: {
  month: CommitMonthPreview;
  rest: RestChoice;
  onRest: (r: RestChoice) => void;
  disabled: boolean;
}) {
  const after = rest === "keep" ? m.keep : m.empty;
  const others = m.totalDays - (m.toDay - m.fromDay + 1);
  return (
    <section aria-label={monthLabel(m.month)} className="space-y-3 rounded-md bg-surface-2 p-4">
      <h3 className="text-sm font-bold text-ink">
        {monthLabel(m.month)}
        {others > 0 && (
          <span className="font-normal tabular-nums text-ink-2">
            {" "}
            · days {m.fromDay}–{m.toDay}
          </span>
        )}
      </h3>
      <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <Change label="Revenue" now={m.now} after={after} pick={(t) => `${money0(t.revenueSar)} SAR`} />
        <Change label="Ad spend" now={m.now} after={after} pick={(t) => usd0(t.spendUsd)} />
      </div>
      {m.hasRest ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
          <span>The other {plural(others, "day")}</span>
          <SegmentedControl<RestChoice>
            ariaLabel={`The other days of ${monthLabel(m.month)}`}
            value={rest}
            onChange={onRest}
            options={[
              { value: "keep", label: "Keep as now", disabled },
              { value: "empty", label: "Not planned", disabled },
            ]}
          />
        </div>
      ) : (
        others > 0 && <p className="text-xs text-ink-2">The other {plural(others, "day")}: not planned yet</p>
      )}
      {m.splitFrom && <p className="text-xs text-ink-2">Split between platforms like {monthLabel(m.splitFrom)}</p>}
      {m.toReserve && <p className="text-xs text-ink-2">No month has a platform split yet, so the ad spend waits in the reserve.</p>}
    </section>
  );
}

function Change({ label, now, after, pick }: { label: string; now: BudgetTotals | null; after: BudgetTotals; pick: (t: BudgetTotals) => string }) {
  return (
    <p className="flex items-baseline justify-between gap-2 tabular-nums sm:block">
      <span className="text-xs text-ink-2 sm:block">{label}</span>
      <span className="whitespace-nowrap">
        <span className="text-ink-2">{now ? pick(now) : "No plan"}</span>
        <ArrowRight aria-label="becomes" className="mx-1 inline h-3 w-3 text-ink-3" />
        <span className="font-medium text-ink">{pick(after)}</span>
      </span>
    </p>
  );
}
