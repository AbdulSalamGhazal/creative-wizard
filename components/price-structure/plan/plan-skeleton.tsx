import { ChartCardSkeleton, HeaderSkeleton, KpiRowSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { SetupBarSkeleton } from "../lab/lab-skeleton";

/** The Plan under its setup row: what it asks for beside the riyal bars and the ladder, the mix beside the breakdown. */
export function PlanBodySkeleton() {
  return (
    <>
      <div className="grid items-start gap-4 @4xl/main:grid-cols-12">
        <div className="space-y-4 rounded-lg bg-surface p-5 shadow-1 @4xl/main:col-span-8">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-14 w-full max-w-lg" />
          <KpiRowSkeleton variant="quiet" count={2} cols="grid-cols-1 @2xl/main:grid-cols-2" />
          <KpiRowSkeleton variant="quiet" count={6} cols="grid-cols-2 @2xl/main:grid-cols-3 @min-[130rem]/main:grid-cols-6" />
        </div>
        <div className="space-y-4 @4xl/main:col-span-4">
          <ChartCardSkeleton height="h-56" />
          <ChartCardSkeleton height="h-28" />
        </div>
      </div>
      <div className="grid items-start gap-4 @4xl/main:grid-cols-12">
        <div className="@4xl/main:col-span-6">
          <ChartCardSkeleton height="h-80" />
        </div>
        <div className="min-w-0 @4xl/main:col-span-6">
          <TableSkeleton rows={8} wide />
        </div>
      </div>
    </>
  );
}

/** Mirrors the Plan page: the header with its action, the setup row, then the page. */
export function PlanSkeleton() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow right />
      <SetupBarSkeleton tools />
      <PlanBodySkeleton />
    </div>
  );
}
