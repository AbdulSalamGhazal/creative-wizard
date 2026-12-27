"use client";

import type { PlanConflict } from "@/app/actions/budget";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  PlanDiffList,
  diffPlans,
  type CurrentPlan,
} from "@/components/budget/budget-plan-revisions";
import { monthLabel } from "@/lib/budget";
import { useRouter } from "@/lib/brand-nav";
import { dateTimeLabel } from "@/lib/format";

const CHANGE_WORDS = { added: "removed", removed: "added", changed: "" } as const;

/**
 * Someone else saved the month while this page had it open: who, when, what
 * they changed, and the three ways out. Nothing has been written yet.
 */
export function PlanConflictDialog({
  month,
  conflict,
  loaded,
  pending,
  onKeepEditing,
  onTakeTheirs,
  onSaveMine,
}: {
  month: string;
  /** Null = closed. */
  conflict: PlanConflict | null;
  /** The plan as this page loaded it. */
  loaded: CurrentPlan;
  pending: boolean;
  onKeepEditing: () => void;
  onTakeTheirs: () => void;
  onSaveMine: () => void;
}) {
  const router = useRouter();
  const theirs = conflict?.snapshot ?? null;
  const diff = theirs ? diffPlans(theirs, loaded) : null;
  return (
    <Dialog open={conflict !== null} onOpenChange={(o) => !o && !pending && onKeepEditing()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{conflict?.savedBy} saved this month too</DialogTitle>
          <DialogDescription>
            {conflict && `${monthLabel(month)} was saved ${dateTimeLabel(conflict.savedAt)}, after you opened it.`}
          </DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-2">
          {conflict?.note && (
            <p className="text-sm text-ink" dir="auto">
              {conflict.note}
            </p>
          )}
          {diff && theirs && (
            <section aria-label="What they changed" className="max-h-64 overflow-y-auto rounded-md border border-line p-3">
              <PlanDiffList diff={diff} before={loaded} after={theirs} words={CHANGE_WORDS} />
            </section>
          )}
          <p className="text-xs text-ink-2">
            Saving yours replaces theirs. Both stay in the history of plan changes.
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onKeepEditing} disabled={pending}>
            Keep editing
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onTakeTheirs();
              // The save was refused, so nothing re-rendered: fetch theirs.
              router.refresh();
            }}
            disabled={pending}
          >
            Use theirs
          </Button>
          <Button type="button" onClick={onSaveMine} disabled={pending}>
            Save mine
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
