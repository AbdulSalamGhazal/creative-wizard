import { PageShell } from "@/components/layout/page-shell";
import { HeaderSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { panelClass } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the page: the brands' table card, then the new-brand card. */
export default function BrandsLoading() {
  return (
    <PageShell>
      <HeaderSkeleton />
      <div className="space-y-4">
        <TableSkeleton rows={3} wide />
        <div className={panelClass()}>
          <Skeleton className="h-4 w-24" />
          <div className="mt-5 grid gap-3 @3xl/main:grid-cols-[1fr_1fr_auto]">
            <Skeleton className="h-10 w-full rounded-md" />
            <Skeleton className="h-10 w-full rounded-md" />
            <Skeleton className="h-10 w-full rounded-md @3xl/main:w-36" />
          </div>
        </div>
      </div>
    </PageShell>
  );
}
