import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";
import { dailyParams } from "@/lib/budget-redirect";

/** Analysis was removed in the 2026-12-24 rebuild; Daily answers for its month. */
export default async function BudgetAnalysisRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return brandRedirectKeepingQuery("/budget", dailyParams(await searchParams));
}
