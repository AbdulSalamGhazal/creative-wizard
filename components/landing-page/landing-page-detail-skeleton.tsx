import { Skeleton } from "@/components/ui/skeleton";
import { AnalyticsBodySkeleton } from "@/components/creative/creative-detail-skeletons";

/** The streamed analytics body's shape: the creative page's (tiles, chart,
 *  campaigns table), then the Creatives table under it. */
export function LandingPageBodySkeleton() {
  return (
    <>
      {/* Seven tiles: the five plus CPM and CvR (11.9) */}
      <AnalyticsBodySkeleton tiles={7} />
      <Skeleton className="h-[230px] w-full rounded-lg" />
    </>
  );
}
