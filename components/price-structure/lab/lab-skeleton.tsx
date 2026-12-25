import { ChartCardSkeleton, HeaderSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** The setup row under a Pricing page's title: the setup menu, then the page's own controls. */
export function SetupBarSkeleton({ tools = false }: { tools?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Skeleton className="h-10 w-52 rounded-full" />
      {tools && <Skeleton className="h-10 w-40 rounded-full" />}
      {tools && <Skeleton className="ml-auto h-9 w-64 rounded-full" />}
    </div>
  );
}

/** The Lab under its setup row: the products beside the targets, the prices and the offers, then the table. */
export function LabBodySkeleton() {
  return (
    <>
      <div className="grid items-start gap-4 @4xl/main:grid-cols-12">
        <div className="@4xl/main:col-span-5">
          <ChartCardSkeleton height="h-80" />
        </div>
        <div className="space-y-4 @4xl/main:col-span-7">
          <ChartCardSkeleton height="h-32" />
          <ChartCardSkeleton height="h-64" />
          <ChartCardSkeleton height="h-80" />
        </div>
      </div>
      <TableSkeleton rows={6} />
    </>
  );
}

/** Mirrors the Lab. */
export function LabSkeleton() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow right />
      <SetupBarSkeleton />
      <LabBodySkeleton />
    </div>
  );
}
