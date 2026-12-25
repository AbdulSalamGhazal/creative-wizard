import { ChartCardSkeleton, HeaderSkeleton, KpiRowSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the Plan page: the module header with its right-hand controls, then the setup card, the three targets, four smaller tiles, the sales mix, the breakdown, the riyal bars and the ROAS ladder. */
export default function Loading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow right />
      <Skeleton className="h-24 w-full rounded-lg" />
      <KpiRowSkeleton count={3} cols="grid-cols-1 @2xl/main:grid-cols-3" />
      <KpiRowSkeleton count={4} cols="grid-cols-2 @4xl/main:grid-cols-4" />
      <TableSkeleton rows={8} wide />
      <TableSkeleton rows={6} wide />
      <ChartCardSkeleton height="h-40" />
      <ChartCardSkeleton height="h-28" />
    </div>
  );
}
