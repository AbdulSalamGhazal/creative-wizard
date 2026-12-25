import { PageShell } from "@/components/layout/page-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { HeaderSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";

/** Mirrors the page: header → the new-brand form → one row per brand. */
export default function BrandsLoading() {
  return (
    <PageShell width="admin">
      <HeaderSkeleton eyebrow />
      <Skeleton className="h-16 w-full rounded-lg" />
      <TableSkeleton rows={4} wide />
    </PageShell>
  );
}
