import { auth, can } from "@/lib/auth";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { listStoreProductCosts, listStoreProducts } from "@/db/queries/store-costs";
import { resolveTablePrefs } from "@/db/queries/user-prefs";
import { TABLE_KEYS } from "@/lib/table-columns";
import { todayIso } from "@/lib/date-presets";
import { ProductCostsView } from "@/components/store/product-costs-view";

export const dynamic = "force-dynamic";

export const metadata = { title: "Store · Product costs" };

/**
 * Store → Product costs (2026-11-23; the products list since 2026-12-02):
 * the brand's products — each Salla SKU attached to one — and what each costs
 * per unit from a day: the input to COGS, gross profit, Pricing · Actual and
 * the MCP. Read-open to any brand member; editing needs `config.store`.
 */
export default async function StoreProductCostsPage() {
  const user = await auth();
  const canEdit = user ? can(user, "config.store") : false;
  const today = todayIso();
  const [list, costs, tablePrefs] = await Promise.all([
    listStoreProducts(today),
    listStoreProductCosts(),
    resolveTablePrefs([TABLE_KEYS.STORE_PRODUCT_COSTS]),
  ]);

  return (
    <PageShell>
      <PageHeader
        eyebrow="Store"
        title="Product costs"
        info="Your products: each Salla SKU belongs to one product and shares its cost, unless the SKU has its own. A cost applies to orders from its date until a newer one."
      />
      <ProductCostsView
        list={list}
        costs={costs}
        today={today}
        canEdit={canEdit}
        columnPref={tablePrefs[TABLE_KEYS.STORE_PRODUCT_COSTS]}
      />
    </PageShell>
  );
}
