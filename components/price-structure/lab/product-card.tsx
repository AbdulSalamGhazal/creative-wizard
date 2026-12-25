"use client";

import { onFill } from "@/lib/palette";
import { useId } from "react";
import { ArrowDown, ArrowUp, Check, CopyPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchSelect } from "@/components/ui/search-select";
import { cn } from "@/lib/utils";
import type { Product } from "@/price-structure/engine/types";
import { Field, TextField } from "../fields";
import { PRODUCT_SLOTS, productColor } from "../palette";

/** A Store product, with what one unit costs there today (null = no cost entered). */
export interface StoreProduct {
  id: string;
  name: string;
  unitCost: number | null;
}

/** The chosen product's other fields, at the foot of the Products card: which Store product it is (its name and its cost come with it), SKU, notes, colour, place in the order. */
export function ProductDetails({
  product,
  index,
  count,
  storeProducts,
  free,
  onChange,
  onMove,
  onDuplicate,
  readOnly = false,
}: {
  product: Product;
  index: number;
  count: number;
  storeProducts: StoreProduct[];
  /** The Store products no product of this setup is picked from yet. */
  free: StoreProduct[];
  onChange: (fn: (p: Product) => Product) => void;
  onMove: (delta: number) => void;
  onDuplicate: () => void;
  /** A viewer: no actions, every field disabled. */
  readOnly?: boolean;
}) {
  const ids = { name: useId(), sku: useId(), notes: useId() };
  const picked = storeProducts.find((s) => s.id === product.storeProductId) ?? null;
  const set = <K extends keyof Product>(key: K, value: Product[K]) => onChange((p) => ({ ...p, [key]: value }));

  return (
    <section aria-label={product.name} className="mx-2 space-y-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink" title={product.name}>
          <bdi>{product.name || "Product"}</bdi>
        </h3>
        {!readOnly && (
          <span className="flex items-center gap-1 pointer-coarse:gap-2">
            {count > 1 && (
              <>
                <Button type="button" size="icon-sm" variant="ghost" aria-label="Move product up" title="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
                  <ArrowUp aria-hidden />
                </Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label="Move product down" title="Move down" disabled={index === count - 1} onClick={() => onMove(1)}>
                  <ArrowDown aria-hidden />
                </Button>
              </>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={onDuplicate}>
              <CopyPlus aria-hidden /> Duplicate
            </Button>
          </span>
        )}
      </div>
      <fieldset disabled={readOnly} className="grid min-w-0 grid-cols-2 gap-3">
        <Field
          label="Store product"
          hint={picked ? undefined : "Not picked yet. It keeps its own name and cost until then."}
          htmlFor={ids.name}
          className="col-span-2"
        >
          <SearchSelect
            id={ids.name}
            options={picked ? [picked, ...free] : free}
            value={picked?.id ?? null}
            // Picking the chosen one again changes nothing: a product stays what it is.
            onChange={(id) => {
              const s = free.find((o) => o.id === id);
              if (s) onChange((p) => ({ ...p, storeProductId: s.id, name: s.name, unitCost: s.unitCost ?? p.unitCost, costTyped: undefined }));
            }}
            placeholder={product.name || "Choose a product"}
            searchPlaceholder="Search Store products"
            disabled={readOnly}
          />
        </Field>
        <Field label="SKU" htmlFor={ids.sku}>
          <TextField id={ids.sku} value={product.sku} onChange={(v) => set("sku", v)} dir="ltr" />
        </Field>
        <Field label="Notes" htmlFor={ids.notes}>
          <TextField id={ids.notes} value={product.notes} onChange={(v) => set("notes", v)} />
        </Field>
        <div className="col-span-2 space-y-1">
          <span className="block text-xs text-ink-2">Colour</span>
          <div role="radiogroup" aria-label="Product colour" className="flex flex-wrap gap-1.5">
            {PRODUCT_SLOTS.map((slot) => {
              const active = slot === product.colorSlot;
              return (
                <button
                  key={slot}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`Colour ${slot + 1}`}
                  onClick={() => set("colorSlot", slot)}
                  className={cn(
                    "flex size-6 items-center justify-center rounded-full border-2 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
                    active ? "border-ink scale-110" : "border-transparent hover:scale-105",
                  )}
                  style={{ background: productColor(slot), color: onFill(productColor(slot)) }}
                >
                  {active && <Check className="size-3" aria-hidden />}
                </button>
              );
            })}
          </div>
        </div>
      </fieldset>
    </section>
  );
}
