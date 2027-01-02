import {
  ChartCardSkeleton,
  FilterBarSkeleton,
  HeaderSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function FunnelLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton right />
      <FilterBarSkeleton />
      {/* Spend and the people at each stage */}
      <ChartCardSkeleton height="h-10" />
      {/* The steps beside the chosen step's chart */}
      <div className="grid grid-cols-1 gap-4 @min-[90rem]/main:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
        <ChartCardSkeleton height="h-80" />
        <ChartCardSkeleton height="h-80" />
      </div>
      {/* The days, then the platforms */}
      <div className="grid grid-cols-1 items-start gap-4 @min-[134rem]/main:grid-cols-2">
        <TableSkeleton rows={8} wide />
        <TableSkeleton rows={4} wide />
      </div>
    </div>
  );
}
