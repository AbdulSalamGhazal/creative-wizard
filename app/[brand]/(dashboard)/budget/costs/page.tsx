import { auth, can } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";
import { todayIso } from "@/lib/date-presets";
import { monthKey } from "@/lib/budget";
import { extraCostFiltersSchema } from "@/validators/budget-costs";
import { getUsdToSarRate } from "@/db/queries/budget";
import { costWindow, listExtraCosts } from "@/db/queries/budget-costs";
import { BudgetCosts } from "@/components/budget/budget-costs";

export const dynamic = "force-dynamic";

export const metadata = { title: "Budget · Extra costs" };

/**
 * Budget → Extra costs (2026-12-24): influencer deals, partnership ads and
 * anything else no ad platform reports, across every month, planned against
 * paid. Open to any brand member; adding and changing needs budget.manage.
 */
export default async function BudgetCostsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const refused = await refusePage("/budget/costs", "Budget · Extra costs");
  if (refused) return refused;

  const filters = extraCostFiltersSchema.parse(await searchParams);
  const today = todayIso();
  const [costs, rate, user, brand] = await Promise.all([
    listExtraCosts(),
    getUsdToSarRate(),
    auth(),
    getActiveAccountId(),
  ]);
  const canManage = user ? can(user, "budget.manage") : false;
  const month = monthKey(today);
  // How far back an edited cost's months still say what the plan holds.
  const floor = `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;
  const earliest = costs.reduce((m, c) => {
    const first = c.days[0]?.date.slice(0, 7) ?? m;
    return first < m ? first : m;
  }, month);
  const window = canManage
    ? await costWindow(earliest < floor ? floor : earliest, today)
    : { from: month, months: [] };

  return (
    <PageShell>
      <PageHeader eyebrow="Budget" title="Extra costs" />
      <BudgetCosts
        costs={costs}
        filters={filters}
        today={today}
        rate={rate}
        window={window}
        canManage={canManage}
        brand={brand}
      />
    </PageShell>
  );
}
