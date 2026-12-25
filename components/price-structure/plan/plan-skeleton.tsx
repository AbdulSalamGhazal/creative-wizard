import { KpiRowSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** The Plan under its setup row: what it asks for beside the riyal bars and the ladder, the mix beside the breakdown. */
export function PlanBodySkeleton() {
  return (
    <>
      <div className="grid items-start gap-4 @4xl/main:grid-cols-12">
        <div className="space-y-4 rounded-lg bg-surface p-5 shadow-1 @4xl/main:col-span-8">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-14 w-full max-w-lg" />
          <KpiRowSkeleton variant="quiet" count={2} cols="grid-cols-1 @2xl/main:grid-cols-2" />
          <KpiRowSkeleton variant="quiet" count={6} cols="grid-cols-2 @2xl/main:grid-cols-3" />
        </div>
        <div className="space-y-4 @4xl/main:col-span-4">
          <Skeleton className="h-72 w-full rounded-lg" />
          <Skeleton className="h-44 w-full rounded-lg" />
        </div>
      </div>
      <div className="grid items-start gap-4 @4xl/main:grid-cols-12">
        <Skeleton className="h-96 rounded-lg @4xl/main:col-span-5" />
        <div className="min-w-0 @4xl/main:col-span-7">
          <TableSkeleton rows={8} wide />
        </div>
      </div>
    </>
  );
}
