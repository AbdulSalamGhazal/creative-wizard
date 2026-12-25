import { brandRedirect } from "@/lib/brand-redirect";
import { listProducts } from "@/db/queries/products";
import { listAllAngles } from "@/db/queries/creatives";
import { auth, can } from "@/lib/auth";
import { CreativeCreateForm } from "@/components/creative/creative-create-form";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "New creative" };

export default async function NewCreativePage() {
  const refused = await refusePage("/library", "Library");
  if (refused) return refused;

  const user = await auth();
  if (!user || !can(user, "creative.create")) return brandRedirect("/library");
  const [products, allAngles] = await Promise.all([listProducts(), listAllAngles()]);

  return (
    <PageShell width="form">
      <PageHeader
        backLink={{ href: "/library", label: "Back to Library" }}
        title="New creative"
      />

      <CreativeCreateForm products={products} allAngles={allAngles} />
    </PageShell>
  );
}
