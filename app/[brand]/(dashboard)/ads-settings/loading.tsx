import { PageShell } from "@/components/layout/page-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { HeaderSkeleton, TableSkeleton } from "@/components/layout/page-skeletons";

export default function AdsSettingsLoading() {
  return (
    <PageShell width="admin">
      <HeaderSkeleton />
      {/* Tab nav: Rate rules · Active window · Exclusions · Column names */}
      <div className="flex items-center gap-1 border-b border-line pb-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-7 w-24 rounded-md" />
        ))}
      </div>
      <TableSkeleton rows={6} wide />
    </PageShell>
  );
}
