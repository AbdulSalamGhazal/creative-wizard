import { PageShell } from "@/components/layout/page-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { HeaderSkeleton } from "@/components/layout/page-skeletons";

/** Ads settings — the tab pills, then the tab's cards (Rate rules opens). */
export default function AdsSettingsLoading() {
  return (
    <PageShell width="admin">
      <HeaderSkeleton />
      <div className="flex items-center gap-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-28 rounded-full" />
        ))}
      </div>
      <div className="space-y-4">
        <Skeleton className="h-72 w-full rounded-lg" />
        <Skeleton className="h-80 w-full rounded-lg" />
      </div>
    </PageShell>
  );
}
