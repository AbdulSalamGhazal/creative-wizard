import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the list: the header, the New report button, then one row per report. */
export default function ReportsLoading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton />
      <div className="space-y-3">
        <div className="flex justify-end">
          <Skeleton className="h-10 w-36 rounded-md" />
        </div>
        <div className="space-y-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 rounded-lg bg-surface px-4 py-3 shadow-1 sm:px-5">
              <Skeleton className="h-9 w-9 rounded-sm" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-3 w-32" />
              </div>
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-5 w-16" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
