import { ChartCardSkeleton } from "@/components/layout/page-skeletons";
import { metricCardFrame } from "@/components/overview/metric-card";
import { panelClass } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function HomeAttentionSkeleton() {
  return (
    <div className={cn(panelClass(), "min-w-0 space-y-4")}>
      <Skeleton className="h-5 w-36" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-8 w-8 rounded-sm" />
          <Skeleton className="h-8 flex-1" />
        </div>
      ))}
    </div>
  );
}

export function HomeFiguresSkeleton() {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 @2xl/main:grid-cols-2 @4xl/main:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn(panelClass(), "space-y-4")}>
            <div className="flex items-center gap-2.5">
              <Skeleton className="h-8 w-8 rounded-sm" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="h-10 w-40" />
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-24 w-full" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-12 @4xl/main:items-start">
        <div className="min-w-0 @4xl/main:col-span-8">
          <ChartCardSkeleton />
        </div>
        <div className={cn(panelClass(), "min-w-0 space-y-5 @4xl/main:col-span-4")}>
          <Skeleton className="h-5 w-24" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      </div>
    </>
  );
}

/** The eight small figures, two abreast on a phone. */
export function HomeStatsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 @3xl/main:grid-cols-4 @min-[130rem]/main:grid-cols-8">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className={cn(metricCardFrame("card", "sm"), "min-h-[5.75rem]")}>
          <Skeleton className="h-4 w-24 max-w-full" />
          <Skeleton className="h-7 w-28 max-w-full" />
        </div>
      ))}
    </div>
  );
}
