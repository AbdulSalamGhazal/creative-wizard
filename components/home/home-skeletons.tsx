import { ChartCardSkeleton, KpiRowSkeleton } from "@/components/layout/page-skeletons";
import { panelClass } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

export function HomeAttentionSkeleton() {
  return (
    <div className={panelClass({ padding: "none" })}>
      <div className="border-b border-line px-4 py-2.5">
        <Skeleton className="h-5 w-32" />
      </div>
      <div className="space-y-3 px-4 py-3">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    </div>
  );
}

export function HomeFiguresSkeleton() {
  return (
    <>
      <KpiRowSkeleton count={4} cols="grid-cols-1 @xl/main:grid-cols-2 @5xl/main:grid-cols-4" />
      <div className="grid gap-4 @4xl/main:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @4xl/main:items-start">
        <HomeAttentionSkeleton />
        <ChartCardSkeleton />
      </div>
    </>
  );
}
