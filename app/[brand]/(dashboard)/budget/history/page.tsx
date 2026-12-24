import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";
import { dailyParams } from "@/lib/budget-redirect";

/** The old History address: a month's history is on its Plan page. */
export default async function BudgetHistoryRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { month } = dailyParams(await searchParams);
  return brandRedirectKeepingQuery("/budget/plan", { month });
}
