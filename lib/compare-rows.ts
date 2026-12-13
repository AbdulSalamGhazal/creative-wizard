/**
 * Compare's chart rows: one per DAY from the first to the last day any shown
 * side has data, one column per side.
 *
 * A day with no data on any side is still a row (every side null), so a pause
 * breaks the line and takes its real width. The query returns only days that
 * have records, and the axis is categorical: without those rows D3 sat next to
 * D6 and the line ran straight across the pause (audit, 2026-12-13).
 */
const DAY_MS = 86_400_000;

/** Whole days between two ISO dates (UTC-midnight parse, so no DST drift). */
export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
}
export function addDaysIso(a: string, n: number): string {
  return new Date(Date.parse(a) + n * DAY_MS).toISOString().slice(0, 10);
}

export interface CompareRowPoint {
  /** The side's id. */
  creativeId: string;
  date: string;
  value: number | null;
}
export type CompareChartRow = Record<string, string | number | null>;

/** Each side's first data day — the "D1" of the aligned axis. */
export function firstDates(rows: readonly CompareRowPoint[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) {
    const cur = m.get(r.creativeId);
    if (!cur || r.date < cur) m.set(r.creativeId, r.date);
  }
  return m;
}

/**
 * `align` = each side re-anchored to its own first data day: rows carry `day`
 * (1, 2, …). Otherwise they carry `date` (ISO).
 */
export function compareChartRows(
  rows: readonly CompareRowPoint[],
  shownIds: readonly string[],
  align: boolean,
): CompareChartRow[] {
  const shown = new Set(shownIds);
  const points = rows.filter((r) => shown.has(r.creativeId));
  if (points.length === 0) return [];

  const anchors = firstDates(points);
  const start = [...anchors.values()].reduce((a, b) => (a < b ? a : b));
  const index = (r: CompareRowPoint) =>
    diffDays(align ? anchors.get(r.creativeId)! : start, r.date);

  const last = points.reduce((max, r) => Math.max(max, index(r)), 0);
  const out = Array.from({ length: last + 1 }, (_, i): CompareChartRow => {
    const row: CompareChartRow = align ? { day: i + 1 } : { date: addDaysIso(start, i) };
    for (const id of shownIds) row[id] = null;
    return row;
  });
  for (const r of points) out[index(r)]![r.creativeId] = r.value;
  return out;
}
