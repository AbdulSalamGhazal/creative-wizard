import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { platformsPillValue } from "@/components/filters/platforms-pill";
import { STRIP_FILTER_KEYS, STRIP_TIER2_KEYS } from "@/validators/filters";
import { ALL_PLATFORMS, PLATFORMS_WITH_CREATIVES } from "@/lib/palette";

const ROOT = process.cwd();
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(entry)) out.push(path.relative(ROOT, p));
  }
  return out;
}

describe("ONE Platforms pill (D21)", () => {
  it("an empty selection reads All and is not tinted — a filter that is off", () => {
    expect(platformsPillValue([], ALL_PLATFORMS)).toEqual({ value: "All", active: false });
  });
  it("every option selected also reads All", () => {
    expect(platformsPillValue([...PLATFORMS_WITH_CREATIVES], PLATFORMS_WITH_CREATIVES)).toEqual({
      value: "All",
      active: false,
    });
  });
  it("one platform reads its label; several read a count", () => {
    expect(platformsPillValue(["instagram"], ALL_PLATFORMS)).toEqual({
      value: "Instagram",
      active: true,
    });
    expect(platformsPillValue(["instagram", "tiktok"], ALL_PLATFORMS).value).toBe("2 selected");
  });
  it("Ads (column groups): an empty selection is honestly None", () => {
    expect(platformsPillValue([], PLATFORMS_WITH_CREATIVES, "none")).toEqual({
      value: "None",
      active: true,
    });
  });
  it("no bar hand-rolls a Platforms pill any more", () => {
    const offenders = ["components", "app"]
      .flatMap((d) => walk(path.join(ROOT, d)))
      .filter((f) => f !== "components/filters/platforms-pill.tsx")
      .filter((f) => /label="Platforms"/.test(readFileSync(path.join(ROOT, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("FilterStrip's Clear clears tier-2 only (D19)", () => {
  it("tier 2 is products, types and angles — never the date, Excluded or platforms", () => {
    expect([...STRIP_TIER2_KEYS]).toEqual(["productIds", "types", "angles"]);
    for (const k of ["from", "to", "includeExcluded", "platforms"])
      expect(STRIP_TIER2_KEYS as readonly string[]).not.toContain(k);
    expect(STRIP_FILTER_KEYS).toContain("platforms");
  });
  it("the strip's tier-2 defs are exactly STRIP_TIER2_KEYS — the shell's Clear clears those", () => {
    // On FilterShell since 2026-12 (Ads list 18.14): Clear is the shell's, and
    // it clears the defs and nothing else — so the defs ARE the tier-2 set.
    const src = readFileSync(path.join(ROOT, "components/filters/filter-strip.tsx"), "utf8");
    expect(src).toContain("<FilterShell");
    const defs = src.slice(src.indexOf("const filters: FilterDef[]"), src.indexOf("return (", src.indexOf("const filters: FilterDef[]")));
    const keys = [...defs.matchAll(/key: "(\w+)"/g)].map((m) => m[1]);
    expect(keys).toEqual([...STRIP_TIER2_KEYS]);
  });
  it("the strip writes through useFilterParams (remembered filters, D20)", () => {
    const src = readFileSync(path.join(ROOT, "components/filters/filter-strip.tsx"), "utf8");
    expect(src).toContain("useFilterParams(resolvedFilters)");
    // Only the filters this page's queries apply are remembered.
    expect(src.match(/persist: remembered\.includes\(/g)?.length).toBe(STRIP_TIER2_KEYS.length);
    expect(src).not.toContain("router.replace");
  });
  it("every FilterStrip page resolves its remembered filters on the server", () => {
    for (const page of [
      "app/[brand]/(dashboard)/overview/page.tsx",
      "app/[brand]/(dashboard)/funnel/page.tsx",
      "app/[brand]/(dashboard)/trends/breakdown/page.tsx",
      "app/[brand]/(dashboard)/trends/fatigue/page.tsx",
      "app/[brand]/(dashboard)/landing-pages/page.tsx",
    ]) {
      const src = readFileSync(path.join(ROOT, page), "utf8");
      expect(src, page).toContain("resolveStripFilters(");
      expect(src, page).toContain("resolvedFilters={resolved}");
    }
  });
});
