import { Skeleton } from "@/components/ui/skeleton";
import { metricCardFrame } from "@/components/overview/metric-card";
import { panelClass } from "@/components/ui/panel";

/**
 * The Dashboard's per-SECTION skeletons (D11, 2026-10). The page now streams:
 * the KPI tiles (≈7 of its 30-odd queries) render as soon as their numbers
 * are in, and the overview below follows — each section holds its place with
 * a skeleton of its own shape and height, so nothing jumps when it lands.
 * The route's `loading.tsx` composes the same pieces for the first paint.
 */

/** One KPI tile: label row, headline, and the per-platform breakdown bars. */
export function MetricCardSkeleton({ bars = 3 }: { bars?: number }) {
  return (
    <div className={metricCardFrame()}>
      {/* Heights measured against the real tile (176px with three bars at
          1280px): the label row is 17px, the display-size value 41px. A
          narrow (phone) tile stacks the chip under the label, as the real
          one does (W3). */}
      <div>
        <div className="flex h-[17px] items-center justify-between gap-2 @max-[12rem]:h-auto @max-[12rem]:flex-col @max-[12rem]:items-start @max-[12rem]:gap-1">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-4 w-12 rounded-full" />
        </div>
        <Skeleton className="mt-2 h-[41px] w-24" />
      </div>
      <ul className="space-y-1.5">
        {Array.from({ length: bars }).map((_, i) => (
          <li key={i} className="flex h-[16.5px] items-center gap-1.5">
            <Skeleton className="h-2 w-2 rounded-full" />
            <Skeleton className="h-2.5 w-[4.5rem]" />
            <Skeleton className="h-1.5 flex-1 rounded-full" />
            <Skeleton className="h-2.5 w-8" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The five headline tiles, in the tiles' own grid. */
export function DashboardMetricsSkeleton() {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 @xl/main:grid-cols-3 @4xl/main:grid-cols-5 gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <MetricCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

/** A Card with a title row and a body of the given height. */
function CardSkeleton({ body, title = "w-32" }: { body: string; title?: string }) {
  return (
    <div className="flex flex-col gap-4 rounded-lg bg-surface shadow-1 py-4">
      <div className="px-4">
        <Skeleton className={`h-4 ${title}`} />
      </div>
      <div className="px-4">
        <Skeleton className={`${body} w-full`} />
      </div>
    </div>
  );
}

/** What changed: one card, a title line and its rows. */
export function WhatChangedSkeleton() {
  return (
    <div className={`${panelClass()} space-y-4`} aria-hidden>
      <div className="flex flex-wrap justify-between gap-3">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-8 w-80 max-w-full rounded-full" />
      </div>
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

/**
 * The overview, section by section: the over-time chart beside the funnel
 * rates, the three mixes, What changed, the status flow beside spend by
 * rating, and the top-creatives table — each near the height it renders at.
 * The tiles above are exact, which is what keeps the page from jumping when
 * the overview lands below them.
 */
export function OverviewSectionSkeleton() {
  return (
    <section className="space-y-4" aria-hidden>
      <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-12">
        <div className="@4xl/main:col-span-8">
          <CardSkeleton body="h-[404px] sm:h-[382px]" title="w-44" />
        </div>
        <div className="@4xl/main:col-span-4">
          <CardSkeleton body="h-[382px]" title="w-28" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-3">
        <CardSkeleton body="h-[230px]" title="w-24" />
        <CardSkeleton body="h-[230px]" title="w-24" />
        <CardSkeleton body="h-[230px]" title="w-28" />
      </div>
      <WhatChangedSkeleton />
      <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-12">
        <div className="@4xl/main:col-span-7">
          <CardSkeleton body="h-[440px]" title="w-24" />
        </div>
        <div className="@4xl/main:col-span-5">
          <CardSkeleton body="h-[351px] lg:h-[440px]" title="w-36" />
        </div>
      </div>
      <div className={`${panelClass()} space-y-3`}>
        <Skeleton className="h-4 w-40" />
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-7 w-full" />
        ))}
      </div>
    </section>
  );
}
