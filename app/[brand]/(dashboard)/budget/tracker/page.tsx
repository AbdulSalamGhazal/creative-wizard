import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";
import { dailyParams } from "@/lib/budget-redirect";

/** The Tracker merged into Pacing (2026-10-19); its board is on Daily. */
export default async function BudgetTrackerRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return brandRedirectKeepingQuery("/budget", dailyParams(await searchParams));
}
