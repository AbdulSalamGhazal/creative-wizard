import { PageShell } from "@/components/layout/page-shell";
import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { panelClass } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the real page: header, view + bulk row, search + pills, a day's card. */
export default function Loading() {
  return (
    <PageShell width="admin">
      <HeaderSkeleton />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className="h-9 w-56 rounded-full" />
        <Skeleton className="h-8 w-56 rounded-md" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 w-full rounded-full sm:w-72" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-24 rounded-full" />
        ))}
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-20" />
        <div className={`${panelClass({ padding: "none" })} divide-y divide-line`}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex gap-3 px-4 py-3">
              <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-4 w-3/5" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </PageShell>
  );
}
