import {
  ChartCardSkeleton,
  FilterBarSkeleton,
  HeaderSkeleton,
  KpiRowSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function StoreAttributionLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow />
      <FilterBarSkeleton />
      {/* The page's own shape: the picture's tiles and bars, the platforms
          table with its chart, the no-UTM line, the sources table. */}
      <KpiRowSkeleton count={4} cols="grid-cols-2 @3xl/main:grid-cols-4" />
      <ChartCardSkeleton height="h-40" />
      <TableSkeleton rows={5} wide />
      <ChartCardSkeleton />
      <ChartCardSkeleton />
      <TableSkeleton rows={8} wide />
    </div>
  );
}
