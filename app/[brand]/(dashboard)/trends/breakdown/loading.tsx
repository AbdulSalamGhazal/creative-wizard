import {
  FilterBarSkeleton,
  HeaderSkeleton,
  ChartCardSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function BreakdownLoading() {
  return (
    <div className="space-y-6">
      {/* The By switch (angles / types / products) sits in the header */}
      <HeaderSkeleton eyebrow right />
      <FilterBarSkeleton />
      {/* Bubble chart + ranked list */}
      <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <ChartCardSkeleton height="h-64" />
        <ChartCardSkeleton height="h-64" />
      </div>
      <TableSkeleton rows={8} wide />
    </div>
  );
}
