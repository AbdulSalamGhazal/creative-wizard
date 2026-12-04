import { auth, can } from "@/lib/auth";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { listAdSources, listStoreProducts } from "@/db/queries/store-costs";
import { todayIso } from "@/lib/date-presets";
import { ProductCostsView } from "@/components/store/product-costs-view";

export const dynamic = "force-dynamic";

export const metadata = { title: "Store · Products" };

/**
 * Store → Products (2026-11-23 as Product costs; the products list since
 * 2026-12-02, renamed 2026-12-04 — costs are one thing on it): the brand's
 * products, each Salla SKU attached to one, and what each costs per unit —
 * the input to COGS, gross profit, Pricing · Actual and the MCP. One editable
 * grid. Read-open to any brand member; editing needs `config.store`.
 */
export default async function StoreProductsPage() {
  const user = await auth();
  const canEdit = user ? can(user, "config.store") : false;
  const today = todayIso();
  const list = await listStoreProducts(today);
  const adSources = await listAdSources(today);

  return (
    <PageShell>
      <PageHeader
        eyebrow="Store"
        title="Products"
        info="Your products: each Salla SKU belongs to one product and shares its cost, unless the SKU has its own. A cost applies to every order."
      />
      <ProductCostsView list={list} adSources={adSources} today={today} canEdit={canEdit} />
    </PageShell>
  );
}
