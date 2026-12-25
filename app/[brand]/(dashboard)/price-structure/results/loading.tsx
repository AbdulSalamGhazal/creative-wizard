import { ChartCardSkeleton, HeaderSkeleton, KpiRowSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors Results: the header, the range bar, two big tiles over four small, the daily chart, the period and product tables. */
export default function Loading() {
  return (
    <div className="space-y-4">
      <HeaderSkeleton eyebrow />
      <Skeleton className="h-9 w-full max-w-md rounded-md" />
      <KpiRowSkeleton count={2} cols="grid-cols-1 @2xl/main:grid-cols-2" />
      <KpiRowSkeleton count={4} cols="grid-cols-2 @4xl/main:grid-cols-4" />
      <ChartCardSkeleton height="h-60" />
      <TableSkeleton rows={5} wide />
      <TableSkeleton rows={6} wide />
    </div>
  );
}
