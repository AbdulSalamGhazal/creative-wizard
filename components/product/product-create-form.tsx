"use client";

import { useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StoreProductPicker, type StoreProductOption } from "@/components/store/store-product-picker";
import { createProduct } from "@/app/actions/product";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";

/** "Add product": pick a Store product the Library doesn't have yet (2026-12-24). */
export function ProductCreateForm({ options }: { options: StoreProductOption[] }) {
  const [isPending, startTransition] = useTransition();
  const add = (o: StoreProductOption) =>
    startTransition(async () => {
      const res = await safeAction(() => createProduct({ storeProductId: o.id }));
      if (!res.ok) return toastActionFailure(res, "Couldn't add product");
      toast.success(`Added “${o.name}”`);
    });
  return (
    <StoreProductPicker options={options} onPick={add} emptyText="Every Store product is already in the Library.">
      <Button type="button" size="sm" disabled={isPending}>
        <Plus className="w-4 h-4" />
        {isPending ? "Adding…" : "Add product"}
      </Button>
    </StoreProductPicker>
  );
}
