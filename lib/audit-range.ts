import { LIFETIME_FLOOR, shiftIso, todayIso, type DateRangeValue } from "@/lib/date-presets";

/**
 * The days the audit log opens on (user, 2026-12-27): the last 7, today among
 * them. The house "Last 7 days" ends yesterday because ads data is late; a log
 * is not, and what was just done is what people come to see.
 */
export function auditDefaultRange(today: string = todayIso()): DateRangeValue {
  return { from: shiftIso(today, -6), to: today };
}

/** Everything in the log: the date picker's own Lifetime. */
export function auditWholeRange(today: string = todayIso()): DateRangeValue {
  return { from: LIFETIME_FLOOR, to: today };
}

export function isWholeLog(range: DateRangeValue, today: string = todayIso()): boolean {
  return range.from <= LIFETIME_FLOOR && range.to >= today;
}

/** "What they did": one person, over the whole log, or someone who left would open on nothing. */
export function auditPersonHref(userId: string): string {
  const { from, to } = auditWholeRange();
  return `/admin/audit?${new URLSearchParams({ actor: userId, from, to })}`;
}
