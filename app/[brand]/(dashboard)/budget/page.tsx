import { auth, can } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";
import { todayIso } from "@/lib/date-presets";
import { isValidIsoDate, monthEndIso, monthStartIso } from "@/lib/budget";
import { ALL_PLATFORMS } from "@/lib/palette";
import {
  DAILY_VIEWS,
  PACING_BOARDS,
  PACING_GROUPS,
  PACING_RANKS,
  dailyViewSchema,
  resolveBudgetMonth,
} from "@/validators/budget";
import {
  budgetPacingSeries,
  budgetPlansForMonths,
  getUsdToSarRate,
  plannedMonths,
} from "@/db/queries/budget";
import { extraCostsInRange } from "@/db/queries/budget-costs";
import { platformHorizons, storeDataHorizon } from "@/db/queries/series-bounds";
import { resolveFilterPrefs } from "@/db/queries/user-prefs";
import { BudgetDaily } from "@/components/budget/budget-daily";
import { CommentAnchor } from "@/components/comments/comment-anchor-context";

export const dynamic = "force-dynamic";

export const metadata = { title: "Budget · Daily" };

/**
 * Budget → Daily (2026-12-24, Today and Daily merged): the month for the
 * person spending it — three cards, the days with today picked, what needs a
 * decision, and the pace board. Every number is `buildRangeModel` over one
 * month's scan, its plan and its extra costs. Actuals are RAW (no exclusion
 * filtering — standing decision, see db/queries/budget.ts). Viewing is open to
 * any signed-in brand member; editing is behind budget.manage.
 *
 * `?month=`, `?day=` and `?platforms=` make a link; the view controls are
 * remembered per user per brand.
 */
export default async function BudgetDailyPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; day?: string; platforms?: string }>;
}) {
  const refused = await refusePage("/budget", "Budget · Daily");
  if (refused) return refused;

  const sp = await searchParams;
  const today = todayIso();
  // A day link carries its own month.
  const dayParam = sp.day && isValidIsoDate(sp.day) ? sp.day : null;
  const month = resolveBudgetMonth(sp.month ?? dayParam?.slice(0, 7), today);
  const from = monthStartIso(month);
  const to = monthEndIso(month);
  const platforms = (sp.platforms ?? "")
    .split(",")
    .filter((p) => (ALL_PLATFORMS as readonly string[]).includes(p));

  const pref = await resolveFilterPrefs(
    [
      { key: "dayview", allow: DAILY_VIEWS },
      { key: "board", allow: PACING_BOARDS },
      { key: "rank", allow: PACING_RANKS },
      { key: "group", allow: PACING_GROUPS },
    ],
    () => undefined,
  );

  // PER-PLATFORM coverage, not one overall horizon: every pacing comparison
  // anchors each platform to the days its data actually covers.
  const [series, plans, costs, rate, platformCoverage, storeHorizon, months, user, brand] =
    await Promise.all([
      budgetPacingSeries(from, to),
      budgetPlansForMonths([month]),
      extraCostsInRange(from, to),
      getUsdToSarRate(),
      platformHorizons(),
      storeDataHorizon(),
      // One cheap month-grain query, for the rollover nudge on an empty month.
      plannedMonths(),
      auth(),
      // Pinned to the brand this page rendered under: a brand switched in
      // another tab must not receive a move made from this one.
      getActiveAccountId(),
    ]);

  return (
    <PageShell>
      {/* Anchored to the month in view: a comment on September stays on
          September when you step to October. */}
      <CommentAnchor type="budget_month" id={month} />
      <PageHeader
        eyebrow="Budget"
        title="Daily"
        info="Actuals are raw totals (exclusions don't apply here). Each platform is judged through its own last uploaded day, and a day nobody has uploaded yet is not reported, never zero."
      />
      <BudgetDaily
        // A new month is a new page of days: the picked day must not carry over.
        key={month}
        month={month}
        today={today}
        series={series}
        plans={plans}
        costs={costs}
        rate={rate}
        coverage={platformCoverage}
        storeHorizon={storeHorizon}
        seedMonth={months.find((m) => m < month) ?? null}
        canManage={user ? can(user, "budget.manage") : false}
        initialDay={dayParam && dayParam >= from && dayParam <= to ? dayParam : null}
        initialPlatforms={platforms}
        view={dailyViewSchema.parse(pref)}
        brand={brand}
      />
    </PageShell>
  );
}
