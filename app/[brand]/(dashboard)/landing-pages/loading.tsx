import {
  FilterBarSkeleton,
  HeaderSkeleton,
  ChartCardSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

/** Mirrors the Results tab: header, the filter bar, the table, then the chart. */
export default function LandingPagesLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton />
      <FilterBarSkeleton />
      <TableSkeleton rows={5} wide />
      <ChartCardSkeleton height="h-64" />
    </div>
  );
}
