import { isoDate, longDate } from "@/lib/format";
import { BUSINESS_TZ, shiftIso } from "@/lib/date-presets";

/**
 * The audit log as a person reads it (2026-12-25): by DAY (KSA), and a run of
 * the same thing done by the same person in one line that opens. Pure.
 */

/** From this many in a row, a run is one line. Two are still two lines. */
export const FOLD_FROM = 3;

interface Entry {
  id: number;
  at: Date;
  action: string;
  actor: { id: string } | null;
}

export interface AuditRun<T> {
  /** Newest first; one entry = an ordinary line. */
  rows: T[];
}

export interface AuditDay<T> {
  day: string;
  label: string;
  runs: AuditRun<T>[];
}

/** `rows` newest first, as the log lists them. */
export function groupAudit<T extends Entry>(rows: readonly T[], today: string): AuditDay<T>[] {
  const days: AuditDay<T>[] = [];
  for (const row of rows) {
    const day = isoDate(row.at);
    let group = days.at(-1);
    if (group?.day !== day) {
      const label = day === today ? "Today" : day === shiftIso(today, -1) ? "Yesterday" : longDate(day);
      group = { day, label, runs: [] };
      days.push(group);
    }
    const run = group.runs.at(-1);
    const last = run?.rows[0];
    if (run && last && last.action === row.action && last.actor?.id === row.actor?.id) run.rows.push(row);
    else group.runs.push({ rows: [row] });
  }
  for (const d of days) {
    d.runs = d.runs.flatMap((r) =>
      r.rows.length >= FOLD_FROM ? [r] : r.rows.map((row) => ({ rows: [row] })),
    );
  }
  return days;
}

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TZ,
  hour: "2-digit",
  minute: "2-digit",
});

/** "14:32", the business day's own clock. */
export const auditTime = (at: Date): string => clock.format(at);
