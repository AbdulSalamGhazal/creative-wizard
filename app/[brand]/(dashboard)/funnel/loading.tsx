import {
  FilterStripSkeleton,
  HeaderSkeleton,
  KpiRowSkeleton,
  ChartCardSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function FunnelLoading() {
  return (
    <div className="space-y-6">
      <FilterStripSkeleton />
      <HeaderSkeleton eyebrow right />

      {/* CPM · CTR · CvR large, the four steps smaller under them (9.5) */}
      <div className="space-y-3">
        <KpiRowSkeleton count={3} cols="grid-cols-1 sm:grid-cols-3" />
        <KpiRowSkeleton count={4} cols="grid-cols-2 sm:grid-cols-4" />
      </div>

      <ChartCardSkeleton height="h-64" />
      <ChartCardSkeleton height="h-72" />
      {/* The one table: platforms, or the flat list (9.22) */}
      <TableSkeleton rows={5} wide />
    </div>
  );
}
