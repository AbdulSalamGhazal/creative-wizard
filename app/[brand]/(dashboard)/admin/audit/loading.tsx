import { PageShell } from "@/components/layout/page-shell";
import { FilterBarSkeleton, HeaderSkeleton } from "@/components/layout/page-skeletons";
import { panelClass } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

/** Header, filter bar, the category pills, then the feed card with its three cards beside it. */
export default function AuditLoading() {
  return (
    <PageShell>
      <HeaderSkeleton subtitle />
      <FilterBarSkeleton />
      <div className="flex gap-1.5 overflow-hidden">
        {["w-12", "w-28", "w-24", "w-28", "w-24", "w-24"].map((w, i) => (
          <Skeleton key={i} className={`h-9 shrink-0 rounded-full ${w}`} />
        ))}
      </div>
      <div className="grid gap-4 @5xl/main:grid-cols-[minmax(0,1fr)_17rem]">
        <div className={panelClass()}>
          <Skeleton className="h-4 w-28" />
          <div className="mt-3 space-y-4">
            {Array.from({ length: 9 }).map((_, i) => (
              <div key={i} className="flex items-start gap-3">
                <Skeleton className="h-3 w-10 shrink-0" />
                <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-3.5 w-3/5" />
                  <Skeleton className="h-3 w-2/5" />
                  <Skeleton className="h-5 w-16 rounded-full @2xl/main:hidden" />
                </div>
                <Skeleton className="hidden h-6 w-20 shrink-0 rounded-full @2xl/main:block" />
              </div>
            ))}
          </div>
        </div>
        <div className="grid content-start gap-4 @2xl/main:max-@5xl/main:grid-cols-3">
          {[5, 4, 2].map((lines) => (
            <div key={lines} className={panelClass()}>
              <Skeleton className="h-4 w-24" />
              <div className="mt-4 space-y-4">
                {Array.from({ length: lines }).map((_, i) => (
                  <Skeleton key={i} className="h-6 w-full" />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </PageShell>
  );
}
