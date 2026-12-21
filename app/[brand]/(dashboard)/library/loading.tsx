import {
  HeaderSkeleton,
  FilterBarSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

// The Library defaults to the TABLE view, so its skeleton mirrors the table
// (not the card grid). The header carries the Products · Angles links under
// the title (they replaced the tab row, 2026-12) and the import / new-creative
// actions.
export default function CreativesLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton subtitle right />
      <FilterBarSkeleton />
      <TableSkeleton rows={8} wide />
    </div>
  );
}
