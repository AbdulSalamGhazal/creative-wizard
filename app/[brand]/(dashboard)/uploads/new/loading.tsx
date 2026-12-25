import { PageShell } from "@/components/layout/page-shell";
import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { panelClass } from "@/components/ui/panel";

/** One card: the dropzone, with the platform and the update switch beside it. */
export default function NewUploadLoading() {
  return (
    <PageShell>
      <HeaderSkeleton back />
      <div className={panelClass()}>
        <div className="grid grid-cols-1 gap-5 @3xl/main:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <Skeleton className="h-52 rounded-lg" />
          <div className="space-y-4">
            <Skeleton className="h-28 rounded-md" />
            <Skeleton className="h-20 rounded-md" />
          </div>
        </div>
      </div>
    </PageShell>
  );
}
