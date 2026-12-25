/**
 * "Break down by" (2026-12, Ads list 3.19/3.20, 18.16/18.17): a results
 * table's row opens in place to show that row's days, weeks, months or ad
 * sets — one row at a time, off until the user picks a split. The split and
 * the open row are URL state (`?by=` and `?open=`), so a saved view keeps the
 * split and a shared link reproduces the open row.
 *
 * Weeks start on SUNDAY, the house week (`lib/diagnosis.ts`). A week or month
 * at the edge of the range holds only the range's days.
 */
export const ROW_BREAKDOWNS = ["day", "week", "month", "adset"] as const;
export type RowBreakdown = (typeof ROW_BREAKDOWNS)[number];

/** The periods — every table that offers a split offers these. */
export const PERIOD_BREAKDOWNS = ["day", "week", "month"] as const;
export type PeriodBreakdown = (typeof PERIOD_BREAKDOWNS)[number];

export const ROW_BREAKDOWN_LABEL: Record<RowBreakdown, string> = {
  day: "Day",
  week: "Week",
  month: "Month",
  adset: "Ad set",
};

/** The switch's options, "Off" first (the clean URL). */
export function breakdownOptions(
  offered: readonly RowBreakdown[],
): Array<{ value: RowBreakdown | "off"; label: string }> {
  return [
    { value: "off", label: "Off" },
    ...offered.map((value) => ({ value, label: ROW_BREAKDOWN_LABEL[value] })),
  ];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A period row's label from its key (the period's first day, ISO): a day is
 * its date, a week "Week of <Sunday>", a month "Dec 2026".
 */
export function periodLabel(by: PeriodBreakdown, key: string): string {
  if (by === "day") return key;
  if (by === "week") return `Week of ${key}`;
  const [y, m] = key.split("-");
  return `${MONTHS[Number(m) - 1] ?? m} ${y}`;
}

/** The first day of the period a day falls in — a period row's key. */
export function periodStart(by: PeriodBreakdown, day: string): string {
  if (by === "day") return day;
  if (by === "month") return `${day.slice(0, 7)}-01`;
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}
