"use client";

import { useState, useTransition } from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { ToneDialogTitle } from "@/components/ui/dialog-tone";
import { rollbackBatch } from "@/app/actions/rollback";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { plural } from "@/lib/format";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { batchStatusLabel } from "@/lib/upload-batches";
import { Callout } from "@/components/ui/callout";

interface Props {
  batchId: string;
  fileName: string;
  rowCount: number;
  /** Rows a LATER upsert has revised since this batch landed (0 = none). */
  updatedSince?: number;
}

export function RollbackButton({
  batchId,
  fileName,
  rowCount,
  updatedSince = 0,
}: Props) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  const run = () => {
    if (!acknowledged) return;
    setError(null);
    startTransition(async () => {
      const res = await safeAction(() => rollbackBatch(batchId));
      if (!res.ok) {
        setError(res.error ?? "Couldn't roll back the batch");
        toastActionFailure(res, "Couldn't roll back the batch");
        return;
      }
      setOpen(false);
      // Same words as the Store's (D30); the count is what was REMOVED.
      toast.success(`Batch rolled back · ${plural(res.removed ?? rowCount, "row")} removed`);
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (isPending) return; // don't allow closing mid-rollback
        setOpen(o);
        if (!o) {
          setError(null);
          setAcknowledged(false);
        }
      }}
    >
      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={() => setOpen(true)}
        className="text-ink-3 hover:text-warn"
        title="Roll back this batch"
      >
        <RotateCcw className="w-3 h-3" />
        Roll back
      </Button>
      <DialogContent>
        <DialogHeader>
          <ToneDialogTitle tone="destructive">Roll back this upload?</ToneDialogTitle>
          <DialogDescription>
            This deletes the {plural(rowCount, "performance record")} imported from{" "}
            <code className="font-mono text-ink-2">{fileName}</code>. Blended
            metrics across the dashboard will update immediately. The batch
            row stays for audit; its status flips to <em>{batchStatusLabel("rolled_back")}</em>.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <div className="rounded-md border border-neg/30 bg-neg/5 px-3 py-2 text-xs text-ink">
            {error}
          </div>
        )}
        {/* A LATER upload has revised some of these rows. Rolling back deletes
            them outright, so those newer values go too — warn, don't block. */}
        {updatedSince > 0 && (
          <Callout tone="warn">
            <span className="font-medium">
              {updatedSince} of these rows were updated by a later upload
            </span>{" "}
            — rolling back deletes the newer values too.
          </Callout>
        )}

        {/* Acknowledgement guard — same strength as the delete dialogs. */}
        <label className="flex items-start gap-2 cursor-pointer select-none rounded-md border border-line bg-surface px-3 py-2.5">
          <Checkbox
            checked={acknowledged}
            onCheckedChange={(v) => setAcknowledged(v === true)}
            disabled={isPending}
            className="mt-0.5"
          />
          <span className="text-xs text-ink-2">
            I understand this permanently removes {rowCount} performance record
            {rowCount === 1 ? "" : "s"}.
          </span>
        </label>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={run}
            disabled={!acknowledged || isPending}
          >
            {isPending ? "Rolling back…" : "Roll back"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * An update-only upload's place for Roll back (Ads list 15.20): it has no
 * rows of its own to remove — updated rows keep their new numbers (15.22) —
 * so the control is off and says why, instead of being missing without a word.
 */
export function RollbackRefused() {
  return (
    <DisabledReason
      disabled
      reason="Nothing to roll back: this file only updated rows already here, and updated rows keep their new numbers."
    >
      <Button type="button" variant="ghost" size="xs" disabled className="text-ink-3">
        <RotateCcw className="w-3 h-3" />
        Roll back
      </Button>
    </DisabledReason>
  );
}
