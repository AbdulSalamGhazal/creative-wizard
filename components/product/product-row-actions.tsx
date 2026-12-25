"use client";

import { useId, useState, useTransition } from "react";
import { Archive, Link2, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import Link from "@/components/nav/link";
import { SearchSelect } from "@/components/ui/search-select";
import type { StoreProductOption } from "@/components/store/store-product-picker";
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
  pickStoreProduct,
  restoreProduct,
} from "@/app/actions/product";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";

/**
 * A product row's actions: Pick from Store (one from before, not picked yet;
 * a name is changed on Store → Products only, 2026-12-24), Archive / Restore,
 * and Delete (2026-12, Ads list 2.29). Delete is offered only while nothing uses the product — no
 * creative, no landing page; otherwise it says why (the server checks again).
 */
export function ProductRowActions({
  productId,
  name,
  status,
  picked,
  options,
  creatives,
  landingPages,
}: {
  productId: string;
  name: string;
  status: "active" | "archived";
  /** It already is a Store product, so it follows that name. */
  picked: boolean;
  /** The Store products still free to pick. */
  options: StoreProductOption[];
  creatives: number;
  landingPages: number;
}) {
  const [isPending, startTransition] = useTransition();
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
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

  // Its Store product by the same name, when there is one: the likely answer.
  const suggested = options.find((o) => o.name.trim().toLowerCase() === name.trim().toLowerCase())?.id ?? null;
  const target = options.find((o) => o.id === choice) ?? null;
  const savePick = () => {
    if (!target || isPending) return;
    startTransition(async () => {
      const r = await safeAction(() => pickStoreProduct({ productId, storeProductId: target.id }));
      if (!r.ok) {
        toastActionFailure(r, "Couldn't save", { inline: setPickError });
        return;
      }
      toast.success(`Now “${target.name}”`);
      setPicking(false);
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
      {!picked && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => {
            setChoice(suggested);
            setPickError(null);
            setPicking(true);
          }}
          disabled={isPending}
          className="text-ink-3 hover:text-ink"
        >
          <Link2 className="w-3 h-3" />
          Pick from Store
        </Button>
      )}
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

      {/* Which Store product it is */}
      <Dialog open={picking} onOpenChange={(o) => !isPending && setPicking(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pick from Store</DialogTitle>
            <DialogDescription>
              <bdi className="font-medium text-ink">{name}</bdi> takes the Store product&apos;s name and follows it. Its creatives and landing pages stay with it.
            </DialogDescription>
          </DialogHeader>
          <form
            className="min-w-0"
            onSubmit={(e) => {
              e.preventDefault();
              savePick();
            }}
          >
            <Field label="Store product" htmlFor={`${fid}-store`} error={pickError}>
              <SearchSelect
                id={`${fid}-store`}
                options={options}
                value={choice}
                onChange={(id) => {
                  setChoice(id);
                  setPickError(null);
                }}
                placeholder={options.length === 0 ? "Every Store product is already in the Library" : "Choose a product"}
                searchPlaceholder="Search Store products"
                disabled={isPending || options.length === 0}
              />
            </Field>
            <p className="mt-2 text-xs text-ink-2">
              Not there?{" "}
              <Link href="/store/products" className="text-brand hover:underline">
                Create it on Store → Products
              </Link>
            </p>
            <DialogFooter className="mt-4">
              <DialogClose asChild>
                <Button type="button" variant="ghost" disabled={isPending}>
                  Cancel
                </Button>
              </DialogClose>
              <DisabledReason disabled={!target} reason="Choose a product first.">
                <Button type="submit" disabled={isPending || !target}>
                  {isPending ? "Saving…" : "Save"}
                </Button>
              </DisabledReason>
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
