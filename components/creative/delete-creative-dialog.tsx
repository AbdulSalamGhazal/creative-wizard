"use client";

import { PlatformName } from "@/components/platform/platform-logo";
import { useState, useTransition } from "react";
import { useRouter } from "@/lib/brand-nav";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ToneDialogTitle } from "@/components/ui/dialog-tone";
import { deleteCreative } from "@/app/actions/creative";
import { safeAction } from "@/lib/action-failure";
import { actionSettled } from "@/lib/router-queue";
import { leaveFreely } from "@/lib/unsaved-guard";
import { toastActionFailure } from "@/lib/action-toast";
import { int } from "@/lib/format";
import { useCan } from "@/components/auth/permissions-context";
import { TypeToConfirm, confirmMatches } from "@/components/ui/type-to-confirm";
import type { CreativeDeletionSummary } from "@/db/queries/creatives";
import { useNavTransition } from "@/lib/nav-progress";

export function DeleteCreativeDialog({
  creativeId,
  creativeName,
  summary,
}: {
  creativeId: string;
  creativeName: string;
  summary: CreativeDeletionSummary;
}) {
  const router = useRouter();
  const canDelete = useCan("creative.delete");
  const [open, setOpen] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  // The last step of an unrecoverable delete: type the name (D23).
  const [typed, setTyped] = useState("");
  const confirmed = acknowledged && confirmMatches(typed, creativeName);
  const [isPending, startTransition] = useTransition();
  // Navigations show the progress bar (W3-6).
  const [, startNav] = useNavTransition();

  const hasRecords = summary.records > 0;

  const onConfirm = () => {
    startTransition(async () => {
      const res = await safeAction(() => deleteCreative(creativeId));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't delete the creative");
        return;
      }
      toast.success(
        res.recordsDeleted && res.recordsDeleted > 0
          ? `Deleted “${creativeName}” and ${int(res.recordsDeleted)} record${
              res.recordsDeleted === 1 ? "" : "s"
            }`
          : `Deleted “${creativeName}”`,
      );
      setOpen(false);
      // ONE render: the action doesn't revalidate (the page it would re-render
      // no longer exists); the navigation renders the Library fresh (W2-1) —
      // once the router is done with the action.
      await actionSettled();
      // The creative is gone: its unsaved edits have nothing to be saved to,
      // so the leave guard is not asked (lib/unsaved-guard.ts).
      leaveFreely(() => startNav(() => router.push("/library")));
    });
  };

  if (!canDelete) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (isPending) return; // don't allow closing mid-delete
        setOpen(next);
        if (!next) {
          setAcknowledged(false);
          setTyped("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-ink-2 hover:text-neg hover:bg-neg/10"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Delete
        </Button>
      </DialogTrigger>

      <DialogContent className="[overflow-wrap:anywhere] sm:max-w-lg">
        <DialogHeader>
          <ToneDialogTitle tone="destructive">Delete this creative?</ToneDialogTitle>
          <DialogDescription>
            Permanently remove{" "}
            <span className="font-medium text-ink">{creativeName}</span> and
            everything attached to it. This cannot be undone.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* What gets deleted */}
          <div className="rounded-lg bg-surface-2 p-3 space-y-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-ink-2">
                Attached performance records
              </span>
              <span className="font-display text-2xl tabular-nums text-ink leading-none">
                {int(summary.records)}
              </span>
            </div>

            {hasRecords && (
              <>
                <div className="h-px bg-line" />
                <div className="space-y-1">
                  {summary.platforms.map((p) => (
                    <div
                      key={p.platform}
                      className="flex items-center justify-between text-[11px]"
                    >
                      <PlatformName platform={p.platform} className="text-ink-3" />
                      <span className="text-ink-2 tabular-nums">{int(p.records)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between text-[11px] text-ink-3 pt-0.5">
                  <span>
                    {int(summary.campaigns)} ad set
                    {summary.campaigns === 1 ? "" : "s"}
                  </span>
                  {summary.firstDate && summary.lastDate && (
                    <span className="tabular-nums">
                      {summary.firstDate} → {summary.lastDate}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>

          {/* The reassurance the user asked for */}
          <p className="text-xs text-ink-2 leading-relaxed">
            {hasRecords ? (
              <>
                These {int(summary.records)} records belong{" "}
                <span className="font-medium text-ink">only</span> to this
                creative — they are not shared with any other creative. Deleting
                it removes them too, and{" "}
                <span className="font-medium text-ink">
                  nothing will stay tied to this creative afterwards
                </span>
                . No other creative is affected.
              </>
            ) : (
              <>
                This creative has no performance records. Only the creative and
                its angles will be removed — no other creative is affected.
              </>
            )}
          </p>

          {/* Acknowledgement guard */}
          <label className="flex items-start gap-2 cursor-pointer select-none rounded-md border border-line bg-surface px-3 py-2.5">
            <Checkbox
              checked={acknowledged}
              onCheckedChange={(v) => setAcknowledged(v === true)}
              disabled={isPending}
              className="mt-0.5"
            />
            <span className="text-xs text-ink-2">
              I understand this permanently deletes{" "}
              <span className="text-ink">{creativeName}</span>
              {hasRecords
                ? ` and its ${int(summary.records)} performance record${
                    summary.records === 1 ? "" : "s"
                  }.`
                : "."}
            </span>
          </label>

          <TypeToConfirm
            phrase={creativeName}
            value={typed}
            onChange={setTyped}
            disabled={isPending}
            inputClassName="mt-1 h-8 w-full"
          />
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" disabled={isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={!confirmed || isPending}
          >
            {isPending ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Deleting…
              </>
            ) : (
              <>
                <Trash2 className="w-3.5 h-3.5" />
                Delete permanently
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
