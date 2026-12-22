import Link from "@/components/nav/link";
import { ArrowLeft } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { panelClass } from "@/components/ui/panel";

/**
 * Creative detail's per-SECTION skeletons (D11, 2026-10). The page streams:
 * the editable header renders as soon as the creative and its status are in,
 * and the pager, the analytics and the records/activity follow — each holding
 * its place at its own height. `loading.tsx` composes the same pieces.
 */

/** The pager row. The Back link is real — it works while the sequence loads. */
export function PagerSkeleton({ backHref }: { backHref?: string }) {
  return (
    <div className="flex h-[34px] items-center justify-between gap-3">
      {backHref ? (
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 text-xs text-ink-3 hover:text-ink transition-colors"
        >
          <ArrowLeft className="w-3 h-3" />
          Back to Library
        </Link>
      ) : (
        <Skeleton className="h-4 w-28" />
      )}
      <Skeleton className="h-[34px] w-[8.5rem] rounded-md" />
    </div>
  );
}

/** One headline tile without a breakdown (the detail page's tiles). */
function TileSkeleton() {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface p-4 flex flex-col gap-3.5">
      <div>
        <div className="flex h-[17px] items-center justify-between gap-2">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-4 w-12 rounded-full" />
        </div>
        <Skeleton className="mt-2 h-[41px] w-24" />
      </div>
    </div>
  );
}

/**
 * Inside the Analytics card: five tiles, the over-time chart, the campaigns
 * table. Heights measured against the real sections (tiles 100px; chart 364px
 * at 1280px, 496px at 375px; campaigns 228 / 213px).
 */
export function AnalyticsBodySkeleton({ tiles = 5 }: { tiles?: 5 | 7 } = {}) {
  return (
    <>
      <div
        className={
          tiles === 7
            ? "grid grid-cols-2 @xl/main:grid-cols-4 @5xl/main:grid-cols-7 gap-3"
            : "grid grid-cols-2 @xl/main:grid-cols-3 @4xl/main:grid-cols-5 gap-3"
        }
      >
        {Array.from({ length: tiles }).map((_, i) => (
          <TileSkeleton key={i} />
        ))}
      </div>
      {/* Platforms: one card per platform (2026-12) */}
      <div className="space-y-3">
        <Skeleton className="h-4 w-24" />
        <div className="grid grid-cols-1 @xl/main:grid-cols-2 @5xl/main:grid-cols-4 gap-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className={`${panelClass({ padding: "sm" })} space-y-3`}>
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-5 w-14 rounded-full" />
              </div>
              <div className="grid grid-cols-3 gap-x-3 gap-y-2">
                {Array.from({ length: 5 }).map((__, j) => (
                  <div key={j} className="space-y-1">
                    <Skeleton className="h-3 w-12" />
                    <Skeleton className="h-4 w-14" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className={`${panelClass()} space-y-3`}>
        <Skeleton className="h-4 w-44" />
        <Skeleton className="h-[434px] lg:h-[302px] w-full" />
      </div>
      {/* Fatigue: per platform + all platforms */}
      <div>
        <Skeleton className="h-4 w-20 mb-3" />
        <div className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="h-9 border-b border-line bg-surface-2/40" />
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="px-3 py-3 border-b border-line last:border-b-0">
              <Skeleton className="h-8 w-full" />
            </div>
          ))}
        </div>
      </div>
      <div>
        <Skeleton className="h-4 w-24 mb-3" />
        <div className="h-[185px] lg:h-[200px] rounded-lg border border-line bg-surface overflow-hidden">
          <div className="h-9 border-b border-line bg-surface-2/40" />
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="px-3 py-2.5 border-b border-line last:border-b-0">
              <Skeleton className="h-5 w-3/4" />
            </div>
          ))}
        </div>
      </div>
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
