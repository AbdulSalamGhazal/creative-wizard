import {
  HeaderSkeleton,
  FilterBarSkeleton,
  KpiRowSkeleton,
  TabRowSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function StoreOrdersLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow right />
      <div className="space-y-4">
        <FilterBarSkeleton />
        {/* The status tabs: All + six stages. */}
        <div className="overflow-hidden">
          <TabRowSkeleton tabs={7} />
        </div>
        <KpiRowSkeleton count={4} cols="grid-cols-2 @3xl/main:grid-cols-4" />
        <TableSkeleton rows={10} wide />
      </div>
    </div>
  );
}
