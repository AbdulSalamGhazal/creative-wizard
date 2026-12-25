import { HeaderSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Upload ads — the titled history, then the clean-up card. */
export default function UploadsLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton back right />
      {/* One row more than the list shows: its title row is in the card. */}
      <TableSkeleton rows={7} wide />
      <Skeleton className="h-36 rounded-lg" />
    </div>
  );
}
