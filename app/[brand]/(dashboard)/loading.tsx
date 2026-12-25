import { HomeFiguresSkeleton } from "@/components/home/home-skeletons";
import { HeaderSkeleton } from "@/components/layout/page-skeletons";

/** Home's first paint. It also covers any page beneath without its own. */
export default function HomeLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton subtitle right />
      <HomeFiguresSkeleton />
    </div>
  );
}
