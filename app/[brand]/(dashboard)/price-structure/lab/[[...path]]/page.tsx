import { refusePage } from "@/components/layout/access-refused";
import { storeProductChoices, versionNameFor } from "@/db/queries/price-structure";
import { PageShell } from "@/components/layout/page-shell";
import { LabView } from "@/components/price-structure/lab/lab-view";

export const dynamic = "force-dynamic";

type Params = Promise<{ path?: string[] }>;
type SearchParams = Promise<{ v?: string }>;

/** "Lab · {setup}" so two tabs on two setups are told apart (brief §6.0). */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }) {
  const { v } = await searchParams;
  const name = await versionNameFor(v);
  return { title: name ? `Pricing · Lab · ${name}` : "Pricing · Lab" };
}

/** `/price-structure/lab/:productId?/:offerId?` — the selection lives in the path. */
export default async function Page({ params }: { params: Params }) {
  const refused = await refusePage("/price-structure/lab", "Pricing · Lab");
  if (refused) return refused;

  const { path = [] } = await params;
  const storeProducts = await storeProductChoices();
  return (
    <PageShell>
      <LabView productId={path[0] ?? null} offerId={path[1] ?? null} storeProducts={storeProducts} />
    </PageShell>
  );
}
