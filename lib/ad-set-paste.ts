/** How many ad sets one form registers at a time (the action's own cap). */
export const MAX_AD_SET_ROWS = 50;

/**
 * "Paste many names": one ad set per line. Blank lines go, spaces around a
 * name go, and a name already in the form (or twice in the paste) is taken
 * once — matching is trim-then-exact, so case stays significant.
 */
export function namesFromPaste(text: string, taken: readonly string[]): string[] {
  const seen = new Set(taken.map((n) => n.trim()).filter(Boolean));
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const name = line.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}
