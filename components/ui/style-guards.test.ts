import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Lexical guards for the design-system spellings the UI audit (2026-11)
 * settled: each one names ONE way to say a thing, because two spellings of
 * the same idea is how the next surface copies the wrong one.
 */
const ROOT = process.cwd();
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(p);
  }
  return out;
}
const SOURCES = ["components", "app", "lib", "price-structure"]
  .flatMap((d) => walk(path.join(ROOT, d)))
  .map((f) => ({ file: path.relative(ROOT, f), text: readFileSync(f, "utf8") }));

/** Every string literal in a source, with its 1-based line. */
function literals(text: string): { body: string; line: number }[] {
  const out: { body: string; line: number }[] = [];
  const re = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push({ body: m[0].slice(1, -1), line: text.slice(0, m.index).split("\n").length });
  }
  return out;
}

function offenders(test: (body: string) => boolean): string[] {
  return SOURCES.flatMap(({ file, text }) =>
    literals(text)
      .filter((l) => test(l.body))
      .map((l) => `${file}:${l.line}`),
  );
}

describe("design-system spellings", () => {
  it("tabular figures are `tabular-nums` — the old `.num` class is gone (R-091)", () => {
    // A class list containing the bare token `num` (not `kind: "num"`).
    const rogue = offenders((b) => /\s/.test(b.trim()) && /(^|\s)num(\s|$)/.test(b));
    expect(rogue, "write tabular-nums").toEqual([]);
  });

  it("a colour token is spelled by its utility, never as an arbitrary var (R-090)", () => {
    const rogue = offenders((b) =>
      /\b(bg|text|border|ring|accent)-\[var\(--(brand|brand-soft|brand-glow|primary-foreground)\)\]/.test(b),
    );
    expect(rogue, "use bg-brand / bg-brand-soft / text-primary-foreground").toEqual([]);
  });

  it("corners come from the scale in globals.css (R-089)", () => {
    // xs 6 = checkboxes, keys · sm 8 = small marks, menu rows · md 12 =
    // buttons, inputs, nested tiles, table bars · lg 20 = cards, tables, menus ·
    // xl 28 = dialogs, sheets, toasts · full = chips, pills, avatars, dots. A
    // bare `rounded` is Tailwind's fixed 4px and escapes the scale; 2xl and
    // arbitrary values are not in it.
    const rogue = offenders(
      (b) =>
        /\s/.test(b.trim()) &&
        /(^|[\s:!])rounded(-(t|b|l|r|s|e|tl|tr|bl|br))?(\s|$)|(^|[\s:!])rounded(-[a-z]{1,2})?-(2xl|3xl|4xl|\[)/.test(b),
    );
    expect(rogue, "use rounded-xs / -sm / -md / -lg / -xl / -full").toEqual([]);
  });

  it("a card is lifted, not outlined: no line border around a white card", () => {
    const rogue = offenders((b) => /rounded-lg border border-line bg-surface(\s|$)/.test(b));
    expect(rogue, "use panelClass() / <Panel> (or rounded-lg bg-surface shadow-1)").toEqual([]);
  });

  it("the dashboard's page column and top bar have no max-width", () => {
    // Data pages use the whole window, however wide (2027-01-02: both were
    // capped at 89rem). Narrow pages take a `PageShell` lane instead.
    const classesOf = (file: string, tag: RegExp) =>
      (SOURCES.find((s) => s.file === file)?.text.match(tag) ?? []).join("\n");
    const main = classesOf("app/[brand]/(dashboard)/layout.tsx", /<main [^>]*>/g);
    const bar = classesOf("components/layout/top-bar.tsx", /<(header|div) [^>]*>/g);
    expect(main).toContain("@container/main");
    expect(bar).toContain("h-[var(--header)]");
    expect(main + bar, "no max-w-*: use a PageShell lane").not.toMatch(/max-w-|container mx-auto/);
  });

  it("every table stretches to its frame", () => {
    // `min-w-max` without `w-full` left the Ads table at its content's width
    // beside empty space.
    const rogue = offenders((b) => /(^|\s)soft-table(\s|$)/.test(b) && /\s/.test(b.trim()) && !/(^|\s)w-full(\s|$)/.test(b));
    expect(rogue, "a soft-table is w-full").toEqual([]);
  });

  it("nothing is set in capitals: a micro-label is text-label or text-eyebrow (R-051)", () => {
    // Both are 12px bold in sentence case: text-label = table header / field
    // caption, text-eyebrow = the line over a title. A boxed tag is a <Chip>.
    const rogue = offenders((b) => /(^|\s)uppercase(\s|$)/.test(b) && /\s/.test(b.trim())).filter(
      (o) => !o.startsWith("components/layout/brand-wordmark.tsx"), // the logo's own lettering
    );
    expect(rogue, "use text-label / text-eyebrow, in sentence case").toEqual([]);
  });

  it("informational small text is ink-2, never ink-3 (R-038)", () => {
    // ink-3 measures about 3.7:1 on a white card — below 4.5:1 for small text. It stays for decoration (icons, separators,
    // placeholders); 9–10px text and anything on surface-3 take ink-2.
    const rogue = offenders(
      (b) =>
        /(^|\s)text-ink-3(\s|$)/.test(b) &&
        /(^|\s)(text-\[(9|10)px\]|bg-surface-3)(\s|$)/.test(b),
    );
    expect(rogue, "use text-ink-2 for small informational text").toEqual([]);
  });
});
