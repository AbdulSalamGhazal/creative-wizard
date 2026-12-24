import { HeaderSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function StoreProductCostsLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow />
      {/* The Products | Ad costs switch, then the list. */}
      <Skeleton className="h-8 w-40" />
      <TableSkeleton rows={10} />
    </div>
  );
}
