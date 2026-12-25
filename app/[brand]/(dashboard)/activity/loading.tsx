import { PageShell } from "@/components/layout/page-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { panelClass } from "@/components/ui/panel";

/**
 * Mirrors the real page inside its admin lane: the header with the
 * Everyone | Mine switch → the search + chips bar → day groups, each a run
 * card with its anchor line and comment rows.
 */
export default function ActivityLoading() {
  return (
    <PageShell width="admin">
      <HeaderSkeleton right />
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 w-full rounded-full sm:w-72" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-24 rounded-full" />
        ))}
      </div>
      <div className="space-y-4">
        {[3, 1, 2].map((rows, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-4 w-20" />
            <div className={panelClass({ padding: "none" })}>
              <div className="px-4 pt-3 pb-1">
                <Skeleton className="h-4 w-48" />
              </div>
              {Array.from({ length: rows }).map((_, j) => (
                <div key={j} className="flex gap-3 px-4 py-3">
                  <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3 w-40" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-2/3" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </PageShell>
  );
}
