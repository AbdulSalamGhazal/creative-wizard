import { brandRedirect } from "@/lib/brand-redirect";
import { listProducts } from "@/db/queries/products";
import { auth, can } from "@/lib/auth";
import { BulkCreativeImport } from "@/components/creative/bulk-creative-import";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";

export const dynamic = "force-dynamic";

export const metadata = { title: "Bulk add creatives" };

export default async function BulkCreativesPage() {
  const refused = await refusePage("/library", "Library");
  if (refused) return refused;

  const user = await auth();
  if (!user || !can(user, "creative.create")) return brandRedirect("/library");
  const products = await listProducts();

  return (
    <PageShell width="import">
      <PageHeader
        backLink={{ href: "/library", label: "Back to Library" }}
        title="Bulk add creatives"
        info="Rows are validated against your catalog — nothing is created unless every row is clean."
      />

      <BulkCreativeImport products={products.map((p) => p.name)} />
    </PageShell>
  );
}
