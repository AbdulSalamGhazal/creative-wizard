import { HeaderSkeleton } from "@/components/layout/page-skeletons";
import { SetupBarSkeleton } from "@/components/price-structure/lab/lab-skeleton";
import { PlanBodySkeleton } from "@/components/price-structure/plan/plan-skeleton";

/** Mirrors the Plan page: the header with its action, the setup row, then the page. */
export default function Loading() {
  return (
    <div className="space-y-6">
      <HeaderSkeleton eyebrow right />
      <SetupBarSkeleton tools />
      <PlanBodySkeleton />
    </div>
  );
}
