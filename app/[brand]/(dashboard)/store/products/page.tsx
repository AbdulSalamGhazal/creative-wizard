import { auth, can } from "@/lib/auth";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";
import { listAdSources, listStoreProducts, listWaitingCosts } from "@/db/queries/store-costs";
import { brandPricingProducts } from "@/db/queries/price-structure";
import { adCosts } from "@/db/queries/price-structure-actual";
import { priceStructureAccess } from "@/lib/price-structure-access";
import { getActiveAccountId } from "@/lib/tenant";
import { todayIso } from "@/lib/date-presets";
import { ProductCostsView } from "@/components/store/product-costs-view";
import { StoreProductsView } from "@/components/store/store-products-view";

export const dynamic = "force-dynamic";

export const metadata = { title: "Store · Products" };

/**
 * Store → Products (2026-11-23 as Product costs; the products list since
 * 2026-12-02, renamed 2026-12-04 — costs are one thing on it): the brand's
 * products, each Salla SKU attached to one, and what each costs per unit —
 * the input to COGS, gross profit, Pricing · Actual and the MCP. One editable
 * grid. Since 2026-12-24 it is also the ONE place products are created and
 * named (the Library and Pricing pick from it), and "Ad costs" shows and
 * edits how each advertised product's spend is shared. Read-open to any brand member; editing needs `config.store`.
 */
export default async function StoreProductsPage() {
  const refused = await refusePage("/store/products", "Store · Products");
  if (refused) return refused;

  const user = await auth();
  const canEdit = user ? can(user, "config.store") : false;
  const today = todayIso();
  const list = await listStoreProducts(today);
  const waiting = await listWaitingCosts(today);
  const adSources = await listAdSources(today);
  const costs = await adCosts(adSources, today);
  // "Plan product" shows only to those who can open Pricing (its product names are Pricing's).
  const planProducts = user && priceStructureAccess(user) ? await brandPricingProducts(await getActiveAccountId()) : null;

  return (
    <PageShell>
      <PageHeader
        eyebrow="Store"
        title="Products"
        info="Products are created and named here; the Library and Pricing pick from this list. Each Salla SKU belongs to one product and shares its cost, unless the SKU has its own."
      />
      <StoreProductsView costs={costs} canEdit={canEdit}>
        <ProductCostsView list={list} waiting={waiting} adSources={adSources} planProducts={planProducts} today={today} canEdit={canEdit} />
      </StoreProductsView>
    </PageShell>
  );
}
