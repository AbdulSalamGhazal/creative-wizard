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
        <h2 className="mb-3 text-base font-bold tracking-tight text-ink">{title}</h2>
        <EmptyState size="sm" title="No products in this group." />
      </div>
    );
  }
  return (
    <div>
      <h2 className="mb-3 text-base font-bold tracking-tight text-ink">{title}</h2>
      <div className="relative overflow-x-auto rounded-lg bg-surface shadow-1">
        <table className="soft-table w-full text-[13px] tabular-nums">
          <thead>
            <tr className="text-left text-label text-ink-2">
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5 text-right">Creatives</th>
              <th className="hidden sm:table-cell px-4 py-2.5">Created</th>
              <th className="px-4 py-2.5 text-right"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                className={
                  r.status === "archived"
                    ? "opacity-70"
                    : "hover:bg-surface-2/60 transition-colors"
                }
              >
                <td className="px-4 py-2.5 text-left font-semibold text-ink">
                  <span className="block w-max max-w-[10rem] truncate sm:max-w-[22rem]" dir="auto" title={r.name}>
                    {r.name}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right text-ink-2">
                  {counts.get(r.id) ?? 0}
                </td>
                <td className="hidden sm:table-cell px-4 py-2.5 whitespace-nowrap text-ink-2">{isoDate(r.createdAt)}</td>
                <td className="px-4 py-2.5 text-right">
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
