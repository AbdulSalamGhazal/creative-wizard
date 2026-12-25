import { requirePriceStructureAccess, VIEW_PERM } from "@/lib/price-structure-access";
import { can, refusable } from "@/lib/auth";
import { AccessRefused } from "@/components/layout/access-refused";
import { budgetPlansForMonths, getUsdToSarRate, plannedMonths } from "@/db/queries/budget";
import { committedSetups, versionNameFor } from "@/db/queries/price-structure";
import { budgetDaysOf, commitBaseOf } from "@/lib/budget-commit";
import { getActiveAccountId } from "@/lib/tenant";
import { PageShell } from "@/components/layout/page-shell";
import { PlanView } from "@/components/price-structure/plan/plan-view";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** "Plan · {version}" so two tabs on two versions are told apart (brief §6.0). */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }) {
  const name = await versionNameFor(pick((await searchParams).v));
  return { title: name ? `Pricing · Plan · ${name}` : "Pricing · Plan" };
}

/** Budget's targets per day, and the setups that were ever committed to it; nothing is read until one was. */
async function budgetSide(brand: string) {
  const committed = await committedSetups(brand);
  if (committed.length === 0) return { committed, days: [] };
  const rate = await getUsdToSarRate();
  const rows = await budgetPlansForMonths(await plannedMonths());
  return { committed, days: rows.flatMap((r) => budgetDaysOf(commitBaseOf(r, rate))).filter((d) => d.spendUsd > 0 || d.revenueSar > 0) };
}

/** Plan: volume, mix and ad spend. The open setup and Budget's extra costs are held by the module's layout; this reads what Budget holds. */
export default async function Page() {
  const allowed = await refusable(() => requirePriceStructureAccess());
  if (!allowed) return <AccessRefused page="Pricing" perm={VIEW_PERM} />;
  const brand = await getActiveAccountId();
  return (
    <PageShell>
      <PlanView budget={{ ...(await budgetSide(brand)), brand, canCommit: can(allowed.user, "budget.manage") }} />
    </PageShell>
  );
}
