import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";
import { dailyParams } from "@/lib/budget-redirect";

/** The first Daily address (2026-09); Daily is the Budget index now. */
export default async function BudgetOldDailyRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return brandRedirectKeepingQuery("/budget", dailyParams(await searchParams));
}
