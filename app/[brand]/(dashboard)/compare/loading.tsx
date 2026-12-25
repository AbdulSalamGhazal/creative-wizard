import { Skeleton } from "@/components/ui/skeleton";
import {
  HeaderSkeleton,
  ChartCardSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

/** Compare — the shared window, the side cards, the charts, the totals. */
export default function CompareLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton />
      <div className="space-y-3">
        <Skeleton className="h-9 w-64 rounded-full" />
        <div className="grid grid-cols-1 gap-4 @2xl/main:grid-cols-2 @4xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem]">
          <Skeleton className="h-72 rounded-lg" />
          <Skeleton className="h-72 rounded-lg" />
          <Skeleton className="hidden rounded-lg @4xl/main:block" />
        </div>
      </div>
      {/* Which numbers are charted */}
      <Skeleton className="h-18 w-full rounded-lg" />
      <ChartCardSkeleton height="h-64" />
      <TableSkeleton rows={3} wide />
    </div>
  );
}
