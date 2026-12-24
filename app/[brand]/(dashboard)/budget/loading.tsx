import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

/** Mirrors Daily's real order: the month bar and its day count → the three
 *  cards → the calendar beside the day's panel, what needs attention and the
 *  upload dates → the pace board's rows. */
export default function Loading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow />
      <div className="space-y-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-8 w-56 rounded-md" />
            <Skeleton className="h-8 w-40 rounded-md" />
          </div>
          <Skeleton className="h-3 w-64 rounded-sm" />
        </div>
        <div className="grid grid-cols-1 gap-3 @2xl/main:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-3 rounded-lg border border-line bg-surface px-4 py-3">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-9 w-32" />
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-2 w-full rounded-full" />
              <Skeleton className="h-3 w-48" />
            </div>
          ))}
        </div>
        <div className="grid gap-4 @4xl/main:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @4xl/main:items-start">
          <div className="space-y-2">
            <Skeleton className="h-8 w-44 rounded-md" />
            <div className={panelClass({ padding: "sm" })}>
              <div className="grid grid-cols-7 gap-1">
                {Array.from({ length: 35 }, (_, i) => (
                  <Skeleton key={i} className="h-14 rounded-md sm:h-16" />
                ))}
              </div>
            </div>
          </div>
          <div className="space-y-4">
            {[6, 2, 3].map((lines, i) => (
              <div key={i} className={cn(panelClass(), "space-y-3")}>
                <Skeleton className="h-4 w-32" />
                {Array.from({ length: lines }, (_, k) => (
                  <div key={k} className="flex justify-between gap-4">
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className={panelClass({ padding: "none" })}>
          <div className="border-b border-line px-4 py-2.5">
            <Skeleton className="h-4 w-24" />
          </div>
          <div className="divide-y divide-line">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-2 px-4 py-3">
                <div className="flex items-center gap-4">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-2 flex-1 rounded-full" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <div className="flex items-center gap-4 pl-5">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-1.5 flex-1 rounded-full" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
