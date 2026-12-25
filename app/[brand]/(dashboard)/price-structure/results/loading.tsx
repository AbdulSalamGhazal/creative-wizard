import { ChartCardSkeleton, HeaderSkeleton, KpiRowSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors Results: the header, the range bar, the card of two leading figures over five, the chart, the period and product tables, the two walks. */
export default function Loading() {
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
      <TableSkeleton rows={6} wide />
      <div className="grid gap-4 @4xl/main:grid-cols-12">
        <Skeleton className="h-80 rounded-lg @4xl/main:col-span-7" />
        <Skeleton className="h-60 rounded-lg @4xl/main:col-span-5" />
      </div>
    </div>
  );
}
