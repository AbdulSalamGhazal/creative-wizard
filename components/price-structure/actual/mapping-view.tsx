"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Checkbox } from "@/components/ui/checkbox";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { useNavTransition } from "@/lib/nav-progress";
import { saveMappings } from "@/app/actions/price-structure-actual";
import type { MappingChange } from "@/validators/price-structure";
import type { AdSpendFact, ActualMappings } from "@/price-structure/actual/facts";
import { KEY_SEP } from "@/price-structure/actual/facts";
import { offerMatcher, type OfferSource } from "@/price-structure/actual/offer-match";
import type { Product, Settings } from "@/price-structure/engine/types";
import { mechanicText } from "@/price-structure/engine/mechanics";
import { int0, money0, pct1, usd0 } from "@/price-structure/format";
import { productColor } from "../palette";
import { SectionCard } from "../section-card";
import { useVersion } from "../version-provider";
import { VersionBar } from "../version-bar";

interface PricePoint {
  quantity: number;
  price: number;
  lines: number;
}
interface Sku {
  productKey: string;
  sku: string | null;
  name: string | null;
  units: number;
  prices: PricePoint[];
}

const NONE = "__none__";
type Show = "all" | "unmapped" | "offers" | "mapped";
type SkuSort = "name" | "units" | "sku";

const collator = new Intl.Collator(["ar", "en"], { numeric: true, sensitivity: "base" });

/**
 * Pricing · Actual → SKU mapping (2026-11-27; easier 2026-12-01). Per BRAND:
 * which Pricing product each Salla SKU sells, which offer each of its PRICE
 * POINTS is (matched by the price paid unless the user picks one), and which
 * Pricing product each Library product's ad spend belongs to. Search, sort,
 * and select many to map them in one go; every save goes through
 * `saveMappings`, whose response re-renders the page (one render per action).
 * A viewer sees every control disabled.
 */
export function MappingView({
  skus,
  adProducts,
  adSpend,
  mappings,
  windowDays,
}: {
  skus: Sku[];
  adProducts: Array<{ id: string; name: string; status: string }>;
  adSpend: AdSpendFact[];
  mappings: ActualMappings;
  windowDays: number;
}) {
  const { open, access } = useVersion();
  const v = useSearchParams().get("v");
  const q = v ? `?v=${encodeURIComponent(v)}` : "";
  const products = useMemo(() => open?.data.products ?? [], [open]);
  const settings = open?.data.settings ?? null;
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Pricing"
        title="SKU mapping"
        backLink={{ href: `/price-structure/actual${q}`, label: "Actual" }}
        info="One mapping for the brand, whichever version is open. A SKU points to a Pricing product. Its orders are grouped by the price paid per order (incl. VAT, after coupons), and each price goes to the product's offer with that price, within 1%, unless you pick one. Anything not mapped still counts in every total."
        rightSlot={<VersionBar />}
      />
      {products.length === 0 && (
        <Callout tone="info" size="md">
          This version has no products yet. Add them on Products &amp; offers, then map the SKUs here.
        </Callout>
      )}
      <fieldset disabled={!access.edit} className="min-w-0 space-y-4">
        {settings && <SkuSection skus={skus} mappings={mappings} products={products} byId={byId} settings={settings} windowDays={windowDays} />}
        <AdsSection adProducts={adProducts} adSpend={adSpend} mappings={mappings} products={products} byId={byId} windowDays={windowDays} />
      </fieldset>
    </div>
  );
}

// ── Saving ────────────────────────────────────────────────────────────────

function useSave() {
  const [pending, start] = useNavTransition();
  return {
    pending,
    save(batch: MappingChange[], onDone?: () => void) {
      if (batch.length === 0) return;
      start(async () => {
        const res = await safeAction(() => saveMappings(batch));
        if (!res.ok) toastActionFailure(res, "Couldn't save the mapping");
        else onDone?.();
      });
    },
  };
}

function useSelection() {
  const [sel, setSel] = useState<ReadonlySet<string>>(new Set());
  return {
    sel,
    toggle: (k: string, on: boolean) =>
      setSel((s) => {
        const n = new Set(s);
        if (on) n.add(k);
        else n.delete(k);
        return n;
      }),
    setAll: (keys: readonly string[], on: boolean) =>
      setSel((s) => {
        const n = new Set(s);
        for (const k of keys) {
          if (on) n.add(k);
          else n.delete(k);
        }
        return n;
      }),
    clear: () => setSel(new Set()),
  };
}

// ── Salla SKUs ────────────────────────────────────────────────────────────

interface SkuRowModel extends Sku {
  psId: string | null;
  product: Product | undefined;
  points: Array<PricePoint & { offerId: string | null; source: OfferSource }>;
  /** Quantity-wide offer choices saved before price matching (2026-12-01). */
  legacy: Array<{ quantity: number; offerId: string }>;
  needsOffer: boolean;
}

function SkuSection({
  skus,
  mappings,
  products,
  byId,
  settings,
  windowDays,
}: {
  skus: Sku[];
  mappings: ActualMappings;
  products: readonly Product[];
  byId: Map<string, Product>;
  settings: Settings;
  windowDays: number;
}) {
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<SkuSort>("name");
  const [query, setQuery] = useState("");
  const selection = useSelection();
  const { pending, save } = useSave();

  const rows = useMemo<SkuRowModel[]>(() => {
    const matcher = offerMatcher(settings, mappings);
    // Every SKU the window sold, plus any already mapped that it didn't.
    const seen = new Set(skus.map((s) => s.productKey));
    const extra: Sku[] = Object.keys(mappings.skuProduct)
      .filter((k) => !seen.has(k))
      .map((k) => ({ productKey: k, sku: k, name: null, units: 0, prices: [] }));
    return [...skus, ...extra].map((s) => {
      const psId = mappings.skuProduct[s.productKey] ?? null;
      const product = psId ? byId.get(psId) : undefined;
      const points = s.prices.map((p) => ({
        ...p,
        ...(product ? matcher.match(product, s.productKey, p.quantity, p.price) : { offerId: null, source: "none" as const }),
      }));
      return {
        ...s,
        psId,
        product,
        points,
        legacy: legacyOffers(mappings, s.productKey),
        needsOffer: !!product && points.some((p) => p.offerId === null),
      };
    });
  }, [skus, mappings, byId, settings]);

  const counts = {
    all: rows.length,
    unmapped: rows.filter((r) => !r.product).length,
    offers: rows.filter((r) => r.needsOffer).length,
    mapped: rows.filter((r) => !!r.product).length,
  };
  const needle = query.trim().toLowerCase();
  const visible = rows
    .filter((r) =>
      show === "unmapped" ? !r.product : show === "offers" ? r.needsOffer : show === "mapped" ? !!r.product : true,
    )
    .filter(
      (r) =>
        !needle ||
        (r.name ?? "").toLowerCase().includes(needle) ||
        (r.sku ?? r.productKey).toLowerCase().includes(needle),
    )
    .sort((a, b) =>
      sort === "units"
        ? b.units - a.units || collator.compare(label(a), label(b))
        : sort === "sku"
          ? collator.compare(a.sku ?? a.productKey, b.sku ?? b.productKey)
          : collator.compare(label(a), label(b)) || collator.compare(a.sku ?? a.productKey, b.sku ?? b.productKey),
    );
  const visibleKeys = visible.map((r) => r.productKey);
  const picked = visibleKeys.filter((k) => selection.sel.has(k));

  return (
    <SectionCard
      title="Salla SKUs"
      subtitle={`Sold in the last ${windowDays} days`}
      actions={
        <SegmentedControl
          ariaLabel="Which SKUs"
          value={show}
          onChange={(s) => {
            setShow(s);
            selection.clear();
          }}
          options={[
            { value: "all", label: `All ${counts.all}` },
            { value: "unmapped", label: `Not mapped ${counts.unmapped}` },
            { value: "offers", label: `Needs an offer ${counts.offers}` },
            { value: "mapped", label: `Mapped ${counts.mapped}` },
          ]}
        />
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={query} onChange={setQuery} placeholder="Search name or SKU" />
          <Select value={sort} onValueChange={(s) => setSort(s as SkuSort)}>
            <SelectTrigger className="h-8 w-40 text-sm" aria-label="Sort SKUs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="name">Name, A to Z</SelectItem>
              <SelectItem value="units">Units sold</SelectItem>
              <SelectItem value="sku">SKU</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {picked.length > 0 && (
          <BulkBar
            count={picked.length}
            products={products}
            pending={pending}
            onApply={(psProductId) =>
              save(
                picked.map((productKey) => ({ what: "sku", productKey, psProductId })),
                selection.clear,
              )
            }
            onCancel={selection.clear}
          />
        )}

        {visible.length === 0 ? (
          <p className="text-sm text-ink-2">
            {needle
              ? `No SKU matches “${query.trim()}”.`
              : show === "unmapped"
                ? "Every SKU is mapped."
                : show === "offers"
                  ? "Every price has an offer."
                  : show === "mapped"
                    ? "No SKU is mapped yet."
                    : `No SKU sold in the last ${windowDays} days.`}
          </p>
        ) : (
          <div>
            <SelectAllRow keys={visibleKeys} picked={picked.length} setAll={selection.setAll} noun="SKUs" />
            <ul className="divide-y divide-line">
              {visible.map((s) => (
                <SkuItem
                  key={s.productKey}
                  row={s}
                  products={products}
                  byId={byId}
                  settings={settings}
                  mappings={mappings}
                  checked={selection.sel.has(s.productKey)}
                  onCheck={(on) => selection.toggle(s.productKey, on)}
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </SectionCard>
  );
}

const label = (r: { name: string | null; productKey: string }) => r.name ?? r.productKey;

function legacyOffers(m: ActualMappings, key: string): Array<{ quantity: number; offerId: string }> {
  const prefix = `${key}${KEY_SEP}`;
  const out: Array<{ quantity: number; offerId: string }> = [];
  for (const [k, offerId] of Object.entries(m.skuOffer)) {
    if (!k.startsWith(prefix)) continue;
    const [qty, price] = k.slice(prefix.length).split(KEY_SEP);
    if (price === "" && qty) out.push({ quantity: Number(qty), offerId });
  }
  return out.sort((a, b) => a.quantity - b.quantity);
}

function SkuItem({
  row,
  products,
  byId,
  settings,
  mappings,
  checked,
  onCheck,
}: {
  row: SkuRowModel;
  products: readonly Product[];
  byId: Map<string, Product>;
  settings: Settings;
  mappings: ActualMappings;
  checked: boolean;
  onCheck: (on: boolean) => void;
}) {
  const ref = row.sku ?? row.productKey;
  return (
    <li className="flex gap-3 py-2.5">
      <Checkbox className="mt-1" checked={checked} onCheckedChange={(c) => onCheck(c === true)} aria-label={`Select ${ref}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-2 @3xl/main:flex-row @3xl/main:items-start @3xl/main:gap-4">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm" dir="auto">
            {row.name ?? row.productKey}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
            <span className="truncate font-mono">{ref}</span>
            <span className="tabular-nums">{int0(row.units)} units</span>
            {!row.product && <Chip tone={row.psId ? "warn" : "neutral"}>{row.psId ? "Not in this version" : "Not mapped"}</Chip>}
            {row.needsOffer && <Chip tone="warn">Needs an offer</Chip>}
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5 @3xl/main:w-[30rem]">
          <ProductSelect
            label={`Pricing product for ${ref}`}
            products={products}
            current={row.psId}
            byId={byId}
            change={(psProductId) => ({ what: "sku", productKey: row.productKey, psProductId })}
          />
          {row.product &&
            row.legacy.map((l) => (
              <LegacyOffer key={l.quantity} productKey={row.productKey} quantity={l.quantity} product={row.product!} offerId={l.offerId} />
            ))}
          {row.product &&
            row.points.map((p) => (
              <PricePointSelect
                key={`${p.quantity}${KEY_SEP}${p.price}`}
                productKey={row.productKey}
                point={p}
                product={row.product!}
                settings={settings}
                mappings={mappings}
              />
            ))}
        </div>
      </div>
    </li>
  );
}

function offerLabel(name: string, mechanic: Parameters<typeof mechanicText>[0]): string {
  const m = mechanicText(mechanic);
  return name === m ? name : `${name} · ${m}`;
}

/**
 * One price point: "×1 · 284.05 −5% · 64" and its offer. The select's first
 * option is the automatic match (choosing it clears the user's choice).
 */
function PricePointSelect({
  productKey,
  point,
  product,
  settings,
  mappings,
}: {
  productKey: string;
  point: PricePoint & { offerId: string | null; source: OfferSource };
  product: Product;
  settings: Settings;
  mappings: ActualMappings;
}) {
  const { pending, save } = useSave();
  const matcher = useMemo(() => offerMatcher(settings, { ...mappings, skuOffer: {} }), [settings, mappings]);
  const auto = matcher.match(product, productKey, point.quantity, point.price);
  const autoOffer = auto.offerId ? product.offers.find((o) => o.id === auto.offerId) : undefined;
  const list = point.quantity * product.price * (settings.pricesIncludeVat ? 1 : 1 + settings.vatRate);
  const off = list > 0 ? 1 - point.price / list : null;
  const value = point.source === "manual" && point.offerId ? point.offerId : NONE;
  const unmatched = point.offerId === null;
  return (
    <div className="flex flex-col gap-1 @lg/main:flex-row @lg/main:items-center @lg/main:gap-2">
      <span className="shrink-0 text-xs text-ink-2 tabular-nums @lg/main:w-40">
        ×{point.quantity} at {money0(point.price)}
        <span className="sr-only"> SAR</span>
        {off !== null && Math.abs(off) >= 0.005 ? ` ${off > 0 ? "−" : "+"}${pct1(Math.abs(off))}` : ""} · {int0(point.lines)}{" "}
        {point.lines === 1 ? "order" : "orders"}
      </span>
      <Select
        value={value}
        onValueChange={(v) =>
          save([{ what: "offer", productKey, quantity: point.quantity, price: point.price, psOfferId: v === NONE ? null : v }])
        }
        disabled={pending}
      >
        <SelectTrigger
          className={unmatched ? "h-8 w-full min-w-0 flex-1 border-warn text-sm" : "h-8 w-full min-w-0 flex-1 text-sm"}
          aria-label={`Offer for ${productKey} × ${point.quantity} at ${money0(point.price)} SAR`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{autoOffer ? `By price: ${autoOffer.name}` : "No offer matches the price"}</SelectItem>
          {product.offers.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {offerLabel(o.name, o.mechanic)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** A quantity-wide choice saved before price matching: it still wins, so it shows, with Reset. */
function LegacyOffer({ productKey, quantity, product, offerId }: { productKey: string; quantity: number; product: Product; offerId: string }) {
  const { pending, save } = useSave();
  const offer = product.offers.find((o) => o.id === offerId);
  return (
    <div className="flex items-center gap-2 text-xs text-ink-2">
      <span className="min-w-0 flex-1 truncate">
        ×{quantity} at any price → {offer?.name ?? "an offer this version lacks"}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={pending}
        onClick={() => save([{ what: "offer", productKey, quantity, price: null, psOfferId: null }])}
      >
        Match by price
      </Button>
    </div>
  );
}

// ── Ad spend by Library product ──────────────────────────────────────────

type AdSort = "spend" | "name";

function AdsSection({
  adProducts,
  adSpend,
  mappings,
  products,
  byId,
  windowDays,
}: {
  adProducts: Array<{ id: string; name: string; status: string }>;
  adSpend: AdSpendFact[];
  mappings: ActualMappings;
  products: readonly Product[];
  byId: Map<string, Product>;
  windowDays: number;
}) {
  const [sort, setSort] = useState<AdSort>("spend");
  const [query, setQuery] = useState("");
  const selection = useSelection();
  const { pending, save } = useSave();
  const spendBy = new Map(adSpend.map((a) => [a.productId, a.spendUsd]));
  const needle = query.trim().toLowerCase();
  const ads = adProducts
    .filter((a) => !needle || a.name.toLowerCase().includes(needle))
    .sort((a, b) =>
      sort === "name"
        ? collator.compare(a.name, b.name)
        : (spendBy.get(b.id) ?? 0) - (spendBy.get(a.id) ?? 0) || collator.compare(a.name, b.name),
    );
  const keys = ads.map((a) => a.id);
  const picked = keys.filter((k) => selection.sel.has(k));

  return (
    <SectionCard
      title="Ad spend by Library product"
      subtitle={`Spend over the last ${windowDays} days`}
      info="Ad spend follows each creative's Library product. Point every Library product that advertises a Pricing product at it; spend left unmapped stays its own row on Actual."
    >
      {adProducts.length === 0 ? (
        <p className="text-sm text-ink-2">No Library products yet.</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox value={query} onChange={setQuery} placeholder="Search Library products" />
            <Select value={sort} onValueChange={(s) => setSort(s as AdSort)}>
              <SelectTrigger className="h-8 w-40 text-sm" aria-label="Sort Library products">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="spend">Spend</SelectItem>
                <SelectItem value="name">Name, A to Z</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {picked.length > 0 && (
            <BulkBar
              count={picked.length}
              products={products}
              pending={pending}
              onApply={(psProductId) =>
                save(
                  picked.map((productId) => ({ what: "ads", productId, psProductId })),
                  selection.clear,
                )
              }
              onCancel={selection.clear}
            />
          )}
          {ads.length === 0 ? (
            <p className="text-sm text-ink-2">No Library product matches “{query.trim()}”.</p>
          ) : (
            <div>
              <SelectAllRow keys={keys} picked={picked.length} setAll={selection.setAll} noun="Library products" />
              <ul className="divide-y divide-line">
                {ads.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 py-2.5">
                    <Checkbox
                      checked={selection.sel.has(a.id)}
                      onCheckedChange={(c) => selection.toggle(a.id, c === true)}
                      aria-label={`Select ${a.name}`}
                    />
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm" dir="auto">
                          {a.name}
                        </div>
                        <div className="text-xs text-ink-2 tabular-nums">
                          {usd0(spendBy.get(a.id) ?? 0)}
                          {a.status !== "active" ? " · archived" : ""}
                        </div>
                      </div>
                      <div className="w-full @3xl/main:w-[30rem]">
                        <ProductSelect
                          label={`Pricing product for ads of ${a.name}`}
                          products={products}
                          current={mappings.adProduct[a.id] ?? null}
                          byId={byId}
                          change={(psProductId) => ({ what: "ads", productId: a.id, psProductId })}
                        />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}

// ── Shared pieces ────────────────────────────────────────────────────────

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-0 flex-1 basis-48">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-2" aria-hidden />
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 pl-8 text-sm"
      />
    </div>
  );
}

function SelectAllRow({
  keys,
  picked,
  setAll,
  noun,
}: {
  keys: readonly string[];
  picked: number;
  setAll: (keys: readonly string[], on: boolean) => void;
  noun: string;
}) {
  const all = picked > 0 && picked === keys.length;
  return (
    <label className="flex items-center gap-3 border-b border-line pb-2 text-xs text-ink-2">
      <Checkbox
        checked={all ? true : picked > 0 ? "indeterminate" : false}
        onCheckedChange={() => setAll(keys, !all)}
        aria-label={all ? `Deselect all ${noun} shown` : `Select all ${noun} shown`}
      />
      <span className="tabular-nums">{picked > 0 ? `${picked} of ${keys.length} selected` : `Select all ${keys.length}`}</span>
    </label>
  );
}

/** The bar that maps every selected row in one go. */
function BulkBar({
  count,
  products,
  pending,
  onApply,
  onCancel,
}: {
  count: number;
  products: readonly Product[];
  pending: boolean;
  onApply: (psProductId: string | null) => void;
  onCancel: () => void;
}) {
  // Choosing a product applies it: the mapping is one click to undo.
  return (
    // Sticky: a long list keeps its bar in reach while rows are ticked further down.
    <div
      className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-md border border-brand/40 bg-surface px-3 py-2 text-sm shadow-sm"
      role="region"
      aria-label="Map the selected rows"
    >
      <span className="font-medium tabular-nums">{count} selected</span>
      <Select value="" onValueChange={(id) => onApply(id)} disabled={pending}>
        <SelectTrigger className="h-8 w-56 text-sm" aria-label="Map the selected rows to a Pricing product">
          <SelectValue placeholder="Map to…" />
        </SelectTrigger>
        <SelectContent>
          {products.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              <span className="flex items-center gap-2">
                <span className="size-2 shrink-0 rounded-full" style={{ background: productColor(p.colorSlot) }} aria-hidden />
                {p.name}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => onApply(null)}>
        Clear mapping
      </Button>
      <Button type="button" size="icon-sm" variant="ghost" className="ml-auto" onClick={onCancel} aria-label="Deselect all">
        <X />
      </Button>
    </div>
  );
}

function ProductSelect({
  label,
  products,
  current,
  byId,
  change,
}: {
  label: string;
  products: readonly Product[];
  current: string | null;
  byId: Map<string, Product>;
  change: (psProductId: string | null) => MappingChange;
}) {
  const { pending, save } = useSave();
  const known = current !== null && byId.has(current);
  return (
    <Select value={known ? current! : NONE} onValueChange={(v) => save([change(v === NONE ? null : v)])} disabled={pending}>
      <SelectTrigger className="h-8 w-full text-sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{current && !known ? "Not in this version" : "Not mapped"}</SelectItem>
        {products.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            <span className="flex items-center gap-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: productColor(p.colorSlot) }} aria-hidden />
              {p.name}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
