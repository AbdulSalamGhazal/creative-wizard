const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const longDayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** "Dec 3", or "Wed, Dec 3" for a tooltip. */
export const dayLabel = (iso: string, long = false) => (long ? longDayFmt : dayFmt).format(new Date(`${iso}T00:00:00Z`));

/** "Dec 3", "Dec 3 – Dec 4", or "Dec 3, Dec 5 and 2 more days". */
export function daysText(days: readonly string[]): string {
  if (days.length === 0) return "";
  if (days.length === 1) return dayLabel(days[0]!);
  const contiguous = days.every((d, i) => i === 0 || Date.parse(d) - Date.parse(days[i - 1]!) === 86_400_000);
  if (contiguous) return `${dayLabel(days[0]!)} – ${dayLabel(days[days.length - 1]!)}`;
  return days.length <= 3 ? days.map((d) => dayLabel(d)).join(", ") : `${dayLabel(days[0]!)}, ${dayLabel(days[1]!)} and ${days.length - 2} more days`;
}
