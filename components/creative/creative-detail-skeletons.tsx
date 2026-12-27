import Link from "@/components/nav/link";
import { ArrowLeft } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

/**
 * Creative detail's per-SECTION skeletons (D11, 2026-10). The page streams:
 * the editable header renders as soon as the creative and its status are in,
 * and the pager, the analytics and the records/activity follow — each holding
 * its place at its own height. `loading.tsx` composes the same pieces.
 */

/** The pager row. The Back link is real — it works while the sequence loads. */
export function PagerSkeleton({ backHref }: { backHref?: string }) {
  return (
    <div className="flex h-9 items-center justify-between gap-3">
      {backHref ? (
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-2 hover:text-ink transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Library
        </Link>
      ) : (
        <Skeleton className="h-4 w-28" />
      )}
      <Skeleton className="h-9 w-36 rounded-full" />
    </div>
  );
}

/** One headline tile without a breakdown; `quiet` sits inside a card. */
function TileSkeleton({ quiet = false }: { quiet?: boolean }) {
  return (
    <div className={cn("min-w-0 rounded-lg", quiet ? "bg-surface-2 p-3" : "bg-surface p-4 shadow-1")}>
      <div className="flex h-[17px] items-center justify-between gap-2">
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="h-4 w-12 rounded-full" />
      </div>
      <Skeleton className={quiet ? "mt-1.5 h-8 w-24" : "mt-2 h-[41px] w-24"} />
    </div>
  );
}

/** The Results card's body: five tiles, the Rate line, then the chart. */
export function ResultsSkeleton() {
  return (
    <>
      <div className="grid grid-cols-2 @xl/main:grid-cols-3 @4xl/main:grid-cols-5 gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <TileSkeleton key={i} quiet />
        ))}
      </div>
      <Skeleton className="h-5 w-64 max-w-full rounded-full" />
      <div className="space-y-3 border-t border-line pt-4">
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-[434px] lg:h-[302px] w-full" />
      </div>
    </>
  );
}

/** A section heading over a table card. */
function TableSectionSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-3">
      <Skeleton className="h-5 w-32" />
      <div className="overflow-hidden rounded-lg bg-surface p-2 shadow-1">
        {Array.from({ length: rows + 1 }).map((_, i) => (
          <div key={i} className="border-b border-line px-3 py-3 last:border-b-0">
            <Skeleton className={i === 0 ? "h-3.5 w-full" : "h-5 w-full"} />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Under the results: the platform cards, fatigue and the ad sets. A landing
 * page leads with its own seven tiles (`tiles`) and the chart in its own card.
 */
export function AnalyticsBodySkeleton({ tiles }: { tiles?: 7 } = {}) {
  return (
    <>
      {tiles && (
        <>
          <div className="grid grid-cols-2 @xl/main:grid-cols-4 @5xl/main:grid-cols-7 gap-3">
            {Array.from({ length: tiles }).map((_, i) => (
              <TileSkeleton key={i} />
            ))}
          </div>
          <div className={`${panelClass()} space-y-3`}>
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-[434px] lg:h-[302px] w-full" />
          </div>
        </>
      )}
      {!tiles && (
        <>
          <div className="space-y-3">
            <Skeleton className="h-5 w-52" />
            <div className="grid grid-cols-1 gap-3 @lg/main:grid-cols-[repeat(auto-fit,minmax(11.5rem,1fr))]">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className={`${panelClass()} space-y-3`}>
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-10 w-20" />
                  <Skeleton className="h-32 w-full" />
                </div>
              ))}
            </div>
          </div>
          <TableSectionSkeleton rows={4} />
        </>
      )}
      <TableSectionSkeleton rows={4} />
    </>
  );
}

/** The records block (collapsed by default). The activity feed that sat
 *  under it moved to the rail's Activity (2026-11-07). */
export function RecordsActivitySkeleton() {
  return (
    <div className={`${panelClass({ padding: "none" })} px-4 py-3 flex items-center justify-between`}>
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-4 w-16" />
    </div>
  );
}
