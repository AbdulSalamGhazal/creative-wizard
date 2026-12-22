import { Skeleton } from "@/components/ui/skeleton";
import {
  FilterBarSkeleton,
  HeaderSkeleton,
  TableSkeleton,
} from "@/components/layout/page-skeletons";

export default function FatigueLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow right />
      <FilterBarSkeleton />
      {/* Fatigue summary strip */}
      <Skeleton className="h-24 w-full rounded-lg" />
      <TableSkeleton rows={8} wide />
    </div>
  );
}
