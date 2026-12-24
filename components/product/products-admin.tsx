import { ProductCreateForm } from "@/components/product/product-create-form";
import { ProductRowActions } from "@/components/product/product-row-actions";
import {
  countCreativesPerProduct,
  countLandingPagesPerProduct,
  listProductsForAdmin,
  storeProductsNotInLibrary,
  type ProductAdminRow,
} from "@/db/queries/products";
import Link from "@/components/nav/link";
import { isoDate } from "@/lib/format";
import { EmptyState } from "@/components/ui/empty-state";
import type { StoreProductOption } from "@/components/store/store-product-picker";

/**
 * Products management section — the body of the former /admin/products page,
 * now hosted inside the merged Catalog tab. Every creative attaches to one
 * product. Products are created and named on Store → Products and picked here
 * (2026-12-24); one from before keeps its own name until its Store product is
 * picked. One nothing uses (no creative, no landing page) can be deleted, the
 * rest archived (2026-12, list 2.29).
 */
export async function ProductsAdmin() {
  const [list, creativeCounts, pageCounts, options] = await Promise.all([
    listProductsForAdmin(),
    countCreativesPerProduct(),
    countLandingPagesPerProduct(),
    storeProductsNotInLibrary(),
  ]);

  const active = list.filter((p) => p.status === "active");
  const archived = list.filter((p) => p.status === "archived");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-2 text-sm">
          {active.length} active · {archived.length} archived. Products are named on{" "}
          <Link href="/store/products" className="text-brand hover:underline">
            Store → Products
          </Link>
          .
        </p>
        <ProductCreateForm options={options} />
      </div>

      <ProductTable title="Active" rows={active} counts={creativeCounts} pages={pageCounts} options={options} />
      {archived.length > 0 && (
        <ProductTable title="Archived" rows={archived} counts={creativeCounts} pages={pageCounts} options={options} />
      )}
    </div>
  );
}

function ProductTable({
  title,
  rows,
  counts,
  pages,
  options,
}: {
  title: string;
  rows: ProductAdminRow[];
  counts: Map<string, number>;
  pages: Map<string, number>;
  options: StoreProductOption[];
}) {
  if (rows.length === 0) {
    return (
      <div>
        <h3 className="text-sm font-medium text-ink mb-2">{title}</h3>
        <EmptyState size="sm" title="No products in this group." />
      </div>
    );
  }
  return (
    <div>
      <h3 className="text-sm font-medium text-ink mb-2">{title}</h3>
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full text-xs tabular-nums">
          <thead>
            <tr className="text-left text-label text-ink-2 border-b border-line bg-surface-2/40">
              <th className="font-medium px-3 py-2.5">Name</th>
              <th className="font-medium px-3 py-2.5 text-right">Creatives</th>
              <th className="hidden sm:table-cell font-medium px-3 py-2.5">Created</th>
              <th className="font-medium px-3 py-2.5 text-right"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr
                key={r.id}
                className={
                  r.status === "archived"
                    ? "opacity-70"
                    : "hover:bg-surface-2/60 transition-colors"
                }
              >
                <td className="px-3 py-2.5 text-left text-ink" dir="auto">{r.name}</td>
                <td className="px-3 py-2.5 text-right text-ink-2">
                  {counts.get(r.id) ?? 0}
                </td>
                <td className="hidden sm:table-cell px-3 py-2.5 text-ink-3">{isoDate(r.createdAt)}</td>
                <td className="px-3 py-2.5 text-right">
                  <ProductRowActions
                    productId={r.id}
                    name={r.name}
                    status={r.status}
                    picked={r.storeProductId !== null}
                    options={options}
                    creatives={counts.get(r.id) ?? 0}
                    landingPages={pages.get(r.id) ?? 0}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
