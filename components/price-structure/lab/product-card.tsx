"use client";

import { useId, useState } from "react";
import { ArrowDown, ArrowUp, Check, CopyPlus, Trash2 } from "lucide-react";
import Link from "@/components/nav/link";
import { Button } from "@/components/ui/button";
import { SearchSelect } from "@/components/ui/search-select";
import { cn } from "@/lib/utils";
import { money2 } from "@/price-structure/format";
import type { Product } from "@/price-structure/engine/types";
import { ConfirmDialog } from "../confirm-dialog";
import { Field, NumberField, TextField } from "../fields";
import { PRODUCT_SLOTS, productColor } from "../palette";
import { SectionCard } from "../section-card";

/** A Store product, with what one unit costs there today (null = no cost entered). */
export interface StoreProduct {
  id: string;
  name: string;
  unitCost: number | null;
}

/** The product card: which Store product it is (its name and its cost come with it), price, SKU, notes, colour, place in the order. */
export function ProductCard({
  product,
  index,
  count,
  storeProducts,
  free,
  onChange,
  onMove,
  onDuplicate,
  onDelete,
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
  onDelete: () => void;
  /** A viewer: no actions, every field disabled. */
  readOnly?: boolean;
}) {
  const ids = { name: useId(), cost: useId(), price: useId(), sku: useId(), notes: useId() };
  const picked = storeProducts.find((s) => s.id === product.storeProductId) ?? null;
  const storeCost = picked?.unitCost ?? null;
  const [confirm, setConfirm] = useState(false);
  const set = <K extends keyof Product>(key: K, value: Product[K]) => onChange((p) => ({ ...p, [key]: value }));
  const link = "text-brand hover:underline";

  const costHint = () => {
    if (storeCost !== null) {
      return (
        <>
          Store says {money2(storeCost)}
          {!readOnly && (
            <>
              {" · "}
              <button type="button" className={link} onClick={() => onChange((p) => ({ ...p, unitCost: storeCost, costTyped: undefined }))}>
                Use it
              </button>
            </>
          )}
        </>
      );
    }
    if (!picked) return "What one unit costs you";
    return (
      <>
        No cost in Store yet ·{" "}
        <Link href="/store/products" className={link}>
          Add it
        </Link>
      </>
    );
  };

  return (
    <SectionCard
      title={
        <span className="inline-flex min-w-0 items-center gap-2">
          <span className="size-2.5 shrink-0 rounded-full" style={{ background: productColor(product.colorSlot) }} aria-hidden />
          <span dir="auto">{product.name || "Product"}</span>
        </span>
      }
      actions={
        readOnly ? undefined : (
          <>
            {count > 1 && (
              <span className="flex items-center gap-0.5 pointer-coarse:gap-2">
                <Button type="button" size="icon-xs" variant="ghost" aria-label="Move product up" title="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
                  <ArrowUp aria-hidden />
                </Button>
                <Button type="button" size="icon-xs" variant="ghost" aria-label="Move product down" title="Move down" disabled={index === count - 1} onClick={() => onMove(1)}>
                  <ArrowDown aria-hidden />
                </Button>
              </span>
            )}
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={onDuplicate}>
              <CopyPlus aria-hidden /> Duplicate
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs text-neg hover:text-neg" onClick={() => setConfirm(true)}>
              <Trash2 aria-hidden /> Remove
            </Button>
          </>
        )
      }
    >
      <fieldset disabled={readOnly} className="grid min-w-0 gap-3 @md/editor:grid-cols-2 @2xl/editor:grid-cols-4">
        <Field
          label="Store product"
          hint={picked ? undefined : "Not picked yet. It keeps its own name and cost until then."}
          htmlFor={ids.name}
          className="@md/editor:col-span-2"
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
        <Field label="Price" hint="One unit, incl. VAT" htmlFor={ids.price}>
          <NumberField id={ids.price} value={product.price} unit="SAR" min={0} onChange={(v) => set("price", v)} />
        </Field>
        {storeCost !== null && !product.costTyped ? (
          <div className="space-y-1">
            <span className="block text-xs text-ink-2">Unit cost</span>
            <p className="flex h-8 items-center text-sm tabular-nums text-ink">{money2(product.unitCost)} SAR</p>
            <p className="text-[11px] text-ink-2">
              From Store
              {!readOnly && (
                <>
                  {" · "}
                  <button type="button" className={link} onClick={() => set("costTyped", true)}>
                    Test another
                  </button>
                </>
              )}
            </p>
          </div>
        ) : (
          <Field label="Unit cost" htmlFor={ids.cost} hint={costHint()}>
            <NumberField id={ids.cost} value={product.unitCost} unit="SAR" min={0} onChange={(v) => set("unitCost", v)} />
          </Field>
        )}
        <Field label="SKU" htmlFor={ids.sku}>
          <TextField id={ids.sku} value={product.sku} onChange={(v) => set("sku", v)} dir="ltr" />
        </Field>
        <Field label="Notes" htmlFor={ids.notes}>
          <TextField id={ids.notes} value={product.notes} onChange={(v) => set("notes", v)} />
        </Field>
        <div className="space-y-1 @md/editor:col-span-2">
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
                  style={{ background: productColor(slot) }}
                >
                  {active && <Check className="size-3 text-on-fill" aria-hidden />}
                </button>
              );
            })}
          </div>
        </div>
      </fieldset>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={
          <>
            Remove &ldquo;<span dir="auto">{product.name}</span>&rdquo;?
          </>
        }
        description={`Its ${product.offers.length} offer${product.offers.length === 1 ? "" : "s"} and its share in the plan go with it. The product stays in Store.`}
        confirmLabel="Remove product"
        onConfirm={onDelete}
      />
    </SectionCard>
  );
}
