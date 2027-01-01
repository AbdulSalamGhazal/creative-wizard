/**
 * Sort a flat list of groups — a head, then its lines — without breaking the
 * groups: heads by `compare`, and each head's lines by the same `compare`
 * under it. A line sorted away from its head loses the name it reads under.
 */
export function sortGrouped<T>(
  rows: readonly T[],
  isHead: (row: T) => boolean,
  compare: (a: T, b: T) => number,
): T[] {
  const groups: Array<{ head: T; lines: T[] }> = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (isHead(row) || !last) groups.push({ head: row, lines: [] });
    else last.lines.push(row);
  }
  return groups
    .sort((a, b) => compare(a.head, b.head))
    .flatMap((g) => [g.head, ...g.lines.sort(compare)]);
}
