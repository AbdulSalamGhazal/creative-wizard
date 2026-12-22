"use client";

import { useId, useState, useTransition } from "react";
import { Archive, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { DisabledReason } from "@/components/ui/disabled-reason";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ToneDialogTitle } from "@/components/ui/dialog-tone";
import {
  archiveProduct,
  deleteProduct,
  renameProduct,
  restoreProduct,
} from "@/app/actions/product";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";

/**
 * A product row's actions: Rename, Archive / Restore, and Delete (2026-12,
 * Ads list 2.29). Delete is offered only while nothing uses the product — no
 * creative, no landing page; otherwise it says why (the server checks again).
 */
export function ProductRowActions({
  productId,
  name,
  status,
  creatives,
  landingPages,
}: {
  productId: string;
  name: string;
  status: "active" | "archived";
  creatives: number;
  landingPages: number;
}) {
  const [isPending, startTransition] = useTransition();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState(name);
  const [nameError, setNameError] = useState<string | null>(null);
  const fid = useId();

  const run = (
    fn: () => Promise<{ ok: boolean; error?: string; stale?: boolean }>,
    successMessage: string,
    errorMessage: string,
    after?: () => void,
  ) =>
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) {
        toastActionFailure(r, errorMessage);
        return;
      }
      toast.success(successMessage);
      after?.();
    });

  const saveRename = () => {
    const next = draft.trim();
    if (!next || isPending) return;
    if (next === name) {
      setRenaming(false);
      return;
    }
    startTransition(async () => {
      const r = await safeAction(() => renameProduct(productId, next));
      if (!r.ok) {
        // The dialog stays open with the typed name (W2-2).
        const fieldError = "fieldErrors" in r ? r.fieldErrors?.name : undefined;
        setNameError(fieldError ?? r.error ?? "Couldn't rename");
        toastActionFailure(r, "Couldn't rename");
        return;
      }
      toast.success(`Renamed to “${next}”`);
      setRenaming(false);
    });
  };

  const blocked =
    creatives > 0
      ? `${creatives} ${creatives === 1 ? "creative uses" : "creatives use"} it — archive it instead`
      : landingPages > 0
        ? `${landingPages} landing ${landingPages === 1 ? "page is" : "pages are"} registered under it — move ${landingPages === 1 ? "it" : "them"} on Landing pages first`
        : null;

  return (
    <span className="inline-flex items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={() => {
          setDraft(name);
          setNameError(null);
          setRenaming(true);
        }}
        disabled={isPending}
        className="text-ink-3 hover:text-ink"
      >
        <Pencil className="w-3 h-3" />
        Rename
      </Button>
      {status === "archived" ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() =>
            run(() => safeAction(() => restoreProduct(productId)), "Product restored", "Couldn't restore")
          }
          disabled={isPending}
          className="text-ink-3 hover:text-ink"
        >
          <RotateCcw className="w-3 h-3" />
          Restore
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() =>
            run(() => safeAction(() => archiveProduct(productId)), "Product archived", "Couldn't archive")
          }
          disabled={isPending}
          className="text-ink-3 hover:text-warn"
        >
          <Archive className="w-3 h-3" />
          Archive
        </Button>
      )}
      <DisabledReason disabled={blocked !== null} reason={blocked ? `Can’t delete: ${blocked}.` : ""}>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={`Delete product ${name}`}
          onClick={() => setDeleting(true)}
          disabled={isPending || blocked !== null}
          className="text-ink-3 hover:text-neg"
        >
          <Trash2 className="w-3 h-3" />
        </Button>
      </DisabledReason>

      {/* Rename */}
      <Dialog open={renaming} onOpenChange={(o) => !isPending && setRenaming(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename product</DialogTitle>
            <DialogDescription>
              Every creative and landing page under it keeps it — only the name changes.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveRename();
            }}
          >
            <Field label="Name" htmlFor={`${fid}-name`} error={nameError}>
              <Input
                id={`${fid}-name`}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setNameError(null);
                }}
                maxLength={255}
                autoFocus
                dir="auto"
              />
            </Field>
            <DialogFooter className="mt-4">
              <DialogClose asChild>
                <Button type="button" variant="ghost" disabled={isPending}>
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" disabled={isPending || !draft.trim()}>
                {isPending ? "Saving…" : "Rename"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete — only reachable when nothing uses the product */}
      <Dialog open={deleting} onOpenChange={(o) => !isPending && setDeleting(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <ToneDialogTitle tone="destructive">Delete this product?</ToneDialogTitle>
            <DialogDescription>
              “{name}” has no creatives and no landing pages. It is removed for good.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              onClick={() =>
                run(
                  () => safeAction(() => deleteProduct(productId)),
                  `Deleted “${name}”`,
                  "Couldn't delete",
                  () => setDeleting(false),
                )
              }
              disabled={isPending}
            >
              {isPending ? "Deleting…" : "Delete product"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  );
}
