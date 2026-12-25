import { HeaderSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the Lab: the header, the targets, then the product list beside the product, its prices and its offers. */
export function LabSkeleton() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow right />
      <Skeleton className="h-28 w-full rounded-lg" />
      <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <TableSkeleton rows={5} />
        <div className="space-y-4">
          <Skeleton className="h-40 w-full rounded-lg" />
          <Skeleton className="h-48 w-full rounded-lg" />
          <Skeleton className="h-72 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
}
