"use client";

import { useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import Link from "@/components/nav/link";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StoreProductPicker, type StoreProductOption } from "@/components/store/store-product-picker";
import { cn } from "@/lib/utils";
import { money2 } from "@/price-structure/format";
import type { Product } from "@/price-structure/engine/types";
import { ConfirmDialog } from "../confirm-dialog";
import { NumberField } from "../fields";
import { productColor } from "../palette";
import { SectionCard } from "../section-card";
import type { StoreProduct } from "./product-card";

/** One template for the header and the rows: name, price, cost, remove. A narrow card drops the name, which its select shows. */
const ROW =
  "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1.5rem] gap-2 px-2 @[21rem]/products:grid-cols-[minmax(0,1fr)_5.25rem_5.25rem_1.5rem]";
const link = "text-module-ink hover:underline";

/**
 * The setup's products (Studio, 2026-12-26): a row each, its price and its
 * unit cost typed in place, the chosen one tinted. On a phone the list is a
 * select with the chosen product's row under it, so the offers stay near.
 * `children` is the chosen product's other fields, at the foot of the card.
 */
export function ProductList({
  products,
  selectedId,
  storeProducts,
  onSelect,
  onAdd,
  addable,
  onChange,
  onRemove,
  readOnly = false,
  children,
}: {
  products: readonly Product[];
  selectedId: string | null;
  storeProducts: readonly StoreProduct[];
  onSelect: (id: string) => void;
  /** null for a viewer: no Add button. */
  onAdd: ((from: StoreProductOption) => void) | null;
  /** The Store products this version doesn't have yet. */
  addable: StoreProductOption[];
  onChange: (id: string, fn: (p: Product) => Product) => void;
  onRemove: (p: Product) => void;
  readOnly?: boolean;
  children?: ReactNode;
}) {
  // The product stays named while the window closes.
  const [removing, setRemoving] = useState<Product | null>(null);
  const [asking, setAsking] = useState(false);
  return (
    <SectionCard
      title="Products"
      subtitle="from Store"
      info="Price is one unit, incl. VAT. Cost is what one unit costs you."
      actions={
        onAdd && (
          <StoreProductPicker options={addable} onPick={onAdd}>
            <Button type="button" size="sm" variant="outline">
              <Plus aria-hidden /> Add
            </Button>
          </StoreProductPicker>
        )
      }
      contentClassName="@container/products space-y-1 px-3"
    >
      <div className="px-2 pb-2 @[21rem]/products:hidden">
        <Select value={selectedId ?? ""} onValueChange={onSelect}>
          <SelectTrigger className="w-full" aria-label="Product">
            <SelectValue placeholder="Product…" />
          </SelectTrigger>
          <SelectContent>
            {products.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                <span className="inline-flex items-center gap-2">
                  <span className="size-2 rounded-full" style={{ background: productColor(p.colorSlot) }} aria-hidden />
                  <span dir="auto">{p.name}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className={cn(ROW, "text-label text-ink-2")} aria-hidden>
        <span className="hidden @[21rem]/products:block">Product</span>
        <span>Price, SAR</span>
        <span>Cost, SAR</span>
        <span />
      </div>
      <ul aria-label="Products" className="space-y-1 overflow-y-auto @[21rem]/products:max-h-[70vh]">
        {products.map((p) => {
          const active = p.id === selectedId;
          return (
            <li
              key={p.id}
              // A click anywhere in the row opens it; tabbing through the numbers does not.
              onClick={() => !active && onSelect(p.id)}
              className={cn(ROW, "items-start rounded-md py-2 transition-colors", active ? "bg-module-soft" : "hidden hover:bg-surface-2 @[21rem]/products:grid")}
            >
              <button
                type="button"
                aria-current={active ? "true" : undefined}
                className="hidden min-h-8 min-w-0 items-center gap-2 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-brand/50 @[21rem]/products:flex"
              >
                <span className="h-8 w-2 shrink-0 rounded-full" style={{ background: productColor(p.colorSlot) }} aria-hidden />
                <span className="min-w-0">
                  <span dir="auto" className="line-clamp-2 break-words text-left text-[13px] leading-tight font-semibold text-ink" title={p.name}>
                    {p.name || "Product"}
                  </span>
                  <span className="block text-xs tabular-nums text-ink-2">
                    {p.offers.length} offer{p.offers.length === 1 ? "" : "s"}
                  </span>
                </span>
              </button>
              <NumberField
                value={p.price}
                min={0}
                ariaLabel={`${p.name}: price, one unit incl. VAT`}
                className="bg-surface px-2"
                disabled={readOnly}
                onChange={(price) => onChange(p.id, (x) => ({ ...x, price }))}
              />
              <Cost product={p} storeProducts={storeProducts} active={active} readOnly={readOnly} onChange={(fn) => onChange(p.id, fn)} />
              {readOnly ? (
                <span />
              ) : (
                <Button type="button" size="icon-xs" variant="ghost" className="mt-1" aria-label={`Remove ${p.name}`} title="Remove" onClick={(e) => {
                    e.stopPropagation();
                    setRemoving(p);
                    setAsking(true);
                  }}
                >
                  <X aria-hidden />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {children}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={
          <>
            Remove &ldquo;<span dir="auto">{removing?.name}</span>&rdquo;?
          </>
        }
        description={`Its ${removing?.offers.length ?? 0} offer${removing?.offers.length === 1 ? "" : "s"} and its share in the plan go with it. The product stays in Store.`}
        confirmLabel="Remove product"
        onConfirm={() => removing && onRemove(removing)}
      />
    </SectionCard>
  );
}

/** What one unit costs: the Store's own figure, or one typed here; under it where it comes from, and on the chosen row the way to change that. */
function Cost({
  product,
  storeProducts,
  active,
  readOnly,
  onChange,
}: {
  product: Product;
  storeProducts: readonly StoreProduct[];
  active: boolean;
  readOnly: boolean;
  onChange: (fn: (p: Product) => Product) => void;
}) {
  const picked = storeProducts.find((s) => s.id === product.storeProductId) ?? null;
  const storeCost = picked?.unitCost ?? null;
  const act = active && !readOnly;
  if (storeCost !== null && !product.costTyped) {
    return (
      <div className="min-w-0 text-right">
        <p className="flex h-8 items-center justify-end text-sm font-semibold tabular-nums text-ink">{money2(product.unitCost)}</p>
        <p className="text-[11px] leading-tight text-ink-2">
          from Store
          {act && (
            <button type="button" className={cn(link, "block w-full text-right")} onClick={() => onChange((p) => ({ ...p, costTyped: true }))}>
              Test another
            </button>
          )}
        </p>
      </div>
    );
  }
  return (
    <div className="min-w-0">
      <NumberField value={product.unitCost} min={0} ariaLabel={`${product.name}: unit cost`} className="bg-surface px-2" disabled={readOnly} onChange={(unitCost) => onChange((p) => ({ ...p, unitCost }))} />
      <p className="mt-0.5 text-right text-[11px] leading-tight text-ink-2">
        {storeCost !== null ? (
          <>
            <span className="text-warn">test cost</span>
            <span className="block tabular-nums">Store: {money2(storeCost)}</span>
            {act && (
              <button type="button" className={link} onClick={() => onChange((p) => ({ ...p, unitCost: storeCost, costTyped: undefined }))}>
                Use it
              </button>
            )}
          </>
        ) : (
          picked && (
            <>
              none in Store
              {active && (
                <Link href="/store/products" className={cn(link, "block")}>
                  Add it
                </Link>
              )}
            </>
          )
        )}
      </p>
    </div>
  );
}
