import { requirePriceStructureAccess, VIEW_PERM } from "@/lib/price-structure-access";
import { refusable } from "@/lib/auth";
import { AccessRefused } from "@/components/layout/access-refused";
import { versionNameFor } from "@/db/queries/price-structure";
import { storeProductOptions } from "@/db/queries/store-costs";
import { PageShell } from "@/components/layout/page-shell";
import { ProductsView } from "@/components/price-structure/products/products-view";

export const dynamic = "force-dynamic";

type Params = Promise<{ path?: string[] }>;
type SearchParams = Promise<{ v?: string }>;

/** "Products & offers · {version}" so two tabs on two versions are told apart (brief §6.0). */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }) {
  const { v } = await searchParams;
  const name = await versionNameFor(v);
  return { title: name ? `Pricing · Products & offers · ${name}` : "Pricing · Products & offers" };
}

/** `/price-structure/products/:productId?/:offerId?` — the selection lives in the path. */
export default async function Page({ params }: { params: Params }) {
  if (!(await refusable(() => requirePriceStructureAccess()))) {
    return <AccessRefused page="Pricing" perm={VIEW_PERM} />;
  }
  const { path = [] } = await params;
  const storeProducts = await storeProductOptions();
  return (
    <PageShell>
      <ProductsView productId={path[0] ?? null} offerId={path[1] ?? null} storeProducts={storeProducts} />
    </PageShell>
  );
}
