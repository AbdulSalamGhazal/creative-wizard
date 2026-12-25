import { PageShell } from "@/components/layout/page-shell";
import { HeaderSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the page: the brands' table card, then the new-brand card. */
export default function BrandsLoading() {
  return (
    <PageShell>
      <HeaderSkeleton />
      <div className="space-y-4">
        <TableSkeleton rows={3} wide />
        <Skeleton className="h-36 w-full rounded-lg" />
      </div>
    </PageShell>
  );
}
