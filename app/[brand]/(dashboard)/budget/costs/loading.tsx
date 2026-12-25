import { FilterBarSkeleton, HeaderSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { panelClass } from "@/components/ui/panel";

/** Mirrors Extra costs: the filter bar → four figures → the table. */
export default function Loading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow />
      <div className="space-y-4">
        <FilterBarSkeleton />
        <div className="grid grid-cols-2 gap-4 @2xl/main:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={panelClass()}>
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-3 h-8 w-32" />
            </div>
          ))}
        </div>
        <TableSkeleton rows={6} wide />
      </div>
    </div>
  );
}
