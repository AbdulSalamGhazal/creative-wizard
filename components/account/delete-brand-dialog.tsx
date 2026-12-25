"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { ToneDialogTitle } from "@/components/ui/dialog-tone";
import { FormError } from "@/components/ui/form-error";
import { Skeleton } from "@/components/ui/skeleton";
import { TypeToConfirm, confirmMatches } from "@/components/ui/type-to-confirm";
import { deleteAccount, previewBrandDeletion } from "@/app/actions/account";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { BrandDeletionSummary } from "@/lib/brand-setup";
import { int, usd0 } from "@/lib/format";

/**
 * Delete a whole BRAND (2026-12-25, list 1.12): what goes with it, read when
 * the window opens, then the same two guards every unrecoverable delete has —
 * the acknowledgement and the typed name.
 */
export function DeleteBrandDialog({
  brand,
  onClose,
}: {
  brand: { id: string; name: string };
  onClose: () => void;
}) {
  const [summary, setSummary] = useState<BrandDeletionSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [typed, setTyped] = useState("");
  const [isPending, startTransition] = useTransition();
  const confirmed = !!summary && acknowledged && confirmMatches(typed, brand.name);

  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await safeAction(() => previewBrandDeletion({ id: brand.id }));
      if (!live) return;
      if (res.ok) setSummary(res.summary);
      else toastActionFailure(res, "Couldn't read what this brand holds", { inline: setError });
    })();
    return () => {
      live = false;
    };
  }, [brand.id]);

  const onConfirm = () =>
    startTransition(async () => {
      const res = await safeAction(() => deleteAccount({ id: brand.id, name: typed }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't delete the brand", { inline: setError });
        return;
      }
      toast.success(`Deleted “${brand.name}”`);
      onClose();
    });

  const lines: Array<[string, string]> = summary
    ? [
        ["Creatives", int(summary.creatives)],
        ["Campaigns", int(summary.campaigns)],
        ["Ad records", int(summary.adRecords)],
        ["Ad spend on record", usd0(summary.spend)],
        ["Store orders", int(summary.orders)],
        ["Budget months", int(summary.budgetMonths)],
        ["Pricing setups", int(summary.pricingSetups)],
        ["Comments", int(summary.comments)],
      ]
    : [];

  return (
    <Dialog open onOpenChange={(next) => !next && !isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <ToneDialogTitle tone="destructive">Delete this brand?</ToneDialogTitle>
          <DialogDescription>
            <span className="font-medium text-ink" dir="auto">
              {brand.name}
            </span>{" "}
            and everything in it goes for everyone, its audit log included. This cannot be undone.
          </DialogDescription>
        </DialogHeader>

        {/* `pb-2`: the sticky DialogFooter rides 8px up over what sits above it. */}
        <div className="space-y-3 pb-2">
          {summary ? (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 rounded-lg border border-line bg-surface-2 p-3 text-xs sm:grid-cols-2">
              {lines.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-2">{label}</dt>
                  <dd className="font-medium tabular-nums text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            !error && <Skeleton className="h-28 w-full rounded-lg" />
          )}

          {summary?.salla && (
            <Callout tone="warn">
              This brand is connected to Salla. Its new orders will have nowhere to go.
            </Callout>
          )}

          <label className="flex cursor-pointer select-none items-start gap-2 rounded-md border border-line bg-surface px-3 py-2.5">
            <Checkbox
              checked={acknowledged}
              onCheckedChange={(v) => setAcknowledged(v === true)}
              disabled={!summary || isPending}
              className="mt-0.5"
            />
            <span className="text-xs text-ink-2">I understand all of this is deleted for good.</span>
          </label>

          <TypeToConfirm
            phrase={brand.name}
            value={typed}
            onChange={setTyped}
            disabled={!summary || isPending}
            inputClassName="mt-1 h-8 w-full"
          />
          <FormError>{error}</FormError>
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" disabled={isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button variant="destructive" onClick={onConfirm} disabled={!confirmed || isPending}>
            {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            {isPending ? "Deleting…" : "Delete permanently"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
