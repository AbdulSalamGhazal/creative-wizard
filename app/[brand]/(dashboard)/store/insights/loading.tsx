import {
  HeaderSkeleton,
  FilterBarSkeleton,
  KpiRowSkeleton,
  ChartCardSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function StoreInsightsLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow />
      <FilterBarSkeleton />
      {/* The page's own shape: eight KPI tiles, the trend beside COD vs prepaid,
          products, the section cards by threes, then the explorer. */}
      <KpiRowSkeleton
        count={8}
        cols="grid-cols-2 @3xl/main:grid-cols-4 @min-[130rem]/main:grid-cols-8"
      />
      <div className="grid gap-4 @5xl/main:grid-cols-12 @5xl/main:[&>*:nth-child(odd)]:col-span-8 @5xl/main:[&>*:nth-child(even)]:col-span-4">
        <ChartCardSkeleton height="h-[32rem]" />
        <ChartCardSkeleton height="h-[32rem]" />
      </div>
      <TableSkeleton rows={6} />
      <div className="grid gap-4 @3xl/main:grid-cols-2 @5xl/main:grid-cols-3">
        <ChartCardSkeleton height="h-48" />
        <ChartCardSkeleton height="h-48" />
        <ChartCardSkeleton height="h-48" />
      </div>
      <TableSkeleton rows={8} wide />
    </div>
  );
}
