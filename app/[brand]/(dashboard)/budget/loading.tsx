import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

/** Mirrors Daily's real order: the month bar and where the month stands → the
 *  three cards → what needs attention and the calendar beside the day's panel
 *  → the pace board's rows. */
export default function Loading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow />
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-10 w-56 rounded-full" />
          <Skeleton className="h-9 w-32 rounded-full" />
          <Skeleton className="ml-auto h-8 w-28 rounded-lg" />
        </div>
        <Skeleton className="h-4 w-full max-w-md rounded-sm" />
        <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn(panelClass(), "space-y-4")}>
              <div className="flex items-center gap-2">
                <Skeleton className="h-8 w-8 rounded-sm" />
                <Skeleton className="h-3 w-16" />
              </div>
              <Skeleton className="h-9 w-36" />
              <Skeleton className="h-2 w-full rounded-full" />
              <div className="grid grid-cols-3 gap-2">
                {[0, 1, 2].map((k) => (
                  <Skeleton key={k} className="h-14 rounded-md" />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="grid gap-4 @4xl/main:grid-cols-12 @4xl/main:items-start">
          <div className="space-y-4 @4xl/main:col-span-7">
            <div className={cn(panelClass(), "space-y-4")}>
              <Skeleton className="h-5 w-36" />
              {[0, 1].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-8 w-8 rounded-sm" />
                  <Skeleton className="h-4 flex-1" />
                </div>
              ))}
            </div>
            <div className={panelClass()}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <Skeleton className="h-5 w-52" />
                <Skeleton className="h-8 w-44 rounded-lg" />
              </div>
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {Array.from({ length: 35 }, (_, i) => (
                  <Skeleton key={i} className="h-14 rounded-md sm:h-16" />
                ))}
              </div>
            </div>
          </div>
          <div className={cn(panelClass(), "space-y-4 @4xl/main:col-span-5")}>
            <Skeleton className="h-5 w-44" />
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((k) => (
                <Skeleton key={k} className="h-14 rounded-md" />
              ))}
            </div>
            {Array.from({ length: 6 }, (_, k) => (
              <div key={k} className="flex justify-between gap-4">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        </div>
        <div className={cn(panelClass(), "space-y-5")}>
          <Skeleton className="h-5 w-40" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-2 flex-1 rounded-full" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
