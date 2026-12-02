"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Download, Plus, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS, type TableColumnPref } from "@/lib/table-columns";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { Dropzone } from "@/components/upload/dropzone";
import { int, isoDate, sarBare } from "@/lib/format";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import {
  applyProductSheet,
  confirmStoreSkus,
  createStoreProduct,
  deleteStoreProductAction,
  deleteStoreProductCostAction,
  mergeStoreProductsAction,
  moveStoreSkus,
  previewProductSheet,
  renameStoreProductAction,
  setStoreProductCost,
  type SheetPreview,
} from "@/app/actions/store-costs";
import type {
  StoreCostRow,
  StoreProductList,
  StoreProductRow,
  StoreSkuRow,
} from "@/db/queries/store-costs";
import { productSheetCsv } from "@/store/product-sheet";

/**
 * Store → Product costs (2026-12-02): the brand's PRODUCTS, owned by the
 * user. Each Salla SKU belongs to one product and every SKU shares the
 * product's cost; a SKU can carry its own. A row opens the product's panel —
 * its cost and history, its SKUs (own cost, move, keep a new one), rename,
 * merge, delete when empty. "Unassigned" holds the SKUs no product has yet.
 * Bulk: paste rows from a spreadsheet, or download the template, fill it and
 * upload it — one preview, then one apply. Editing needs `config.store`.
 */

const UNASSIGNED = "__unassigned__";

type Row =
  | { kind: "product"; p: StoreProductRow }
  | { kind: "unassigned"; skus: StoreSkuRow[] };

export function ProductCostsView({
  list,
  costs,
  today,
  canEdit,
  columnPref,
}: {
  list: StoreProductList;
  costs: StoreCostRow[];
  today: string;
  canEdit: boolean;
  columnPref?: TableColumnPref;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);

  const needle = query.trim().toLowerCase();
  const hit = (s: StoreSkuRow) =>
    s.sku.toLowerCase().includes(needle) ||
    (s.sallaName ?? "").toLowerCase().includes(needle);
  const rows: Row[] = useMemo(() => {
    const ps = list.products.filter(
      (p) =>
        !needle || p.name.toLowerCase().includes(needle) || p.skus.some(hit),
    );
    const un = list.unassigned.filter((s) => !needle || hit(s));
    return [
      ...ps.map((p) => ({ kind: "product" as const, p })),
      ...(un.length > 0 ? [{ kind: "unassigned" as const, skus: un }] : []),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, needle]);

  const open =
    openId === UNASSIGNED
      ? null
      : (list.products.find((p) => p.id === openId) ?? null);
  const newSkus = list.products.reduce((s, p) => s + p.newSkus, 0);
  const missing = list.products.filter((p) => p.uncostedSkus > 0).length;

  const cols = useTableColumns({
    tableKey: TABLE_KEYS.STORE_PRODUCT_COSTS,
    hideable: ["unit_cost", "from", "units30", "sales30"],
    defaults: ["unit_cost", "from", "units30", "sales30"],
    initial: columnPref,
  });

  const openRow = (r: Row, el?: HTMLElement) => {
    if (el) returnFocus.current = el;
    setOpenId(r.kind === "product" ? r.p.id : UNASSIGNED);
  };

  const columns: DataColumn<Row>[] = useMemo(
    () => [
      {
        key: "product",
        label: "Product",
        pinned: true,
        sortable: true,
        sortValue: (r) => (r.kind === "product" ? r.p.name : "￿"),
        render: (r) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openRow(r, e.currentTarget);
            }}
            className="block max-w-[14rem] rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:max-w-[22rem]"
            aria-label={
              r.kind === "product"
                ? `${r.p.name}: ${canEdit ? "edit" : "show"}`
                : "Unassigned SKUs"
            }
          >
            {r.kind === "product" ? (
              <>
                <span dir="auto" className="block truncate text-ink">
                  {r.p.name}
                </span>
                <span className="block truncate text-xs text-ink-2 tabular-nums">
                  {r.p.skus.length === 1 ? (
                    <span className="font-mono">{r.p.skus[0]!.sku}</span>
                  ) : (
                    `${int(r.p.skus.length)} SKUs`
                  )}
                  {r.p.newSkus > 0 && (
                    <span className="text-warn"> · {int(r.p.newSkus)} new</span>
                  )}
                </span>
              </>
            ) : (
              <>
                <span className="block truncate text-warn">Unassigned</span>
                <span className="block text-xs text-ink-2 tabular-nums">
                  {int(r.skus.length)} {r.skus.length === 1 ? "SKU" : "SKUs"}
                </span>
              </>
            )}
          </button>
        ),
      },
      {
        key: "unit_cost",
        label: "Unit cost (SAR)",
        align: "right",
        sortable: true,
        sortValue: (r) => (r.kind === "product" ? r.p.currentCost : null),
        render: (r) =>
          r.kind !== "product" ? (
            ""
          ) : r.p.currentCost !== null ? (
            <span className="tabular-nums">{sarBare(r.p.currentCost)}</span>
          ) : r.p.uncostedSkus === 0 && r.p.skus.length > 0 ? (
            <span className="text-ink-2">By SKU</span>
          ) : canEdit ? (
            <span className="text-brand">Add cost</span>
          ) : (
            "—"
          ),
      },
      {
        key: "from",
        label: "Since",
        sortable: true,
        sortValue: (r) => (r.kind === "product" ? r.p.currentFrom : null),
        render: (r) =>
          r.kind === "product" && r.p.currentFrom ? (
            <span className="tabular-nums">{isoDate(r.p.currentFrom)}</span>
          ) : (
            ""
          ),
      },
      {
        key: "units30",
        label: "Sold (30 days)",
        align: "right",
        sortable: true,
        defaultSortDir: "desc",
        sortValue: (r) =>
          r.kind === "product"
            ? r.p.units30
            : r.skus.reduce((s, x) => s + x.units30, 0),
        render: (r) => (
          <span className="tabular-nums">
            {int(
              r.kind === "product"
                ? r.p.units30
                : r.skus.reduce((s, x) => s + x.units30, 0),
            )}
          </span>
        ),
      },
      {
        key: "sales30",
        label: "Sales before VAT (30 days)",
        align: "right",
        sortable: true,
        defaultSortDir: "desc",
        sortValue: (r) =>
          r.kind === "product"
            ? r.p.salesBeforeVat30
            : r.skus.reduce((s, x) => s + x.salesBeforeVat30, 0),
        render: (r) => (
          <span className="tabular-nums">
            {sarBare(
              r.kind === "product"
                ? r.p.salesBeforeVat30
                : r.skus.reduce((s, x) => s + x.salesBeforeVat30, 0),
            )}
          </span>
        ),
      },
    ],

    [canEdit],
  );

  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({
    key: "units30",
    dir: "desc",
  });
  const sorted = useMemo(() => {
    const sv = columns.find((c) => c.key === sort.key)?.sortValue;
    if (!sv) return rows;
    const mult = sort.dir === "asc" ? 1 : -1;
    // Unassigned stays last whatever the sort.
    return [...rows].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "unassigned" ? 1 : -1;
      const av = sv(a);
      const bv = sv(b);
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      return av < bv ? -mult : av > bv ? mult : 0;
    });
  }, [rows, columns, sort]);

  const downloadTemplate = () => {
    const out = [
      ...list.products.flatMap((p) =>
        p.skus.map((s) => ({
          sku: s.sku,
          sallaName: s.sallaName,
          product: p.name,
          productCost: p.currentCost,
          skuCost: s.ownCost,
          from: s.ownFrom ?? p.currentFrom,
        })),
      ),
      ...list.unassigned.map((s) => ({
        sku: s.sku,
        sallaName: s.sallaName,
        product: null,
        productCost: null,
        skuCost: s.ownCost,
        from: s.ownFrom,
      })),
    ];
    const blob = new Blob([productSheetCsv(out)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `products-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const total = list.products.length + list.unassigned.length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-2"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search product or SKU"
            aria-label="Search product or SKU"
            className="h-8 pl-8 text-sm"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={downloadTemplate}
          disabled={total === 0}
        >
          <Download className="size-3.5" />
          Template
        </Button>
        {canEdit && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setBulkOpen(true)}
            >
              <Upload className="size-3.5" />
              Paste or upload
            </Button>
            <Button type="button" size="sm" onClick={() => setCreating(true)}>
              <Plus className="size-3.5" />
              New product
            </Button>
          </>
        )}
      </div>

      {(newSkus > 0 || list.unassigned.length > 0 || missing > 0) && (
        <Callout tone="warn">
          {[
            newSkus > 0
              ? `${int(newSkus)} new ${newSkus === 1 ? "SKU" : "SKUs"} joined a product by name — check ${newSkus === 1 ? "it" : "them"}`
              : null,
            list.unassigned.length > 0
              ? `${int(list.unassigned.length)} ${list.unassigned.length === 1 ? "SKU is" : "SKUs are"} unassigned`
              : null,
            missing > 0
              ? `${int(missing)} ${missing === 1 ? "product has" : "products have"} no cost yet`
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Callout>
      )}

      <DataTable<Row>
        columns={columns}
        rows={sorted}
        rowKey={(r) => (r.kind === "product" ? r.p.id : UNASSIGNED)}
        sort={sort.key}
        dir={sort.dir}
        {...cols.tableProps}
        onSort={(key, dir) => setSort({ key, dir })}
        onRowClick={(r) => openRow(r)}
        rowClassName={(r) => (r.kind === "unassigned" ? "bg-warn/5" : "")}
        minWidthClass="min-w-[640px]"
        empty={
          <EmptyState
            size="lg"
            title={needle ? "Nothing matches" : "No products yet"}
            hint={
              needle
                ? "Try another name or SKU."
                : "Products appear here once Salla orders with products arrive."
            }
          />
        }
      />

      <ProductSheet
        product={open}
        unassigned={openId === UNASSIGNED ? list.unassigned : null}
        products={list.products}
        costs={costs}
        today={today}
        canEdit={canEdit}
        onClose={() => setOpenId(null)}
        returnFocus={returnFocus}
      />
      {canEdit && (
        <BulkSheet
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
          onTemplate={downloadTemplate}
        />
      )}
      {canEdit && (
        <NewProductSheet open={creating} onClose={() => setCreating(false)} />
      )}
    </div>
  );
}

/** Run a `safeAction(…)` call; toast on failure, call `done` on success. */
function useRun() {
  const [pending, start] = useTransition();
  return {
    pending,
    run<T extends { ok: boolean }>(
      call: () => Promise<T | Awaited<ReturnType<typeof safeAction>>>,
      failure: string,
      done?: (r: T) => void,
    ) {
      start(async () => {
        const res = await call();
        if (!res.ok) {
          toastActionFailure(res, failure);
          return;
        }
        done?.(res as T);
      });
    },
  };
}

function ProductSheet({
  product,
  unassigned,
  products,
  costs,
  today,
  canEdit,
  onClose,
  returnFocus,
}: {
  product: StoreProductRow | null;
  unassigned: StoreSkuRow[] | null;
  products: StoreProductRow[];
  costs: StoreCostRow[];
  today: string;
  canEdit: boolean;
  onClose: () => void;
  returnFocus: React.RefObject<HTMLElement | null>;
}) {
  const open = product !== null || unassigned !== null;
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-[min(30rem,100vw)] gap-0 overflow-y-auto sm:max-w-none"
        onCloseAutoFocus={(e) => {
          const el = returnFocus.current;
          if (!el) return;
          e.preventDefault();
          el.focus();
          returnFocus.current = null;
        }}
      >
        {product && (
          <ProductPanel
            key={product.id}
            product={product}
            products={products}
            costs={costs}
            today={today}
            canEdit={canEdit}
            onClose={onClose}
          />
        )}
        {unassigned && (
          <UnassignedPanel
            skus={unassigned}
            products={products}
            canEdit={canEdit}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function ProductPanel({
  product,
  products,
  costs,
  today,
  canEdit,
  onClose,
}: {
  product: StoreProductRow;
  products: StoreProductRow[];
  costs: StoreCostRow[];
  today: string;
  canEdit: boolean;
  onClose: () => void;
}) {
  const { pending, run } = useRun();
  /** The cost being set: the product's (null) or one SKU's own. */
  const [skuTarget, setSkuTarget] = useState<string | null>(null);
  const current = skuTarget
    ? (product.skus.find((s) => s.sku === skuTarget)?.ownCost ?? null)
    : product.currentCost;
  const [cost, setCost] = useState(current === null ? "" : String(current));
  const [from, setFrom] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(product.name);
  const [mergeInto, setMergeInto] = useState("");

  const others = products.filter((p) => p.id !== product.id);
  const history = costs.filter((c) =>
    skuTarget ? c.productKey === skuTarget : c.storeProductId === product.id,
  );

  const startTarget = (sku: string | null) => {
    setSkuTarget(sku);
    const v = sku
      ? (product.skus.find((s) => s.sku === sku)?.ownCost ?? null)
      : product.currentCost;
    setCost(v === null ? "" : String(v));
    setFrom(today);
    setError(null);
  };

  const save = () =>
    run(
      () =>
        safeAction(() =>
          setStoreProductCost({
            target: skuTarget ? { sku: skuTarget } : { productId: product.id },
            unitCost: cost,
            effectiveFrom: from,
          }),
        ),
      "Couldn't save the cost",
      () => {
        toast.success("Cost saved");
        setError(null);
      },
    );

  return (
    <>
      <SheetHeader className="border-b border-line pr-12">
        <SheetTitle dir="auto">{product.name}</SheetTitle>
        <SheetDescription>
          {product.skus.length === 1
            ? product.skus[0]!.sku
            : `${int(product.skus.length)} SKUs`}
        </SheetDescription>
      </SheetHeader>

      {canEdit && (
        <form
          className="space-y-3 px-4 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (cost === "")
              return setError("Enter a cost in SAR, like 84 or 84.50");
            save();
          }}
        >
          {skuTarget && (
            <p className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                Own cost for <span className="font-mono">{skuTarget}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => startTarget(null)}
              >
                Back to the product
              </Button>
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={
                skuTarget
                  ? "Unit cost of this SKU (SAR)"
                  : "Unit cost, every SKU (SAR)"
              }
              htmlFor="cost-value"
            >
              <Input
                id="cost-value"
                inputMode="decimal"
                value={cost}
                onChange={(e) =>
                  setCost(e.target.value.replace(/[^0-9.]/g, ""))
                }
                placeholder="84.00"
                className="tabular-nums"
              />
            </Field>
            <Field label="From" htmlFor="cost-from">
              <Input
                id="cost-from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>
          </div>
          <FormError>{error}</FormError>
          <SheetFooter className="flex-row justify-end gap-2 p-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={pending}
            >
              Close
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Saving…" : "Save cost"}
            </Button>
          </SheetFooter>
        </form>
      )}

      <section
        aria-label="Cost history"
        className="border-t border-line px-4 py-3"
      >
        <h3 className="mb-2 text-xs text-ink-2">
          {skuTarget ? `History · ${skuTarget}` : "History"}
        </h3>
        {history.length === 0 ? (
          <p className="text-sm text-ink-2">No cost entered yet.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {history.map((h) => (
              <li
                key={h.id}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span className="tabular-nums">
                  From {isoDate(h.effectiveFrom)}
                  {h.effectiveFrom > today && (
                    <span className="text-ink-2"> · upcoming</span>
                  )}
                </span>
                <span className="ml-auto tabular-nums">
                  {sarBare(h.unitCost)}
                </span>
                {canEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove the cost from ${isoDate(h.effectiveFrom)}`}
                    title={h.createdBy ? `Set by ${h.createdBy}` : undefined}
                    onClick={() =>
                      run(
                        () =>
                          safeAction(() =>
                            deleteStoreProductCostAction({ id: h.id }),
                          ),
                        "Couldn't remove the cost",
                        () => toast.success("Cost removed"),
                      )
                    }
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="SKUs" className="border-t border-line px-4 py-3">
        <h3 className="mb-2 text-xs text-ink-2">SKUs</h3>
        {product.skus.length === 0 ? (
          <p className="text-sm text-ink-2">
            No SKU yet. Move one here from another product or from Unassigned.
          </p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {product.skus.map((s) => (
              <li
                key={s.sku}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-xs">
                    {s.sku}
                  </span>
                  <span
                    className="block truncate text-xs text-ink-2 tabular-nums"
                    dir="auto"
                  >
                    {int(s.units30)} sold
                    {s.sallaName && s.sallaName !== s.sku
                      ? ` · ${s.sallaName}`
                      : ""}
                  </span>
                </span>
                {s.isNew && <Chip tone="warn">New</Chip>}
                <span className="w-20 text-right tabular-nums">
                  {s.ownCost !== null ? (
                    sarBare(s.ownCost)
                  ) : (
                    <span className="text-ink-2">Product&rsquo;s</span>
                  )}
                </span>
                {canEdit && (
                  <span className="flex items-center gap-1">
                    {s.isNew && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={pending}
                        onClick={() =>
                          run(
                            () =>
                              safeAction(() =>
                                confirmStoreSkus({ skus: [s.sku] }),
                              ),
                            "Couldn't keep it",
                          )
                        }
                      >
                        Keep
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => startTarget(s.sku)}
                      aria-label={`Set the own cost of ${s.sku}`}
                    >
                      Own cost
                    </Button>
                    <MoveSelect
                      sku={s.sku}
                      others={others}
                      disabled={pending}
                      onMove={(to) =>
                        run(
                          () =>
                            safeAction(() =>
                              moveStoreSkus({ skus: [s.sku], to }),
                            ),
                          "Couldn't move the SKU",
                        )
                      }
                    />
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canEdit && (
        <section
          aria-label="Product"
          className="space-y-3 border-t border-line px-4 py-3"
        >
          <h3 className="text-xs text-ink-2">Product</h3>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && name.trim() !== product.name)
                run(
                  () =>
                    safeAction(() =>
                      renameStoreProductAction({ id: product.id, name }),
                    ),
                  "Couldn't rename",
                  () => toast.success("Renamed"),
                );
            }}
          >
            <Field label="Name" htmlFor="product-name" className="flex-1">
              <Input
                id="product-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                dir="auto"
              />
            </Field>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={pending}
            >
              Rename
            </Button>
          </form>
          {others.length > 0 && (
            <div className="flex items-end gap-2">
              <Field
                label="Merge into another product"
                htmlFor="merge-into"
                className="flex-1"
              >
                <Select value={mergeInto} onValueChange={setMergeInto}>
                  <SelectTrigger id="merge-into" className="h-8 w-full text-sm">
                    <SelectValue placeholder="Choose a product" />
                  </SelectTrigger>
                  <SelectContent>
                    {others.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending || !mergeInto}
                title={
                  !mergeInto ? "Choose the product to merge into" : undefined
                }
                onClick={() =>
                  run(
                    () =>
                      safeAction(() =>
                        mergeStoreProductsAction({
                          fromId: product.id,
                          intoId: mergeInto,
                        }),
                      ),
                    "Couldn't merge",
                    () => {
                      toast.success("Merged");
                      onClose();
                    },
                  )
                }
              >
                Merge
              </Button>
            </div>
          )}
          {product.skus.length === 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-neg"
              disabled={pending}
              onClick={() =>
                run(
                  () =>
                    safeAction(() =>
                      deleteStoreProductAction({ id: product.id }),
                    ),
                  "Couldn't delete",
                  () => {
                    toast.success("Product deleted");
                    onClose();
                  },
                )
              }
            >
              <Trash2 className="size-3.5" />
              Delete this empty product
            </Button>
          )}
        </section>
      )}
    </>
  );
}

const NEW = "__new__";
const TO_UNASSIGNED = "__none__";

/** Move a SKU: to another product, to a new product named after it, or back to Unassigned. */
function MoveSelect({
  sku,
  others,
  disabled,
  newName,
  onMove,
  label = "Move…",
  allowUnassign = true,
}: {
  sku: string;
  others: StoreProductRow[];
  disabled: boolean;
  newName?: string;
  onMove: (to: { productId: string } | { newName: string } | null) => void;
  label?: string;
  allowUnassign?: boolean;
}) {
  return (
    <Select
      value=""
      disabled={disabled}
      onValueChange={(v) =>
        onMove(
          v === TO_UNASSIGNED
            ? null
            : v === NEW
              ? { newName: newName ?? sku }
              : { productId: v },
        )
      }
    >
      <SelectTrigger
        className="h-7 w-auto gap-1 border-0 px-2 text-xs shadow-none"
        aria-label={`Move ${sku} to another product`}
      >
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {others.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name}
          </SelectItem>
        ))}
        <SelectItem value={NEW}>New product “{newName ?? sku}”</SelectItem>
        {allowUnassign && (
          <SelectItem value={TO_UNASSIGNED}>Unassigned</SelectItem>
        )}
      </SelectContent>
    </Select>
  );
}

function UnassignedPanel({
  skus,
  products,
  canEdit,
}: {
  skus: StoreSkuRow[];
  products: StoreProductRow[];
  canEdit: boolean;
}) {
  const { pending, run } = useRun();
  return (
    <>
      <SheetHeader className="border-b border-line pr-12">
        <SheetTitle>Unassigned SKUs</SheetTitle>
        <SheetDescription>
          SKUs no product holds yet. Their own cost still counts.
        </SheetDescription>
      </SheetHeader>
      <ul className="divide-y divide-line px-4 text-sm">
        {skus.map((s) => (
          <li
            key={s.sku}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono text-xs">{s.sku}</span>
              <span
                className="block truncate text-xs text-ink-2 tabular-nums"
                dir="auto"
              >
                {int(s.units30)} sold
                {s.sallaName && s.sallaName !== s.sku
                  ? ` · ${s.sallaName}`
                  : ""}
              </span>
            </span>
            <span className="w-20 text-right tabular-nums">
              {s.ownCost !== null ? (
                sarBare(s.ownCost)
              ) : (
                <span className="text-ink-2">No cost</span>
              )}
            </span>
            {canEdit && (
              <MoveSelect
                sku={s.sku}
                others={products}
                disabled={pending}
                newName={s.sallaName ?? s.sku}
                label="Add to…"
                allowUnassign={false}
                onMove={(to) =>
                  run(
                    () =>
                      safeAction(() => moveStoreSkus({ skus: [s.sku], to })),
                    "Couldn't add the SKU",
                  )
                }
              />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function NewProductSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { pending, run } = useRun();
  const [name, setName] = useState("");
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-[min(26rem,100vw)] gap-0 sm:max-w-none"
      >
        <SheetHeader className="border-b border-line pr-12">
          <SheetTitle>New product</SheetTitle>
          <SheetDescription>
            Then move its SKUs into it from their current product or from
            Unassigned.
          </SheetDescription>
        </SheetHeader>
        <form
          className="space-y-3 px-4 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => safeAction(() => createStoreProduct({ name, skus: [] })),
              "Couldn't create the product",
              () => {
                toast.success("Product created");
                setName("");
                onClose();
              },
            );
          }}
        >
          <Field label="Name" htmlFor="new-product-name">
            <Input
              id="new-product-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              dir="auto"
              placeholder="Ultra 3"
            />
          </Field>
          <SheetFooter className="flex-row justify-end gap-2 p-0">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={pending || !name.trim()}
              title={!name.trim() ? "Name the product first" : undefined}
            >
              Create
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/** Paste rows or upload the filled template → preview → apply. */
function BulkSheet({
  open,
  onClose,
  onTemplate,
}: {
  open: boolean;
  onClose: () => void;
  onTemplate: () => void;
}) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SheetPreview | null>(null);
  const [pending, start] = useTransition();

  const payload = (): FormData | { text: string } => {
    if (file) {
      const fd = new FormData();
      fd.append("file", file);
      return fd;
    }
    return { text };
  };
  const reset = () => {
    setText("");
    setFile(null);
    setPreview(null);
  };
  const doPreview = () =>
    start(async () => {
      const res = await safeAction(() => previewProductSheet(payload()));
      if (!("lines" in res))
        return toastActionFailure(res, "Couldn't read the rows");
      setPreview(res);
      if (!res.ok) toast.error(res.error ?? "Couldn't read the rows");
    });
  const doApply = () =>
    start(async () => {
      const res = await safeAction(() => applyProductSheet(payload()));
      if (!res.ok) return toastActionFailure(res, "Couldn't apply the sheet");
      toast.success(
        res.applied
          ? `Applied ${int(res.applied)} ${res.applied === 1 ? "change" : "changes"}`
          : "Nothing to change",
      );
      reset();
      onClose();
    });

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o && !pending) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-[min(40rem,100vw)] gap-0 overflow-y-auto sm:max-w-none"
      >
        <SheetHeader className="border-b border-line pr-12">
          <SheetTitle>Paste or upload products</SheetTitle>
          <SheetDescription>
            Columns: sku · salla_name · product · product_cost · sku_cost ·
            from. A blank cell changes nothing; a blank date means today.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onTemplate}
          >
            <Download className="size-3.5" />
            Download the template (every SKU, filled in)
          </Button>
          <Field
            label="Paste rows from Excel or Google Sheets"
            htmlFor="sheet-paste"
          >
            <Textarea
              id="sheet-paste"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setFile(null);
                setPreview(null);
              }}
              placeholder={
                "Urjwan-S005-Black\tساعة أرجوان ألترا 3\tUltra 3\t90\t\t2026-11-01"
              }
              className="min-h-32 font-mono text-xs"
              dir="auto"
              disabled={pending}
            />
          </Field>
          <div className="text-xs text-ink-2">
            or upload the filled template
          </div>
          <Dropzone
            file={file}
            onFile={(f) => {
              setFile(f);
              if (f) setText("");
              setPreview(null);
            }}
            disabled={pending}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={reset}
              disabled={pending}
            >
              Clear
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={doPreview}
              disabled={pending || (!file && !text.trim())}
              title={
                !file && !text.trim()
                  ? "Paste rows or choose a file first"
                  : undefined
              }
            >
              Preview
            </Button>
          </div>

          {preview?.ok && (
            <section
              aria-label="Preview"
              className="space-y-2 border-t border-line pt-3"
            >
              {preview.errors.length > 0 ? (
                <Callout tone="neg">
                  {int(preview.errors.length)}{" "}
                  {preview.errors.length === 1 ? "row needs" : "rows need"}{" "}
                  fixing before anything is saved.
                </Callout>
              ) : preview.lines.length === 0 ? (
                <p className="text-sm text-ink-2">
                  Nothing to change: every row matches what is saved.
                </p>
              ) : (
                <p className="text-sm tabular-nums">
                  {int(preview.lines.length)}{" "}
                  {preview.lines.length === 1 ? "change" : "changes"} from{" "}
                  {int(preview.rows)} rows
                </p>
              )}
              {preview.errors.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {preview.errors.slice(0, 50).map((e, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="font-mono text-xs text-neg">
                        {e.code}
                      </span>
                      <span dir="auto">{e.message}</span>
                    </li>
                  ))}
                </ul>
              )}
              {preview.errors.length === 0 && preview.lines.length > 0 && (
                <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">
                  {preview.lines.map((l, i) => (
                    <li key={i} dir="ltr" className="text-left tabular-nums">
                      {l.text}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  onClick={doApply}
                  disabled={pending || !preview.canApply}
                  title={!preview.canApply ? "Nothing to apply yet" : undefined}
                >
                  {pending ? "Applying…" : "Apply"}
                </Button>
              </div>
            </section>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
