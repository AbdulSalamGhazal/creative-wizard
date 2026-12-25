import { Skeleton } from "@/components/ui/skeleton";
import {
  HeaderSkeleton,
  FilterBarSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

// The Library defaults to the TABLE view, so its skeleton mirrors the table
// (not the card grid): header, filter bar, status tiles beside the coverage
// card, then the titled list.
export default function CreativesLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton right />
      <FilterBarSkeleton />
      <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-44 rounded-lg" />
      </div>
      {/* One row more than the list shows: its title row is in the card. */}
      <TableSkeleton rows={9} wide />
    </div>
  );
}
