import { ChartCardSkeleton, HeaderSkeleton, KpiRowSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors Results: the header, the range bar, the card of two leading figures over five, the chart, the period table, the sales mix and the product table, the two walks. */
export function ResultsSkeleton() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-9 w-56 rounded-full" />
        <Skeleton className="h-9 w-56 rounded-full" />
      </div>
      <div className="space-y-3 rounded-lg bg-surface p-5 shadow-1">
        <Skeleton className="h-5 w-44" />
        <KpiRowSkeleton variant="quiet" count={2} cols="grid-cols-1 @2xl/main:grid-cols-2" />
        <KpiRowSkeleton variant="quiet" count={5} cols="grid-cols-2 @2xl/main:grid-cols-3 @4xl/main:grid-cols-5" />
      </div>
      <ChartCardSkeleton height="h-60" />
      <TableSkeleton rows={5} wide />
      <ChartCardSkeleton height="h-56" />
      <TableSkeleton rows={6} wide />
      <div className="grid gap-4 @4xl/main:grid-cols-12">
        <div className="@4xl/main:col-span-7">
          <ChartCardSkeleton height="h-64" />
        </div>
        <div className="@4xl/main:col-span-5">
          <ChartCardSkeleton height="h-44" />
        </div>
      </div>
    </div>
  );
}
