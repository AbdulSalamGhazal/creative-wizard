import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";
import { dailyParams } from "@/lib/budget-redirect";

/** Pacing became Analysis (2026-11-14), which was removed (2026-12-24). */
export default async function BudgetPacingRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return brandRedirectKeepingQuery("/budget", dailyParams(await searchParams));
}
