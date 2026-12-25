"use client";

import { usePathname } from "@/lib/brand-nav";
import { LabSkeleton } from "./lab/lab-skeleton";
import { PlanSkeleton } from "./plan/plan-skeleton";
import { ResultsSkeleton } from "./results/results-skeleton";

/** While the module's setups load, the shape of the page being opened: the layout sits above all three. */
export function ModuleSkeleton() {
  const path = usePathname();
  if (path.startsWith("/price-structure/plan")) return <PlanSkeleton />;
  if (path.startsWith("/price-structure/results")) return <ResultsSkeleton />;
  return <LabSkeleton />;
}
