import { PageShell } from "@/components/layout/page-shell";
import { FilterBarSkeleton, HeaderSkeleton } from "@/components/layout/page-skeletons";
import { panelClass } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

/** Header, filter bar, then the feed card with the categories beside it. */
export default function AuditLoading() {
  return (
    <PageShell>
      <HeaderSkeleton subtitle />
      <FilterBarSkeleton />
      <div className="grid gap-4 @5xl/main:grid-cols-[minmax(0,1fr)_17rem]">
        <div className={panelClass()}>
          <Skeleton className="h-4 w-28" />
          <div className="mt-3 space-y-4">
            {Array.from({ length: 9 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-3 w-10 shrink-0" />
                <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-3.5 w-3/5" />
                  <Skeleton className="h-3 w-2/5" />
                </div>
                <Skeleton className="h-6 w-20 shrink-0 rounded-full" />
              </div>
            ))}
          </div>
        </div>
        <div className={`${panelClass()} hidden self-start @5xl/main:block`}>
          <Skeleton className="h-4 w-24" />
          <div className="mt-4 space-y-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </div>
        </div>
      </div>
    </PageShell>
  );
}
