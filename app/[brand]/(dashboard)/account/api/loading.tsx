import { PageShell } from "@/components/layout/page-shell";
import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { panelClass } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

/** The three steps, what it can read, and the connected apps. */
export default function Loading() {
  return (
    <PageShell width="admin">
      <HeaderSkeleton eyebrow />
      {[3, 6, 2].map((rows, i) => (
        <div key={i} className={panelClass()}>
          <Skeleton className="h-4 w-36" />
          <div className="mt-4 space-y-4">
            {Array.from({ length: rows }).map((_, j) => (
              <Skeleton key={j} className="h-5 w-full" />
            ))}
          </div>
        </div>
      ))}
    </PageShell>
  );
}
