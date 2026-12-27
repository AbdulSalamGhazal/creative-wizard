import { auth, can } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { todayIso } from "@/lib/date-presets";
// Month 01-12 only — `2026-13` must fall back to the current month, not
// produce a nonsense one. One regex, in the validators.
import { resolveBudgetMonth } from "@/validators/budget";
import {
  firstPlanRevision,
  getBudgetMonth,
  listPlanRevisionSummaries,
  pastResults,
  plannedMonths,
  spentCells,
} from "@/db/queries/budget";
import { costWindow, extraCostsInRange } from "@/db/queries/budget-costs";
import { monthEndIso, monthStartIso } from "@/lib/budget";
import { BudgetPlanEditor } from "@/components/budget/budget-plan-editor";

export const dynamic = "force-dynamic";

export const metadata = { title: "Budget · Plan" };

/**
 * Budget Plan — the month's plan: money per platform and stage, the revenue
 * target, the reserve, the curve over its days, and the extra costs beside it.
 * While it is edited, each platform and stage shows what it reported in the
 * last full month or the last 30 days (Studio as drawn, 2026-12-27), and a
 * running month what it has spent so far. Viewing is open to any
 * brand member; every edit needs budget.manage, is audited, and leaves a
 * revision that can be inspected and restored.
 */
export default async function BudgetPlanPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const refused = await refusePage("/budget/plan", "Budget · Plan");
  if (refused) return refused;

  const sp = await searchParams;
  const today = todayIso();
  const month = resolveBudgetMonth(sp.month, today);

  const user = await auth();
  const canManage = user ? can(user, "budget.manage") : false;
  const brand = await getActiveAccountId();
  const running = today.slice(0, 7) === month;
  const [data, months, revisions, firstRevision, costs, costMonths, spent, past] = await Promise.all([
    getBudgetMonth(month),
    plannedMonths(),
    // Summaries only — the drawer loads a revision's snapshot when it's
    // picked (D14), instead of the page shipping all of them.
    listPlanRevisionSummaries(month),
    firstPlanRevision(month),
    extraCostsInRange(monthStartIso(month), monthEndIso(month)),
    // Only whoever can add a cost needs to know what each month still holds.
    canManage ? costWindow(month, today) : { from: month, months: [] },
    canManage && running ? spentCells(month) : null,
    canManage ? pastResults(month, today) : null,
  ]);

  // The empty state's "Copy <month>'s plan" needs only the month's NAME —
  // the copy itself reads the plan server-side. (Its plan used to be fetched
  // here for "start from shares", removed 2026-09.)
  const seedMonth = months.find((m) => m < month) ?? null;

  return (
    <PageShell>
      {/* Keyed by month: switching months must NEVER carry a draft across and
          save September's plan into October. The month bar is also locked
          while editing — belt and braces. */}
      <BudgetPlanEditor
        key={month}
        month={month}
        today={today}
        data={data}
        plannedMonths={months}
        seedMonth={seedMonth}
        revisions={revisions}
        firstRevision={firstRevision}
        costs={costs}
        costMonths={costMonths}
        spent={spent}
        past={past}
        me={user ? { name: user.name ?? user.email, avatarUrl: user.avatarUrl ?? null } : null}
        canManage={canManage}
        brand={brand}
      />
    </PageShell>
  );
}
