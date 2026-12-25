"use client";

import { useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { currentAppPathname, usePathname } from "@/lib/brand-nav";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { shallowHref } from "@/lib/shallow-url";
import { newId } from "@/price-structure/engine/ids";
import { evaluateAll } from "@/price-structure/engine/all-offers";
import { isMetricKey, METRICS } from "@/price-structure/engine/metrics";
import { newProduct, nextColorSlot } from "@/price-structure/engine/sample";
import { dropFromPlan } from "@/price-structure/engine/shares";
import { METRIC_KEYS, orderKey, type MetricKey, type Offer, type Product, type VersionData } from "@/price-structure/engine/types";
import { deepEqual } from "../merge";
import { PsPageHeader } from "../ps-page-header";
import { StoreProductPicker } from "@/components/store/store-product-picker";
import { productColor } from "../palette";
import { RiyalBars, type RiyalRow } from "../riyal-bars";
import { SectionCard } from "../section-card";
import { CompareSetupsButton } from "../version-bar";
import { useVersion } from "../version-provider";
import { useViewPref } from "../view-prefs";
import { CompareOffersChart } from "./compare-offers-chart";
import { HowCalculated } from "./how-calculated";
import { LabBodySkeleton } from "./lab-skeleton";
import { OfferWaterfall } from "./offer-waterfall";
import { OffersCard } from "./offers-card";
import { orderedOffers, OffersTable, type CostView, type Grouping } from "./offers-table";
import { PriceTryout } from "./price-tryout";
import { ProductDetails, type StoreProduct } from "./product-card";
import { ProductList } from "./product-list";
import { TargetsEditor } from "./targets-editor";
import { WhatItTakes, WHAT_IT_TAKES_ID } from "./what-it-takes";

const BASE = "/price-structure/lab";
const INFO = "Try prices and offers and see at once what is left and how much you can spend on ads. Money is per delivered order.";

/** Bring an offer's block into view, once it is on the page. */
const showOffer = (offerId: string) =>
  requestAnimationFrame(() => {
    const el = document.getElementById(`offer-${offerId}`);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 96, behavior: "smooth" });
  });

/**
 * The Lab (2026-12-25): Overview, Products & offers and Targets on one page.
 * Since Studio (2026-12-26): the products beside the targets, the prices tried
 * side by side and the offers; then every offer of the setup together, and how
 * the open one is made.
 * The selection lives in the PATH (`/lab/:productId/:offerId`), so a link
 * lands on an offer; changing it here is a presentation-only shallow push
 * (D12): the data is already in the tab.
 */
export function LabView({
  productId,
  offerId,
  storeProducts,
}: {
  productId: string | null;
  offerId: string | null;
  /** Store → Products: the only list a product is picked from (2026-12-24). */
  storeProducts: StoreProduct[];
}) {
  const { open: version, updateData, access } = useVersion();
  const pathname = usePathname();
  const v = useSearchParams().get("v");

  // The path wins once the client is live; the server's params seed the first render.
  const segs = pathname.startsWith(BASE) ? pathname.slice(BASE.length).split("/").filter(Boolean) : [];
  const wantProduct = segs[0] ?? productId;
  const wantOffer = segs[1] ?? offerId;

  const products = useMemo(() => version?.data.products ?? [], [version]);
  const product = products.find((p) => p.id === wantProduct) ?? products[0] ?? null;
  const offer = product?.offers.find((o) => o.id === wantOffer) ?? product?.offers[0] ?? null;

  const hrefOf = useCallback((pid: string, oid?: string | null) => `${BASE}/${pid}${oid ? `/${oid}` : ""}${v ? `?v=${v}` : ""}`, [v]);
  const select = useCallback(
    (pid: string, oid?: string | null) => {
      const path = hrefOf(pid, oid);
      if (`${currentAppPathname()}${window.location.search}` !== path) shallowHref(path, "push");
    },
    [hrefOf],
  );

  // A link to an offer: bring it into view once, on arrival.
  useEffect(() => {
    if (offerId) showOffer(offerId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patchProduct = useCallback(
    (pid: string, fn: (p: Product) => Product) =>
      updateData(`data.products.${pid}`, (d) => ({ ...d, products: d.products.map((p) => (p.id === pid ? fn(p) : p)) })),
    [updateData],
  );

  // A Store product is one product of the version: a taken one isn't offered again.
  const free = useMemo(() => storeProducts.filter((s) => !products.some((p) => p.storeProductId === s.id)), [storeProducts, products]);

  const addProduct = useCallback((from: StoreProduct) => {
    const p = newProduct(nextColorSlot(products), from);
    updateData(`data.products.${p.id}`, (d) => ({ ...d, products: [...d.products, p] }));
    select(p.id, p.offers[0]?.id);
  }, [products, updateData, select]);

  /** The picker answers an id and a name; the cost is in the list it came from. */
  const pick = (id: string) => {
    const from = storeProducts.find((s) => s.id === id);
    if (from) addProduct(from);
  };

  const duplicateProduct = useCallback(
    (source: Product) => {
      // The copy is nobody's yet: two products of one Store product can't both be what it sold as.
      const copy: Product = {
        ...source,
        storeProductId: undefined,
        id: newId(),
        name: `${source.name} (copy)`,
        colorSlot: nextColorSlot(products),
        offers: source.offers.map((o) => ({ ...o, id: newId() })),
      };
      updateData(`data.products.${copy.id}`, (d) => {
        const idx = d.products.findIndex((p) => p.id === source.id);
        const next = [...d.products];
        next.splice(idx < 0 ? next.length : idx + 1, 0, copy);
        return { ...d, products: next };
      });
      select(copy.id, copy.offers[0]?.id);
    },
    [products, updateData, select],
  );

  const deleteProduct = useCallback(
    (target: Product) => {
      if (!version) return;
      const d = version.data;
      const offerIds = target.offers.map((o) => o.id);
      const plans = d.plans.filter((pl) => !deepEqual(pl, dropFromPlan(pl, [target.id], offerIds)));
      const actuals = d.actuals.filter((a) => Object.keys(a.orders).some((k) => k.startsWith(`${target.id}:`)));
      const paths = [
        `data.products.${target.id}`,
        ...plans.map((pl) => `data.plans.${pl.id}`),
        ...actuals.map((a) => `data.actuals.${a.id}`),
      ];
      updateData(paths, (cur): VersionData => ({
        ...cur,
        products: cur.products.filter((p) => p.id !== target.id),
        plans: cur.plans.map((pl) => dropFromPlan(pl, [target.id], offerIds)),
        actuals: cur.actuals.map((a) => ({
          ...a,
          orders: Object.fromEntries(Object.entries(a.orders).filter(([k]) => !k.startsWith(`${target.id}:`))),
        })),
      }));
      const remaining = products.filter((p) => p.id !== target.id);
      const next = remaining[0];
      if (next) select(next.id, next.offers[0]?.id);
    },
    [version, products, updateData, select],
  );

  const moveProduct = useCallback(
    (pid: string, delta: number) =>
      updateData("data.products.order", (d) => {
        const i = d.products.findIndex((p) => p.id === pid);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= d.products.length) return d;
        const next = [...d.products];
        const [item] = next.splice(i, 1);
        next.splice(j, 0, item!);
        return { ...d, products: next };
      }),
    [updateData],
  );

  const setOffers = useCallback(
    (pid: string, fn: (offers: Offer[]) => Offer[]) => patchProduct(pid, (p) => ({ ...p, offers: fn(p.offers) })),
    [patchProduct],
  );

  const deleteOffer = useCallback(
    (pid: string, oid: string) => {
      if (!version) return;
      const d = version.data;
      const key = (a: { orders: Record<string, number> }) => Object.keys(a.orders).some((k) => k === orderKey(pid, oid));
      const plans = d.plans.filter((pl) => !deepEqual(pl, dropFromPlan(pl, [], [oid])));
      const actuals = d.actuals.filter(key);
      updateData([`data.products.${pid}`, ...plans.map((pl) => `data.plans.${pl.id}`), ...actuals.map((a) => `data.actuals.${a.id}`)], (cur) => ({
        ...cur,
        products: cur.products.map((p) => (p.id === pid ? { ...p, offers: p.offers.filter((o) => o.id !== oid) } : p)),
        plans: cur.plans.map((pl) => dropFromPlan(pl, [], [oid])),
        actuals: cur.actuals.map((a) => {
          const orders = { ...a.orders };
          delete orders[orderKey(pid, oid)];
          return { ...a, orders };
        }),
      }));
      if (offer?.id === oid) {
        const rest = product?.offers.filter((o) => o.id !== oid) ?? [];
        select(pid, rest[0]?.id);
      }
    },
    [version, updateData, offer, product, select],
  );

  const [grouping, setGrouping] = useViewPref<Grouping>("overview.grouping", "grouped", ["grouped", "ranked"]);
  const [costView, setCostView] = useViewPref<CostView>("overview.cost", "pct", ["pct", "sar"]);
  const [metricRaw, setMetric] = useViewPref<MetricKey>("overview.metric", "margin", METRIC_KEYS);
  const metric: MetricKey = isMetricKey(metricRaw) && !METRICS[metricRaw].monthly ? metricRaw : "margin";
  const evaluated = useMemo(() => (version ? evaluateAll(version.data) : null), [version]);
  const riyalRows = useMemo<RiyalRow[]>(
    () =>
      evaluated
        ? orderedOffers(evaluated, grouping, metric).map((row) => ({
            key: row.offer.id,
            label: row.offer.name,
            sublabel: row.product.name,
            color: productColor(row.product.colorSlot),
            netRevenue: row.r.netRevenue,
            parts: { cml: row.r.profit, cogs: row.r.cogs, marketing: row.r.marketing },
          }))
        : [],
    [evaluated, grouping, metric],
  );
  const readOnly = !access.edit;

  return (
    <>
      <PsPageHeader title="Lab" info={INFO} action={<CompareSetupsButton />} />
      {!version || !evaluated ? (
        <LabBodySkeleton />
      ) : products.length === 0 ? (
        <EmptyState
          title="No products yet"
          hint={access.edit ? "Pick one from Store. Its name and cost come with it; you set the price and the offers." : "Someone with the Edit permission adds the first product."}
          action={
            access.edit ? (
              <StoreProductPicker options={free} onPick={(o) => pick(o.id)} emptyText="No Store products yet.">
                <Button type="button" size="sm">
                  <Plus aria-hidden /> Add your first product
                </Button>
              </StoreProductPicker>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Wide: the products (and what the open offer leaves) beside the
              editor. Narrow: one column, that picture after the offers. */}
          <div className="grid items-start gap-4 @4xl/main:grid-cols-12">
            <div className="contents @4xl/main:col-span-5 @4xl/main:flex @4xl/main:flex-col @4xl/main:gap-4">
              <div className="order-1 min-w-0">
                <ProductList
                  products={products}
                  selectedId={product?.id ?? null}
                  storeProducts={storeProducts}
                  onSelect={(pid) => select(pid, products.find((p) => p.id === pid)?.offers[0]?.id)}
                  onAdd={access.edit ? (o) => pick(o.id) : null}
                  addable={free}
                  onChange={patchProduct}
                  onRemove={deleteProduct}
                  readOnly={readOnly}
                >
                  {product && (
                    <ProductDetails
                      key={product.id}
                      product={product}
                      index={products.indexOf(product)}
                      count={products.length}
                      storeProducts={storeProducts}
                      free={free}
                      onChange={(fn) => patchProduct(product.id, fn)}
                      onMove={(delta) => moveProduct(product.id, delta)}
                      onDuplicate={() => duplicateProduct(product)}
                      readOnly={readOnly}
                    />
                  )}
                </ProductList>
              </div>
              {product && offer && (
                <div className="order-3 min-w-0">
                  <OfferWaterfall product={product} offer={offer} data={version.data} />
                </div>
              )}
            </div>
            {/* The editor column is a size container (R-019): its grids key to ITS
                width, not the viewport's — the products beside it (and the
                comment dock) take room the viewport breakpoints never saw. */}
            <div className="@container/editor order-2 min-w-0 space-y-4 @4xl/main:col-span-7">
              <TargetsEditor />
              {product && (
                <>
                  <PriceTryout
                    key={`prices-${product.id}`}
                    product={product}
                    data={version.data}
                    onUse={(price) => patchProduct(product.id, (p) => ({ ...p, price }))}
                    readOnly={readOnly}
                  />
                  <OffersCard
                    product={product}
                    data={version.data}
                    selectedOfferId={offer?.id ?? null}
                    onSelect={(oid) => select(product.id, oid)}
                    onChangeOffers={(fn) => setOffers(product.id, fn)}
                    onDeleteOffer={(oid) => deleteOffer(product.id, oid)}
                    readOnly={readOnly}
                  />
                </>
              )}
            </div>
          </div>
          {evaluated.rows.length > 0 && (
            <>
              <OffersTable
                evaluated={evaluated}
                grouping={grouping}
                onGrouping={setGrouping}
                costView={costView}
                onCostView={setCostView}
                metric={metric}
                onMetric={setMetric}
                hrefOf={hrefOf}
                onOpen={(pid, oid) => {
                  select(pid, oid);
                  if (oid) showOffer(oid);
                }}
                fileName={`${version.name} offers`}
              />
              <div className="grid gap-4 @4xl/main:grid-cols-12">
                <SectionCard className="min-w-0 @4xl/main:col-span-7" title="Where each riyal goes" subtitle={costView === "pct" ? "Share of net revenue per offer" : "SAR per delivered order"}>
                  <RiyalBars rows={riyalRows} mode={costView} />
                </SectionCard>
                <div className="grid min-w-0 @4xl/main:col-span-5">
                  <CompareOffersChart rows={evaluated.rows} targets={version.data.targets} metric={metric} onMetric={setMetric} />
                </div>
              </div>
            </>
          )}
          {product && offer && (
            <div className="grid items-start gap-4 @4xl/main:grid-cols-2">
              <div className="min-w-0">
                <HowCalculated product={product} offer={offer} data={version.data} />
              </div>
              <div id={WHAT_IT_TAKES_ID} tabIndex={-1} className="min-w-0 rounded-lg outline-none">
                <WhatItTakes product={product} offer={offer} data={version.data} />
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
