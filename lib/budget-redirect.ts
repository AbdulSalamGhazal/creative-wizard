import { MONTH_KEY } from "@/validators/budget";

/**
 * The Budget pages that became Daily (2026-12-24): what their old addresses
 * hand on — the month they were showing (`?month=`, or the month a range
 * started in), the day and the platforms. Everything else was a control of a
 * page that is gone.
 */
export function dailyParams(
  params: Record<string, string | string[] | undefined>,
): Record<string, string | undefined> {
  const one = (key: string) => (typeof params[key] === "string" ? params[key] : undefined);
  const month = one("month") ?? one("from")?.slice(0, 7);
  return {
    month: month && MONTH_KEY.test(month) ? month : undefined,
    day: one("day"),
    platforms: one("platforms"),
  };
}
