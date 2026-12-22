import { Skeleton } from "@/components/ui/skeleton";
import {
  AnalyticsBodySkeleton,
  PagerSkeleton,
  RecordsActivitySkeleton,
} from "@/components/creative/creative-detail-skeletons";

/** First paint for creative detail — the same section skeletons the page
 *  streams into (D11), plus the header's, which renders first. */
export default function CreativeDetailLoading() {
  return (
    <div className="@container space-y-6">
      <PagerSkeleton />

      {/* Information: thumbnail + editable header — the header's own
          container rule (creative-detail-header), so the two match. */}
      <div className="grid grid-cols-1 @[40rem]:grid-cols-[160px_1fr] gap-5">
        <Skeleton className="aspect-[4/3] w-full max-w-[260px] rounded-lg" />
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-10 w-2/3" />
          </div>
          <div className="grid grid-cols-1 @[28rem]:grid-cols-2 @[56rem]:grid-cols-4 gap-x-6 gap-y-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-8 w-full rounded-md" />
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-6 w-16 rounded-md" />
            <Skeleton className="h-6 w-20 rounded-md" />
            <Skeleton className="h-6 w-24 rounded-md" />
          </div>
        </div>
      </div>

      {/* Analytics card: the title row, then the streamed body's skeleton */}
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-8 w-48 rounded-md" />
        </div>
        <AnalyticsBodySkeleton />
      </div>

      <RecordsActivitySkeleton />
    </div>
  );
}
