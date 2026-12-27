import { Skeleton } from "@/components/ui/skeleton";
import { panelClass } from "@/components/ui/panel";
import {
  HeaderSkeleton,
  FilterBarSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";
import { cn } from "@/lib/utils";

// The Library defaults to the TABLE view, so its skeleton mirrors the table
// (not the card grid): header, status tiles beside the coverage card, the
// filter bar, then the side panel (wide pages only) beside the titled list.
export default function CreativesLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton right />
      <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-44 rounded-lg" />
      </div>
      <FilterBarSkeleton />
      <div className="grid grid-cols-1 items-start gap-5 @5xl/main:grid-cols-[19.75rem_minmax(0,1fr)]">
        <div className={cn(panelClass(), "hidden space-y-5 @5xl/main:block")}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-full rounded-full" />
            </div>
          ))}
        </div>
        <div className="min-w-0">
          {/* One row more than the list shows: its title row is in the card. */}
          <TableSkeleton rows={9} wide />
        </div>
      </div>
    </div>
  );
}
