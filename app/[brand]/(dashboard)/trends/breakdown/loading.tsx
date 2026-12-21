import { Skeleton } from "@/components/ui/skeleton";
import {
  FilterStripSkeleton,
  HeaderSkeleton,
  ChartCardSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function BreakdownLoading() {
  return (
    <div className="space-y-6">
      <FilterStripSkeleton />
      <HeaderSkeleton eyebrow right />
      {/* The By switch (angles / types / products) */}
      <Skeleton className="h-8 w-72 rounded-md" />
      {/* Bubble chart + ranked list */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCardSkeleton height="h-64" />
        <ChartCardSkeleton height="h-64" />
      </div>
      <TableSkeleton rows={8} wide />
    </div>
  );
}
