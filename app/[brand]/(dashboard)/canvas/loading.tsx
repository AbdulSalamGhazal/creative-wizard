import {
  FilterBarSkeleton,
  HeaderSkeleton,
} from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the Canvas page: header → filter bar → the canvas card (its
 *  controls, the patterns and the map) → the one-line legend. */
export default function Loading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton />
      <FilterBarSkeleton />
      <div className="space-y-3">
        {/* One card: the controls, the patterns, the map */}
        <Skeleton className="h-[calc(100dvh-12rem)] min-h-[420px] sm:min-h-[520px] w-full rounded-lg" />
        <Skeleton className="h-3 w-80" />
      </div>
    </div>
  );
}
