"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Check, ChevronDown, ChevronRight, Download, Ellipsis, Loader2, Plus, Search, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Checkbox } from "@/components/ui/checkbox";
import { Chip } from "@/components/ui/chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { InfoTip } from "@/components/ui/info-tip";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { TABLE_FRAME, TABLE_HEADING } from "@/components/ui/table-columns-control";
import { Textarea } from "@/components/ui/textarea";
import { StoreHeading } from "@/components/store/store-card";
import { Dropzone } from "@/components/upload/dropzone";
import { CostUploadSheet } from "@/components/store/cost-upload-sheet";
import { int, sarBare, usd0 } from "@/lib/format";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { cn } from "@/lib/utils";
import {
  applyProductSheet,
  confirmStoreSkus,
  createStoreProduct,
  deleteStoreProductAction,
  mergeStoreProductsAction,
  moveStoreSkus,
  previewProductSheet,
  renameStoreProductAction,
  setStoreCosts,
  setStoreProductAdLinks,
  setStoreProductPlanProduct,
  type SheetPreview,
} from "@/app/actions/store-costs";
import type { AdSourceRow, StoreProductList, StoreProductRow, StoreSkuRow, WaitingCostRow } from "@/db/queries/store-costs";
import { productSheetCsv } from "@/store/product-sheet";
import { costFileCsv } from "@/store/cost-file";

/**
 * Store → Products (2026-12-04, user: "a good idea but a very bad interface"):
 * ONE editable grid. A product row carries its cost, typed straight into the
 * cell (Enter or leaving the cell saves; it applies to every order); its SKUs
 * open under it, each showing the product's cost greyed until it is given
 * its own. A column of costs pasted from a spreadsheet fills the cells below
 * the one pasted into and saves as one batch. Tick SKUs to move them; a
 * product's menu renames, merges or deletes it. Unassigned SKUs sit at the
 * bottom. The whole-sheet paste and the template live in the page menu.
 * Editing needs `config.store`; everyone else reads.
 */

/** A Pricing product; `storeProductId` = the Store product Pricing picked it from. */
type PlanProduct = { id: string; name: string; storeProductId: string | null };
type Show = "all" | "nocost" | "new" | "unassigned" | "waiting";
type Target = { productId: string } | { sku: string };
type MoveTo = { productId: string } | { newName: string } | null;

const NEW = "__new__";
const UNASSIGN = "__none__";

export function ProductCostsView({
  list,
  waiting,
  adSources,
  planProducts,
  today,
  canEdit,
}: {
  list: StoreProductList;
  /** Costs saved for SKUs nobody ordered yet (the cost file, 2026-12-28). */
  waiting: WaitingCostRow[];
  adSources: AdSourceRow[];
  /** The brand's Pricing products ("Plan product"); null when the viewer can't open Pricing. */
  planProducts: PlanProduct[] | null;
  today: string;
  canEdit: boolean;
}) {
  const [adsFor, setAdsFor] = useState<StoreProductRow | null>(null);
  const [query, setQuery] = useState("");
  const [picker, setShow] = useState<Show>("all");
  // The Waiting tab goes when its last cost applies or is removed.
  const show: Show = picker === "waiting" && waiting.length === 0 ? "all" : picker;
  const [costsOpen, setCostsOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [pending, start] = useTransition();

  const needle = query.trim().toLowerCase();
  const skuHit = (s: StoreSkuRow) => s.sku.toLowerCase().includes(needle) || (s.sallaName ?? "").toLowerCase().includes(needle);
  const products = useMemo(
    () =>
      list.products.filter((p) => {
        if (show === "unassigned" || show === "waiting") return false;
        if (show === "nocost" && p.uncostedSkus === 0) return false;
        if (show === "new" && p.newSkus === 0) return false;
        return !needle || p.name.toLowerCase().includes(needle) || p.skus.some(skuHit);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, show, needle],
  );
  const unassigned = useMemo(
    () => (show === "all" || show === "unassigned" || show === "nocost" ? list.unassigned.filter((s) => (show !== "nocost" || s.ownCost === null) && (!needle || skuHit(s))) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, show, needle],
  );
  const counts = {
    all: list.products.length,
    nocost: list.products.filter((p) => p.uncostedSkus > 0).length + list.unassigned.filter((s) => s.ownCost === null).length,
    new: list.products.reduce((s, p) => s + p.newSkus, 0),
    unassigned: list.unassigned.length,
  };

  // Searching for a SKU, or looking at new ones, opens the products holding them.
  const isOpen = (p: StoreProductRow) => expanded.has(p.id) || (needle !== "" && p.skus.some(skuHit)) || (show === "new" && p.newSkus > 0);
  const allOpen = products.length > 0 && products.every((p) => expanded.has(p.id));
  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // The cost cells in screen order: a pasted column fills down from the cell pasted into.
  const cellOrder: Target[] = [];
  for (const p of products) {
    cellOrder.push({ productId: p.id });
    if (isOpen(p)) for (const s of p.skus) cellOrder.push({ sku: s.sku });
  }
  for (const s of unassigned) cellOrder.push({ sku: s.sku });

  const saveCosts = (items: Array<{ target: Target; unitCost: string | null }>, done?: () => void) =>
    start(async () => {
      const res = await safeAction(() => setStoreCosts({ items }));
      if (!res.ok) return toastActionFailure(res, "Couldn't save the cost");
      if (items.length > 1) toast.success(`Saved ${int(items.length)} costs`);
      done?.();
    });

  const pasteColumn = (from: Target, values: string[]) => {
    const i = cellOrder.findIndex((t) => key(t) === key(from));
    const items = values.slice(0, Math.max(0, cellOrder.length - i)).flatMap((raw, k) => {
      const v = raw.replace(/,/g, "").replace(/\s*(sar|ر\.?س\.?)$/i, "").trim();
      return /^\d{1,9}(\.\d{1,2})?$/.test(v) ? [{ target: cellOrder[i + k]!, unitCost: v }] : [];
    });
    if (items.length === 0) return toast.error("Nothing to paste: copy a column of costs, like 84 or 84.50");
    saveCosts(items);
  };

  const move = (skus: string[], to: MoveTo) =>
    start(async () => {
      const res = await safeAction(() => moveStoreSkus({ skus, to }));
      if (!res.ok) return toastActionFailure(res, "Couldn't move the SKUs");
      setPicked(new Set());
    });
  const keep = (skus: string[]) =>
    start(async () => {
      const res = await safeAction(() => confirmStoreSkus({ skus }));
      if (!res.ok) toastActionFailure(res, "Couldn't keep it");
    });
  const pick = (sku: string, on: boolean) =>
    setPicked((s) => {
      const n = new Set(s);
      if (on) n.add(sku);
      else n.delete(sku);
      return n;
    });

  const downloadTemplate = () => {
    const out = [
      ...list.products.flatMap((p) => p.skus.map((s) => ({ sku: s.sku, sallaName: s.sallaName, product: p.name, productCost: p.currentCost, skuCost: s.ownCost }))),
      ...list.unassigned.map((s) => ({ sku: s.sku, sallaName: s.sallaName, product: null, productCost: null, skuCost: s.ownCost })),
    ];
    const blob = new Blob([productSheetCsv(out)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `products-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const waitingShown = waiting.filter((w) => !needle || w.sku.toLowerCase().includes(needle));
  // The cost file's own shape, filled in: every SKU with the cost in force for it today.
  const downloadCosts = () => {
    const out = [
      ...list.products.flatMap((p) => p.skus.map((s) => ({ sku: s.sku, cost: s.ownCost ?? p.currentCost }))),
      ...list.unassigned.map((s) => ({ sku: s.sku, cost: s.ownCost })),
      ...waiting.map((w) => ({ sku: w.sku, cost: w.unitCost })),
    ];
    const blob = new Blob([costFileCsv(out)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `costs-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  // A column pasted into a waiting cost fills the waiting costs below it.
  const pasteWaiting = (from: Target, values: string[]) => {
    const i = waitingShown.findIndex((w) => "sku" in from && w.sku === from.sku);
    if (i < 0) return;
    const items = values.slice(0, waitingShown.length - i).flatMap((raw, k) => {
      const v = raw.replace(/,/g, "").replace(/\s*(sar|ر\.?س\.?)$/i, "").trim();
      return /^\d{1,9}(\.\d{1,2})?$/.test(v) ? [{ target: { sku: waitingShown[i + k]!.sku }, unitCost: v }] : [];
    });
    if (items.length === 0) return toast.error("Nothing to paste: copy a column of costs, like 84 or 84.50");
    saveCosts(items);
  };

  const pickedList = [...picked];
  const empty = products.length === 0 && unassigned.length === 0;

  const heading = (
    <>
      <StoreHeading title="All products" />
      <div className="relative min-w-0 flex-1 basis-56 @3xl/main:max-w-xs">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-2" aria-hidden />
        <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search product or SKU"
            aria-label="Search product or SKU"
            className="h-8 pl-8 text-sm"
          />
      </div>
      <SegmentedControl
          ariaLabel="Which products"
          value={show}
          onChange={setShow}
          options={[
            { value: "all", label: `All ${counts.all}` },
            { value: "nocost", label: `No cost ${counts.nocost}` },
            ...(counts.new > 0 ? [{ value: "new" as const, label: `New ${counts.new}` }] : []),
            ...(counts.unassigned > 0 ? [{ value: "unassigned" as const, label: `Unassigned ${counts.unassigned}` }] : []),
            ...(waiting.length > 0 ? [{ value: "waiting" as const, label: `Waiting ${waiting.length}` }] : []),
          ]}
        />
      <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setExpanded(allOpen ? new Set() : new Set(products.map((p) => p.id)))}
          disabled={products.length === 0}
          className={cn(show === "waiting" && "hidden")}
        >
        {allOpen ? "Collapse all" : "Show SKUs"}
      </Button>
      <div className="ml-auto flex items-center gap-2">
        {canEdit && (
          <Button type="button" variant="outline" size="sm" onClick={() => setCostsOpen(true)}>
            <Upload className="size-3.5" />
            Upload costs
          </Button>
        )}
        {canEdit && (
          <Button type="button" size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" />
            New product
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="icon-sm" aria-label="More actions">
              <Ellipsis className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canEdit && (
              <DropdownMenuItem onSelect={() => setBulkOpen(true)}>
                <Upload className="size-3.5" />
                Paste or upload a sheet
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={downloadTemplate}>
              <Download className="size-3.5" />
              Download the sheet
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );

  return (
    <div className="space-y-3">
      {canEdit && pickedList.length > 0 && (
        <div
          className="sticky top-[var(--header)] z-10 flex flex-wrap items-center gap-2 rounded-lg bg-surface px-4 py-2 text-sm shadow-2"
          role="region"
          aria-label="Move the selected SKUs"
        >
          <span className="font-medium tabular-nums">
            {int(pickedList.length)} {pickedList.length === 1 ? "SKU" : "SKUs"} selected
          </span>
          <MoveMenu products={list.products} label="Move to…" disabled={pending} onMove={(to) => move(pickedList, to)} />
          <Button type="button" size="icon-sm" variant="ghost" className="ml-auto" onClick={() => setPicked(new Set())} aria-label="Deselect all">
            <X />
          </Button>
        </div>
      )}

      {show === "waiting" ? (
        <div className={cn(TABLE_FRAME, "isolate")}>
          <div className={TABLE_HEADING}>{heading}</div>
          {waitingShown.length === 0 ? (
            <EmptyState size="lg" title="Nothing matches" hint="Try another SKU." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-ink-2">
                    <th className="py-2 pr-3 pl-3 font-normal">
                      <span className="flex items-center gap-1.5">
                        SKU waiting for its first order
                        <InfoTip label="What a waiting cost is">
                          No order carries these SKUs yet. Each cost applies by itself when its SKU first sells, and then leaves this list.
                        </InfoTip>
                      </span>
                    </th>
                    <th className="w-32 py-2 pr-3 text-right font-normal">Unit cost (SAR)</th>
                    <th className="hidden w-28 py-2 pr-3 text-right font-normal @lg/main:table-cell">Saved</th>
                    <th className="w-10 py-2 pr-2" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {waitingShown.map((w) => (
                    <tr key={w.sku} className="border-b border-line">
                      <td className="py-1.5 pr-3 pl-3">
                        <bdi className="block truncate font-mono text-xs">{w.sku}</bdi>
                      </td>
                      <td className="py-1.5 pr-3 text-right">
                        <CostCell
                          target={{ sku: w.sku }}
                          value={w.unitCost}
                          label={`Waiting unit cost of ${w.sku}`}
                          warn={false}
                          canEdit={canEdit}
                          onSave={(v) => saveCosts([{ target: { sku: w.sku }, unitCost: v }])}
                          onPasteColumn={pasteWaiting}
                        />
                      </td>
                      <td className="hidden py-1.5 pr-3 text-right tabular-nums text-ink-2 @lg/main:table-cell">{w.since.slice(0, 10)}</td>
                      <td className="py-1.5 pr-2 text-right">
                        {canEdit && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            disabled={pending}
                            onClick={() => saveCosts([{ target: { sku: w.sku }, unitCost: null }], () => toast.success(`Removed the waiting cost of ${w.sku}`))}
                            aria-label={`Remove the waiting cost of ${w.sku}`}
                            title="Remove this waiting cost"
                          >
                            <X />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : empty ? (
        <div className={cn(TABLE_FRAME, "[&_[data-slot=empty-state]]:shadow-none")}>
          <div className={TABLE_HEADING}>{heading}</div>
          <EmptyState
          size="lg"
          title={needle || show !== "all" ? "Nothing matches" : "No products yet"}
          hint={
            needle || show !== "all"
              ? "Try another name, SKU or filter."
              : canEdit
                ? "Products appear here once Salla orders with products arrive. Costs can go in before that: each one waits for its SKU."
                : "Products appear here once Salla orders with products arrive."
          }
          action={
            canEdit && !needle && show === "all" ? (
              <Button type="button" size="sm" onClick={() => setCostsOpen(true)}>
                <Upload className="size-3.5" />
                Upload costs
              </Button>
            ) : undefined
          }
        />
        </div>
      ) : (
        <div className={cn(TABLE_FRAME, "isolate")}>
          <div className={TABLE_HEADING}>{heading}</div>
          <div className="overflow-x-auto">
            <table className="w-full table-fixed border-collapse text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-2">
                  <th className="w-8 py-2 pl-3 font-normal" aria-label="Open or select" />
                  <th className="py-2 pr-3 font-normal">Product · SKU</th>
                  <th className="w-32 py-2 pr-3 text-right font-normal">Unit cost (SAR)</th>
                  <th className="hidden w-44 py-2 pr-3 font-normal @lg/main:table-cell">Ads from</th>
                  {planProducts && <th className="hidden w-44 py-2 pr-3 font-normal @3xl/main:table-cell">Plan product</th>}
                  <th className="hidden w-24 py-2 pr-3 text-right font-normal @lg/main:table-cell">Sold 30d</th>
                  <th className="hidden w-32 py-2 pr-3 text-right font-normal @3xl/main:table-cell">Sales 30d</th>
                  <th className="w-10 py-2 pr-2" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {products.map((p) => {
                const open = isOpen(p);
                return (
                  <Fragment key={p.id}>
                    <tr className="border-b border-line bg-surface-2/40">
                      <td className="py-1.5 pl-3 align-middle">
                        <button
                          type="button"
                          onClick={() => toggle(p.id)}
                          aria-expanded={open}
                          aria-label={`${open ? "Hide" : "Show"} the SKUs of ${p.name}`}
                          className="grid size-6 place-items-center rounded-sm text-ink-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                        >
                          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                      </td>
                      <td className="py-1.5 pr-3">
                        <ProductName product={p} onOpen={() => toggle(p.id)} />
                      </td>
                      <td className="py-1.5 pr-3 text-right">
                        <CostCell
                          target={{ productId: p.id }}
                          value={p.currentCost}
                          label={`Unit cost of ${p.name}, every SKU`}
                          emptyText={p.uncostedSkus === 0 && p.skus.length > 0 ? "By SKU" : "Add cost"}
                          warn={p.uncostedSkus > 0}
                          canEdit={canEdit}
                          onSave={(v) => saveCosts([{ target: { productId: p.id }, unitCost: v }])}
                          onPasteColumn={pasteColumn}
                        />
                      </td>
                      <td className="hidden py-1.5 pr-3 @lg/main:table-cell">
                        <AdsFromCell product={p} canEdit={canEdit} onOpen={() => setAdsFor(p)} />
                      </td>
                      {planProducts && (
                        <td className="hidden py-1.5 pr-3 @3xl/main:table-cell">
                          <PlanProductSelect product={p} planProducts={planProducts} canEdit={canEdit} />
                        </td>
                      )}
                      <td className="hidden py-1.5 pr-3 text-right tabular-nums @lg/main:table-cell">{int(p.units30)}</td>
                      <td className="hidden py-1.5 pr-3 text-right tabular-nums @3xl/main:table-cell">{sarBare(p.salesBeforeVat30)}</td>
                      <td className="py-1.5 pr-2 text-right">
                        {canEdit && <ProductMenu product={p} products={list.products} planProducts={planProducts} onAds={() => setAdsFor(p)} />}
                      </td>
                    </tr>
                    {open &&
                      p.skus.map((s) => (
                        <SkuRow
                          key={s.sku}
                          sku={s}
                          inherited={p.currentCost}
                          canEdit={canEdit}
                          picked={picked.has(s.sku)}
                          onPick={(on) => pick(s.sku, on)}
                          onSave={(v) => saveCosts([{ target: { sku: s.sku }, unitCost: v }])}
                          onPasteColumn={pasteColumn}
                          onKeep={() => keep([s.sku])}
                          pending={pending}
                          hasPlanColumn={planProducts !== null}
                        />
                      ))}
                    {open && p.skus.length === 0 && (
                      <tr className="border-b border-line">
                        <td />
                        <td colSpan={2} className="py-2 pr-3 pl-6 text-xs text-ink-2">
                          No SKU yet. Tick SKUs elsewhere and move them here.
                        </td>
                        <RestCells hasPlanColumn={planProducts !== null} />
                      </tr>
                    )}
                  </Fragment>
                );
              })}
                {unassigned.length > 0 && (
                <>
                  <tr className="border-b border-line bg-warn/5">
                    <td />
                    <td colSpan={2} className="py-2 pr-3 text-warn">
                      Unassigned <span className="text-xs text-ink-2 tabular-nums">· {int(unassigned.length)} {unassigned.length === 1 ? "SKU" : "SKUs"}, tick them and move them to a product</span>
                    </td>
                    <RestCells hasPlanColumn={planProducts !== null} />
                  </tr>
                  {unassigned.map((s) => (
                    <SkuRow
                      key={s.sku}
                      sku={s}
                      inherited={null}
                      canEdit={canEdit}
                      picked={picked.has(s.sku)}
                      onPick={(on) => pick(s.sku, on)}
                      onSave={(v) => saveCosts([{ target: { sku: s.sku }, unitCost: v }])}
                      onPasteColumn={pasteColumn}
                      onKeep={() => undefined}
                      pending={pending}
                      hasPlanColumn={planProducts !== null}
                    />
                  ))}
                </>
              )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {canEdit && show !== "waiting" && (
        <p className="px-1 text-xs text-ink-2">
          Type a cost and press Enter. It applies to every order. Paste a column of costs from a spreadsheet into a cell to fill the cells below it.
        </p>
      )}

      {adsFor && <AdsSheet product={adsFor} sources={adSources} products={list.products} canEdit={canEdit} onClose={() => setAdsFor(null)} />}
      {canEdit && (
        <BulkSheet
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
          onTemplate={downloadTemplate}
          // A sheet whose only changes wait has changed nothing in the grid: show where they went.
          onSaved={({ applied, waiting: kept }) => kept > 0 && kept === applied && setShow("waiting")}
        />
      )}
      {canEdit && <NewProductSheet open={creating} onClose={() => setCreating(false)} />}
      {canEdit && (
        <CostUploadSheet
          open={costsOpen}
          onClose={() => setCostsOpen(false)}
          onDownload={downloadCosts}
          // A file that only waits has changed nothing in the grid: show where its costs went.
          onSaved={({ applied, waiting: kept }) => applied === 0 && kept > 0 && setShow("waiting")}
        />
      )}
    </div>
  );
}

/**
 * The columns after the cost on a row that is a sentence. One `colSpan` over
 * them all counted the columns hidden at this width too, and a fixed table
 * then drew them empty and squeezed the names.
 */
function RestCells({ hasPlanColumn }: { hasPlanColumn: boolean }) {
  return (
    <>
      <td className="hidden @lg/main:table-cell" />
      {hasPlanColumn && <td className="hidden @3xl/main:table-cell" />}
      <td className="hidden @lg/main:table-cell" />
      <td className="hidden @3xl/main:table-cell" />
      <td />
    </>
  );
}

const key = (t: Target) => ("productId" in t ? `p:${t.productId}` : `s:${t.sku}`);

/** A product's name: shows its SKU count and new SKUs; renamed from its menu. */
function ProductName({ product, onOpen }: { product: StoreProductRow; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="block min-w-0 max-w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-sm">
      <span className="block truncate font-medium text-ink" dir="auto">
        {product.name}
      </span>
      <span className="block truncate text-xs text-ink-2 tabular-nums">
        {product.skus.length === 1 ? <span className="font-mono">{product.skus[0]!.sku}</span> : `${int(product.skus.length)} SKUs`}
        {product.newSkus > 0 && <span className="text-warn"> · {int(product.newSkus)} new</span>}
      </span>
    </button>
  );
}

function SkuRow({
  sku,
  inherited,
  canEdit,
  picked,
  onPick,
  onSave,
  onPasteColumn,
  onKeep,
  pending,
  hasPlanColumn,
}: {
  sku: StoreSkuRow;
  inherited: number | null;
  canEdit: boolean;
  picked: boolean;
  onPick: (on: boolean) => void;
  onSave: (v: string | null) => void;
  onPasteColumn: (from: Target, values: string[]) => void;
  onKeep: () => void;
  pending: boolean;
  hasPlanColumn: boolean;
}) {
  return (
    <tr className={cn("border-b border-line", picked && "bg-brand/5")}>
      <td className="py-1.5 pl-3">
        {canEdit && <Checkbox checked={picked} onCheckedChange={(c) => onPick(c === true)} aria-label={`Select ${sku.sku}`} />}
      </td>
      <td className="py-1.5 pr-3 pl-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0">
            <span className="block truncate font-mono text-xs">{sku.sku}</span>
            {sku.sallaName && sku.sallaName !== sku.sku && (
              <span className="block truncate text-xs text-ink-2" dir="auto">
                {sku.sallaName}
              </span>
            )}
          </span>
          {sku.isNew && (
            <span className="flex shrink-0 items-center gap-1">
              <Chip tone="warn">New</Chip>
              {canEdit && (
                <Button type="button" variant="ghost" size="xs" disabled={pending} onClick={onKeep} aria-label={`Keep ${sku.sku} in this product`}>
                  Keep
                </Button>
              )}
            </span>
          )}
        </span>
      </td>
      <td className="py-1.5 pr-3 text-right">
        <CostCell
          target={{ sku: sku.sku }}
          value={sku.ownCost}
          inherited={inherited}
          label={`Own unit cost of ${sku.sku}`}
          warn={sku.ownCost === null && inherited === null}
          canEdit={canEdit}
          onSave={onSave}
          onPasteColumn={onPasteColumn}
        />
      </td>
      <td className="hidden @lg/main:table-cell" />
      {hasPlanColumn && <td className="hidden @3xl/main:table-cell" />}
      <td className="hidden py-1.5 pr-3 text-right tabular-nums text-ink-2 @lg/main:table-cell">{int(sku.units30)}</td>
      <td className="hidden py-1.5 pr-3 text-right tabular-nums text-ink-2 @3xl/main:table-cell">{sarBare(sku.salesBeforeVat30)}</td>
      <td />
    </tr>
  );
}

/**
 * A cost typed in place. Enter or leaving the cell saves; Escape reverts; an
 * emptied cell clears the cost (a SKU then uses its product's). Pasting
 * several lines fills this cell and the ones below it.
 */
function CostCell({
  target,
  value,
  inherited = null,
  emptyText = "Add cost",
  label,
  warn,
  canEdit,
  onSave,
  onPasteColumn,
}: {
  target: Target;
  value: number | null;
  inherited?: number | null;
  /** What an empty cell says when nothing is inherited. */
  emptyText?: string;
  label: string;
  warn: boolean;
  canEdit: boolean;
  onSave: (v: string | null) => void;
  onPasteColumn: (from: Target, values: string[]) => void;
}) {
  const shown = value === null ? "" : value.toFixed(2);
  const [draft, setDraft] = useState(shown);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const prev = useRef(shown);
  // A saved value coming back from the server resets the cell.
  useEffect(() => {
    if (prev.current !== shown) {
      prev.current = shown;
      setDraft(shown);
      setState((s) => (s === "saving" ? "saved" : s));
    }
  }, [shown]);
  useEffect(() => {
    if (state !== "saved") return;
    const t = setTimeout(() => setState("idle"), 1500);
    return () => clearTimeout(t);
  }, [state]);

  if (!canEdit) {
    return (
      <span className={cn("tabular-nums", value === null && "text-ink-2")}>
        {value !== null ? sarBare(value) : inherited !== null ? sarBare(inherited) : emptyText === "By SKU" ? emptyText : "—"}
      </span>
    );
  }
  const commit = () => {
    const v = draft.trim().replace(/,/g, "");
    if (v === shown || (v === "" && value === null)) return;
    if (v !== "" && !/^\d{1,9}(\.\d{1,2})?$/.test(v)) {
      toast.error("Enter a cost in SAR, like 84 or 84.50");
      setDraft(shown);
      return;
    }
    setState("saving");
    onSave(v === "" ? null : v);
  };
  return (
    <span className="relative inline-flex items-center pr-5">
      <Input
        value={draft}
        inputMode="decimal"
        aria-label={label}
        placeholder={inherited !== null ? inherited.toFixed(2) : emptyText}
        onChange={(e) => setDraft(e.target.value.replace(/[^0-9.,]/g, ""))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setDraft(shown);
            (e.target as HTMLInputElement).blur();
          }
        }}
        onBlur={commit}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text");
          const values = text.split(/\r?\n/).map((l) => l.split("\t")[0] ?? "").filter((l) => l.trim() !== "");
          if (values.length < 2) return;
          e.preventDefault();
          onPasteColumn(target, values);
        }}
        className={cn(
          "h-8 w-24 text-right text-sm tabular-nums placeholder:text-ink-3",
          warn && value === null && "border-warn placeholder:text-warn",
        )}
      />
      <span className="absolute right-0 grid size-4 place-items-center" aria-live="polite">
        {state === "saving" && <Loader2 className="size-3.5 animate-spin text-ink-2" aria-label="Saving" />}
        {state === "saved" && <Check className="size-3.5 text-ahead" aria-label="Saved" />}
      </span>
    </span>
  );
}

/** Move SKUs: to a product, to a new one, or back to Unassigned. */
function MoveMenu({ products, label, disabled, onMove }: { products: StoreProductRow[]; label: string; disabled: boolean; onMove: (to: MoveTo) => void }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  if (naming) {
    return (
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onMove({ newName: name.trim() });
          setNaming(false);
          setName("");
        }}
      >
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="New product name" aria-label="New product name" className="h-8 w-48 text-sm" dir="auto" />
        <Button type="submit" size="sm" disabled={disabled || !name.trim()} title={!name.trim() ? "Name the product first" : undefined}>
          Create and move
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(false)}>
          Cancel
        </Button>
      </form>
    );
  }
  return (
    <Select
      value=""
      disabled={disabled}
      onValueChange={(v) => {
        if (v === NEW) setNaming(true);
        else onMove(v === UNASSIGN ? null : { productId: v });
      }}
    >
      <SelectTrigger className="h-8 w-56 text-sm" aria-label="Move the selected SKUs to a product">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {products.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name}
          </SelectItem>
        ))}
        <SelectItem value={NEW}>New product…</SelectItem>
        <SelectItem value={UNASSIGN}>Unassigned</SelectItem>
      </SelectContent>
    </Select>
  );
}

/** A product's menu: rename, merge into another, delete when empty. */
function ProductMenu({
  product,
  products,
  planProducts,
  onAds,
}: {
  product: StoreProductRow;
  products: StoreProductRow[];
  planProducts: PlanProduct[] | null;
  onAds: () => void;
}) {
  const [, start] = useTransition();
  const [renaming, setRenaming] = useState(false);
  const run = <T extends { ok: boolean }>(call: () => Promise<T | Awaited<ReturnType<typeof safeAction>>>, failure: string, success: string) =>
    start(async () => {
      const res = await call();
      if (!res.ok) return toastActionFailure(res, failure);
      toast.success(success);
    });
  const others = products.filter((p) => p.id !== product.id);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${product.name}`}>
            <Ellipsis className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onAds}>Ads from…</DropdownMenuItem>
          {planProducts && planProducts.length > 0 && !planProducts.some((pp) => pp.storeProductId === product.id) && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Plan product</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                {[{ id: NO_PLAN, name: "None" }, ...planProducts].map((pp) => (
                  <DropdownMenuItem
                    key={pp.id}
                    onSelect={() =>
                      run(
                        () => safeAction(() => setStoreProductPlanProduct({ storeProductId: product.id, planProductId: pp.id === NO_PLAN ? null : pp.id })),
                        "Couldn't save",
                        "Saved",
                      )
                    }
                  >
                    {(product.planProductId ?? NO_PLAN) === pp.id ? "✓ " : ""}
                    {pp.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuItem onSelect={() => setRenaming(true)}>Rename</DropdownMenuItem>
          {others.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Merge into</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                {others.map((o) => (
                  <DropdownMenuItem
                    key={o.id}
                    onSelect={() => run(() => safeAction(() => mergeStoreProductsAction({ fromId: product.id, intoId: o.id })), "Couldn't merge", `Merged into ${o.name}`)}
                  >
                    {o.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {product.skus.length === 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-neg"
                onSelect={() => run(() => safeAction(() => deleteStoreProductAction({ id: product.id })), "Couldn't delete", "Product deleted")}
              >
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameSheet open={renaming} product={product} onClose={() => setRenaming(false)} />
    </>
  );
}

function RenameSheet({ open, product, onClose }: { open: boolean; product: StoreProductRow; onClose: () => void }) {
  const [name, setName] = useState(product.name);
  const [pending, start] = useTransition();
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-[min(26rem,100vw)] gap-0 sm:max-w-none">
        <SheetHeader className="border-b border-line pr-12">
          <SheetTitle>Rename</SheetTitle>
          <SheetDescription>
            <bdi className="font-medium text-ink">{product.name}</bdi>. The Library and Pricing show the new name too.
          </SheetDescription>
        </SheetHeader>
        <form
          className="space-y-3 px-4 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const res = await safeAction(() => renameStoreProductAction({ id: product.id, name }));
              if (!res.ok) return toastActionFailure(res, "Couldn't rename");
              toast.success("Renamed");
              onClose();
            });
          }}
        >
          <Field label="Name" htmlFor={`rename-${product.id}`}>
            <Input id={`rename-${product.id}`} value={name} onChange={(e) => setName(e.target.value)} dir="auto" autoFocus />
          </Field>
          <SheetFooter className="flex-row justify-end gap-2 p-0">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending || !name.trim()} title={!name.trim() ? "Name the product first" : undefined}>
              Rename
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/** The "Ads from" cell: the Library products whose spend this product carries. */
function AdsFromCell({ product, canEdit, onOpen }: { product: StoreProductRow; canEdit: boolean; onOpen: () => void }) {
  const names = product.adsFrom.map((a) => a.name);
  const label = names.length === 0 ? (canEdit ? "Link ads" : "—") : names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
  if (!canEdit) return <span className="block truncate text-xs text-ink-2">{label}</span>;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={names.join(", ") || undefined}
      aria-label={`Ads from for ${product.name}: ${names.length ? names.join(", ") : "none linked"}`}
      className={cn(
        "block max-w-full truncate rounded-sm text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
        names.length === 0 ? "text-brand hover:underline" : "text-ink hover:underline",
      )}
    >
      {label}
    </button>
  );
}

/** Pick the Library products whose ad spend belongs to a product. */
function AdsSheet({
  product,
  sources,
  products,
  canEdit,
  onClose,
}: {
  product: StoreProductRow;
  sources: AdSourceRow[];
  products: StoreProductRow[];
  canEdit: boolean;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(product.adsFrom.map((a) => a.id)));
  const [pending, start] = useTransition();
  const nameOf = new Map(products.map((p) => [p.id, p.name]));
  const save = () =>
    start(async () => {
      const res = await safeAction(() => setStoreProductAdLinks({ storeProductId: product.id, libraryProductIds: [...chosen] }));
      if (!res.ok) return toastActionFailure(res, "Couldn't save");
      toast.success("Saved");
      onClose();
    });
  return (
    <Sheet open onOpenChange={(o) => !o && !pending && onClose()}>
      <SheetContent side="right" className="w-[min(30rem,100vw)] gap-0 overflow-y-auto sm:max-w-none">
        <SheetHeader className="border-b border-line pr-12">
          <SheetTitle>Ads from</SheetTitle>
          <SheetDescription>
            Which Library products advertise <bdi className="font-medium text-ink">{product.name}</bdi>? One on several products is shared by their sales, or by percentages set under Ad costs.
          </SheetDescription>
        </SheetHeader>
        {sources.length === 0 ? (
          <p className="px-4 py-4 text-sm text-ink-2">No Library products yet. Pick them on Library → Products.</p>
        ) : (
          <ul className="divide-y divide-line px-4">
            {sources.map((src) => {
              const others = src.linkedTo.filter((id) => id !== product.id).map((id) => nameOf.get(id) ?? "another product");
              const on = chosen.has(src.id);
              // Its typed percentages no longer add up once its list changes.
              const resets = src.typed && on !== src.linkedTo.includes(product.id);
              return (
                <li key={src.id}>
                  <label className={cn("flex items-center gap-3 py-2.5", canEdit && "cursor-pointer")}>
                    <Checkbox
                      checked={on}
                      aria-label={src.name}
                      disabled={!canEdit || pending}
                      onCheckedChange={(c) =>
                        setChosen((s) => {
                          const n = new Set(s);
                          if (c === true) n.add(src.id);
                          else n.delete(src.id);
                          return n;
                        })
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm" dir="auto">
                        {src.name}
                        {src.archived && <span className="text-ink-2"> · archived</span>}
                      </span>
                      {others.length > 0 && (
                        <span className="block truncate text-xs text-ink-2">
                          Also on{" "}
                          {others.map((n, i) => (
                            <Fragment key={i}>
                              {i > 0 && ", "}
                              <bdi>{n}</bdi>
                            </Fragment>
                          ))}
                          {on ? (src.typed && !resets ? " · shared by percentage" : " · shared by sales") : ""}
                        </span>
                      )}
                      {resets && <span className="block text-xs text-warn">Its percentages are cleared; set them again under Ad costs.</span>}
                    </span>
                    <span className="shrink-0 text-xs text-ink-2 tabular-nums">{usd0(src.spend30Usd)} · 30d</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {canEdit && (
          <SheetFooter className="flex-row justify-end gap-2 border-t border-line px-4 py-3">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={save} disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}

const NO_PLAN = "__none__";

/** "Plan product": the Pricing product this product counts toward in the plan. */
function PlanProductSelect({ product, planProducts, canEdit }: { product: StoreProductRow; planProducts: PlanProduct[]; canEdit: boolean }) {
  const [pending, start] = useTransition();
  // Picked in Pricing itself: that is the answer, and Pricing is where it changes.
  const picked = planProducts.find((p) => p.storeProductId === product.id);
  if (picked) {
    return (
      <span className="block truncate text-xs text-ink-2" title="Picked in Pricing" dir="auto">
        {picked.name}
      </span>
    );
  }
  const current = product.planProductId && planProducts.some((p) => p.id === product.planProductId) ? product.planProductId : NO_PLAN;
  if (!canEdit) {
    return <span className="block truncate text-xs text-ink-2">{planProducts.find((p) => p.id === current)?.name ?? "—"}</span>;
  }
  return (
    <Select
      value={current}
      disabled={pending}
      onValueChange={(v) =>
        start(async () => {
          const res = await safeAction(() => setStoreProductPlanProduct({ storeProductId: product.id, planProductId: v === NO_PLAN ? null : v }));
          if (!res.ok) toastActionFailure(res, "Couldn't save");
        })
      }
    >
      <SelectTrigger className="h-8 w-full text-xs" aria-label={`Plan product for ${product.name}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_PLAN}>{planProducts.length === 0 ? "No Pricing products yet" : "None"}</SelectItem>
        {planProducts.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function NewProductSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-[min(26rem,100vw)] gap-0 sm:max-w-none">
        <SheetHeader className="border-b border-line pr-12">
          <SheetTitle>New product</SheetTitle>
          <SheetDescription>Then tick its SKUs in the list and move them into it.</SheetDescription>
        </SheetHeader>
        <form
          className="space-y-3 px-4 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const res = await safeAction(() => createStoreProduct({ name, skus: [] }));
              if (!res.ok) return toastActionFailure(res, "Couldn't create the product");
              toast.success("Product created");
              setName("");
              onClose();
            });
          }}
        >
          <Field label="Name" htmlFor="new-product-name">
            <Input id="new-product-name" value={name} onChange={(e) => setName(e.target.value)} dir="auto" placeholder="Ultra 3" autoFocus />
          </Field>
          <SheetFooter className="flex-row justify-end gap-2 p-0">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending || !name.trim()} title={!name.trim() ? "Name the product first" : undefined}>
              Create
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/** A whole sheet — products and costs for many SKUs — pasted or uploaded → preview → apply. */
function BulkSheet({
  open,
  onClose,
  onTemplate,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onTemplate: () => void;
  onSaved: (saved: { applied: number; waiting: number }) => void;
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
      if (!("lines" in res)) return toastActionFailure(res, "Couldn't read the rows");
      setPreview(res);
      if (!res.ok) toast.error(res.error ?? "Couldn't read the rows");
    });
  const doApply = () =>
    start(async () => {
      const res = await safeAction(() => applyProductSheet(payload()));
      if (!res.ok) return toastActionFailure(res, "Couldn't apply the sheet");
      const kept = res.waiting ?? 0;
      toast.success(
        res.applied ? `Applied ${int(res.applied)} ${res.applied === 1 ? "change" : "changes"}${kept > 0 ? ` · ${int(kept)} waiting` : ""}` : "Nothing to change",
      );
      onSaved({ applied: res.applied ?? 0, waiting: kept });
      reset();
      onClose();
    });

  return (
    <Sheet open={open} onOpenChange={(o) => !o && !pending && onClose()}>
      <SheetContent side="right" className="w-[min(40rem,100vw)] gap-0 overflow-y-auto sm:max-w-none">
        <SheetHeader className="border-b border-line pr-12">
          <SheetTitle>Paste or upload a sheet</SheetTitle>
          <SheetDescription>
            Columns: sku · salla_name · product · product_cost · sku_cost, or just sku · cost. A blank cell changes nothing.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4 py-4">
          <Button type="button" variant="outline" size="sm" onClick={onTemplate}>
            <Download className="size-3.5" />
            Download the sheet (every SKU, filled in)
          </Button>
          <Field label="Paste rows from Excel or Google Sheets" htmlFor="sheet-paste">
            <Textarea
              id="sheet-paste"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setFile(null);
                setPreview(null);
              }}
              placeholder={"Urjwan-S005-Black\tساعة أرجوان ألترا 3\tUltra 3\t90\t"}
              className="min-h-32 font-mono text-xs"
              disabled={pending}
            />
          </Field>
          <div className="text-xs text-ink-2">or upload the filled sheet</div>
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
            <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={pending}>
              Clear
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={doPreview}
              disabled={pending || (!file && !text.trim())}
              title={!file && !text.trim() ? "Paste rows or choose a file first" : undefined}
            >
              Preview
            </Button>
          </div>

          {preview?.ok && (
            <section aria-label="Preview" className="space-y-2 border-t border-line pt-3">
              {preview.errors.length > 0 ? (
                <Callout tone="neg">
                  {int(preview.errors.length)} {preview.errors.length === 1 ? "row needs" : "rows need"} fixing before anything is saved.
                </Callout>
              ) : preview.lines.length === 0 ? (
                <p className="text-sm text-ink-2">{preview.warnings.length > 0 ? "Nothing to change." : "Nothing to change: every row matches what is saved."}</p>
              ) : (
                <p className="text-sm tabular-nums">
                  {int(preview.lines.length)} {preview.lines.length === 1 ? "change" : "changes"} from {int(preview.rows)} rows
                </p>
              )}
              {preview.errors.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {preview.errors.slice(0, 50).map((e, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="font-mono text-xs text-neg">{e.code}</span>
                      <span dir="auto">{e.message}</span>
                    </li>
                  ))}
                </ul>
              )}
              {preview.warnings.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {preview.warnings.slice(0, 50).map((w, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="font-mono text-xs text-warn">{w.code}</span>
                      <span dir="auto">{w.message}</span>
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
                <Button type="button" size="sm" onClick={doApply} disabled={pending || !preview.canApply} title={!preview.canApply ? "Nothing to apply yet" : undefined}>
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
