import { Skeleton } from "@/components/ui/skeleton";
import { metricCardFrame } from "@/components/overview/metric-card";
import { panelClass } from "@/components/ui/panel";

/**
 * Shared skeleton building blocks for per-route `loading.tsx` files. They
 * mirror the shapes produced by PageShell / PageHeader / the filter bars and
 * DataTable, so a route's tailored skeleton is a short composition instead of a
 * hand-rolled copy that drifts from the real page.
 */

/** In-flow sticky filter-bar placeholder (summary / campaigns / library). */
export function FilterBarSkeleton() {
  return (
    <div className="mx-[calc(var(--gutter)*-1)] px-[var(--gutter)] py-3">
      <div className="flex items-center gap-2 flex-wrap">
        {/* The search box takes the phone's first row, then its pills — as the
            real bar does; five equal pills stood three rows tall there. */}
        <Skeleton className="h-9 w-full rounded-full sm:w-56" />
        <Skeleton className="h-9 w-28 rounded-full" />
        <Skeleton className="h-9 w-28 rounded-full" />
        <Skeleton className="hidden h-9 w-28 rounded-full sm:block" />
      </div>
    </div>
  );
}

interface HeaderSkeletonProps {
  eyebrow?: boolean;
  back?: boolean;
  subtitle?: boolean;
  right?: boolean;
}

/** PageHeader placeholder — eyebrow/back + title + optional subtitle + right slot. */
/** The in-page tab row (Library, Upload ads, Upload orders). */
export function TabRowSkeleton({ tabs = 2 }: { tabs?: number }) {
  return (
    <div className="flex items-center gap-1.5">
      {Array.from({ length: tabs }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-24 rounded-full" />
      ))}
    </div>
  );
}

export function HeaderSkeleton({
  eyebrow,
  back,
  subtitle,
  right,
}: HeaderSkeletonProps) {
  return (
    <div className="flex items-end justify-between flex-wrap gap-3">
      <div>
        {/* One bar per line the header draws (a back link AND an eyebrow is
            two lines — campaign detail, New store upload), each as tall as
            the real line: the back link's line box is 21px (measured, real
            fonts). One 20px bar for both let the title jump 9–28px. */}
        {back && (
          <div className="mb-2 flex h-[21px] items-center">
            <Skeleton className="h-3 w-24" />
          </div>
        )}
        {eyebrow && <Skeleton className="h-3 w-20 mb-2" />}
        <Skeleton className="h-9 w-64" />
        {subtitle && <Skeleton className="h-3 w-72 mt-2" />}
      </div>
      {right && <Skeleton className="h-9 w-48 rounded-full" />}
    </div>
  );
}

/** A row of KPI tiles. Defaults to the 2 / sm:3 / lg:5 gap-3 grid; pass `cols`
 *  to mirror a different breakpoint set (funnel = 7, campaign detail = 4).
 *  Each tile is drawn in the real tile's own frame (`metricCardFrame`, R-110)
 *  so the swap is a fill-in, not a corner/border jump. */
export function KpiRowSkeleton({
  count = 5,
  cols = "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5",
  variant = "card",
}: {
  count?: number;
  cols?: string;
  variant?: "card" | "quiet";
}) {
  return (
    <div className={`grid ${cols} gap-3`}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={metricCardFrame(variant)}>
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-2 w-28" />
        </div>
      ))}
    </div>
  );
}

/** A bordered card wrapping a titled chart placeholder. */
export function ChartCardSkeleton({ height = "h-64" }: { height?: string }) {
  return (
    <div className={`${panelClass()} space-y-3`}>
      <Skeleton className="h-4 w-40" />
      <Skeleton className={`${height} w-full`} />
    </div>
  );
}

/** A table placeholder — header strip + N rows inside the surface card. */
export function TableSkeleton({
  rows = 8,
  wide = false,
}: {
  rows?: number;
  wide?: boolean;
}) {
  return (
    <div className={`${panelClass({ padding: "none" })} overflow-hidden`}>
      <div className="flex h-11 items-center px-5">
        <Skeleton className="h-3 w-40" />
      </div>
      <div className="px-2 pb-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex h-11 items-center border-t border-line px-3">
            <Skeleton className={wide ? "h-5 w-full" : "h-5 w-3/4"} />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A form placeholder — N label + input pairs (the house `Field` shape) and the
 * submit row; `card` wraps it in the bordered surface a carded form uses.
 */
export function FormSkeleton({
  fields = 4,
  card = false,
}: {
  fields?: number;
  card?: boolean;
}) {
  return (
    <div
      className={
        card
          ? `${panelClass()} space-y-4`
          : "space-y-5"
      }
    >
      {Array.from({ length: fields }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-10 w-full rounded-md" />
        </div>
      ))}
      <Skeleton className="h-10 w-32 rounded-md" />
    </div>
  );
}

/** An upload surface placeholder — the dropzone, then the option row under it. */
export function DropzoneSkeleton({ options = false }: { options?: boolean }) {
  return (
    <div className="space-y-4">
      <Skeleton className="h-48 w-full rounded-lg" />
      {options && <Skeleton className="h-10 w-full rounded-md" />}
    </div>
  );
}
