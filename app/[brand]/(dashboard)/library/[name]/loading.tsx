import { Skeleton } from "@/components/ui/skeleton";
import { Panel, panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import {
  AnalyticsBodySkeleton,
  PagerSkeleton,
  RecordsActivitySkeleton,
  ResultsSkeleton,
} from "@/components/creative/creative-detail-skeletons";

/** First paint for creative detail — the same section skeletons the page
 *  streams into (D11), plus the details card's, which renders first. */
export default function CreativeDetailLoading() {
  return (
    <div className="space-y-6">
      <PagerSkeleton />

      {/* The details card, on the header's own container rule. */}
      <div className={cn(panelClass(), "@container space-y-5")}>
        <div className="grid grid-cols-1 @[40rem]:grid-cols-[180px_1fr] gap-6">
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
            <Skeleton className="h-8 w-72 max-w-full rounded-full" />
            <Skeleton className="h-10 w-full rounded-md" />
          </div>
        </div>
        <div className="space-y-3 border-t border-line pt-4">
          <Skeleton className="h-5 w-48" />
          <div className="grid grid-cols-1 gap-2 @[40rem]:grid-cols-2 @[56rem]:grid-cols-3 @min-[90rem]:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-11 rounded-md" />
            ))}
          </div>
        </div>
      </div>

      <Panel className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-9 w-64 max-w-full rounded-full" />
        </div>
        <ResultsSkeleton />
      </Panel>
      <AnalyticsBodySkeleton />

      <RecordsActivitySkeleton />
    </div>
  );
}
