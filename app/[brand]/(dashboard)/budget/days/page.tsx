import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";
import { dailyParams } from "@/lib/budget-redirect";

/** The day page (2026-11-14 to 2026-12-24) merged with Today at /budget. */
export default async function BudgetDaysRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return brandRedirectKeepingQuery("/budget", dailyParams(await searchParams));
}
