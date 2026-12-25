import {
  FilterBarSkeleton,
  HeaderSkeleton,
  KpiRowSkeleton,
  ChartCardSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function FunnelLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton right />
      <FilterBarSkeleton />

      {/* CPM · CTR · CvR large, the four steps smaller beside them (9.5) */}
      <div className="grid grid-cols-1 gap-3 @4xl/main:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <KpiRowSkeleton count={3} cols="grid-cols-1 @xl/main:grid-cols-3" />
        <KpiRowSkeleton count={4} cols="grid-cols-2 @xl/main:grid-cols-4 @4xl/main:grid-cols-2" />
      </div>

      {/* The stages beside the rates over time */}
      <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <ChartCardSkeleton height="h-72" />
        <ChartCardSkeleton height="h-72" />
      </div>
      {/* The one table: platforms, or the flat list (9.22) */}
      <TableSkeleton rows={5} wide />
    </div>
  );
}
