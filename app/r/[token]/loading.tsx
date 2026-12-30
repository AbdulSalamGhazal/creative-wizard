import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors a public report: its head, then a block of figures and a chart. */
export default function PublicReportLoading() {
  return (
    <main data-module="reports" className="min-h-dvh px-[var(--gutter)] py-6 sm:py-10">
      <div className="mx-auto max-w-4xl overflow-hidden rounded-lg bg-surface shadow-1">
        <div className="space-y-3 px-5 py-5 sm:px-7">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-72 max-w-full" />
          <Skeleton className="h-4 w-56" />
        </div>
        <div className="grid grid-cols-2 gap-3 border-t border-line px-5 py-5 sm:grid-cols-3 sm:px-7">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-md" />
          ))}
        </div>
        <div className="border-t border-line px-5 py-5 sm:px-7">
          <Skeleton className="h-56 w-full rounded-md" />
        </div>
      </div>
    </main>
  );
}
