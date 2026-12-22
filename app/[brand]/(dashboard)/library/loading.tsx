import { Skeleton } from "@/components/ui/skeleton";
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
      {/* The status counts and the coverage strip (2026-12) */}
      <div className="space-y-2">
        <Skeleton className="h-7 w-80 max-w-full" />
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-4 w-96 max-w-full" />
        ))}
      </div>
      <TableSkeleton rows={8} wide />
    </div>
  );
}
