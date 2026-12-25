import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

/** Mirrors the Plan page's view mode: the month bar → the targets beside the
 *  reserve and the extra costs → the split → the plan curve. */
export default function Loading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow />
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-10 w-56 rounded-full" />
          <Skeleton className="ml-auto h-8 w-28 rounded-lg" />
        </div>
        <div className="grid gap-4 @4xl/main:grid-cols-12 @4xl/main:items-start">
          <div className={cn(panelClass(), "space-y-4 @4xl/main:col-span-7")}>
            <Skeleton className="h-5 w-24" />
            <div className="grid gap-4 sm:grid-cols-2">
              {[0, 1].map((i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-8 w-44" />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-14 rounded-md" />
              ))}
            </div>
          </div>
          <div className="space-y-4 @4xl/main:col-span-5">
            {[1, 3].map((lines, i) => (
              <div key={i} className={cn(panelClass(), "space-y-3")}>
                <Skeleton className="h-5 w-28" />
                {Array.from({ length: lines }, (_, k) => (
                  <div key={k} className="flex justify-between gap-4">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-4 w-20" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className={cn(panelClass(), "space-y-4")}>
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-7 w-full rounded-md" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-2 flex-1 rounded-full" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
        <div className={cn(panelClass(), "space-y-4")}>
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-32 w-full rounded-md" />
        </div>
      </div>
    </div>
  );
}
