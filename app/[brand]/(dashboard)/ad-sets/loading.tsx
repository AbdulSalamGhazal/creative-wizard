import {
  HeaderSkeleton,
  FilterBarSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function CampaignsLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton right />
      <FilterBarSkeleton />
      {/* One row more than the list shows: its title row is in the card. */}
      <TableSkeleton rows={11} wide />
    </div>
  );
}
