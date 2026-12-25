import {
  FilterBarSkeleton,
  HeaderSkeleton,
} from "@/components/layout/page-skeletons";
import {
  DashboardMetricsSkeleton,
  OverviewSectionSkeleton,
} from "@/components/overview/dashboard-skeletons";

/** The Overview's first paint — the same section skeletons the page streams
 *  into (D11), so the hand-off from route loading to streaming is seamless. */
export default function OverviewLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton right />
      <FilterBarSkeleton />
      <DashboardMetricsSkeleton />
      <OverviewSectionSkeleton />
    </div>
  );
}
