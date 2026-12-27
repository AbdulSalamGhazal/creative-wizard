import { PageShell } from "@/components/layout/page-shell";
import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { panelClass } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors Team: header with Invite, search, tabs and filters, the members' table, the invite panel. */
export default function TeamLoading() {
  return (
    <PageShell>
      <HeaderSkeleton subtitle right />
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 w-full rounded-full sm:w-64" />
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-32 rounded-full" />
        <Skeleton className="h-9 w-28 rounded-full" />
        <Skeleton className="h-9 w-28 rounded-full" />
      </div>
      <div className={`${panelClass({ padding: "none" })} px-2 pb-2 pt-1`}>
        <div className="flex h-10 items-center px-3">
          <Skeleton className="h-3 w-20" />
        </div>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex h-14 items-center gap-3 border-t border-line px-3">
            <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-40 max-w-full" />
              <Skeleton className="h-3 w-56 max-w-full" />
            </div>
            <Skeleton className="hidden h-6 w-16 rounded-full @xl/main:block" />
            <Skeleton className="hidden h-3 w-32 @3xl/main:block" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
        ))}
      </div>
      <div className={panelClass()}>
        <Skeleton className="h-4 w-36" />
        <div className="mt-4 grid gap-4 @2xl/main:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
        <Skeleton className="mt-4 h-16 w-full" />
      </div>
    </PageShell>
  );
}
