import { HeaderSkeleton, KpiRowSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors a report: header and actions, its settings bar, the document, the versions panel. */
export default function ReportLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton back right />
      <Skeleton className="h-20 w-full rounded-lg" />
      <div className="grid items-start gap-[var(--gutter)] @4xl/main:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="overflow-hidden rounded-lg bg-surface shadow-1">
          <div className="space-y-3 px-5 py-5 sm:px-7">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-8 w-72 max-w-full" />
            <Skeleton className="h-4 w-56" />
          </div>
          <div className="space-y-3 border-t border-line px-5 py-5 sm:px-7">
            <Skeleton className="h-5 w-32" />
            <KpiRowSkeleton cols="grid-cols-2 sm:grid-cols-3" count={6} />
          </div>
          <div className="space-y-3 border-t border-line px-5 py-5 sm:px-7">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-56 w-full rounded-md" />
          </div>
        </div>
        <div className="space-y-2 rounded-lg bg-surface p-3 shadow-1">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-12 w-full rounded-md" />
          <Skeleton className="h-12 w-full rounded-md" />
        </div>
      </div>
    </div>
  );
}
