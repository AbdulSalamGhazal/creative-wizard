import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Permission } from "@/lib/permissions";
import { pageRefused } from "@/lib/page-gates";

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.tsx$/.test(e.name) ? [p] : [];
  });
}

describe("a client component's first render matches the server's", () => {
  it("passes useNow() to relativeTime, never its own clock", () => {
    const bad = [...files("components"), ...files("app")].filter((f) => {
      const src = readFileSync(f, "utf8");
      if (!/^"use client"/.test(src)) return false;
      return [...src.matchAll(/relativeTime\(([^()]*(?:\([^()]*\))?[^()]*)\)/g)].some(
        (m) => !/,\s*now\s*$/.test(m[1]!),
      );
    });
    expect(bad).toEqual([]);
  });
});

describe("pageRefused: a refused page offers no comments or activity", () => {
  const holder = (...perms: Permission[]) => (p: Permission) => perms.includes(p);

  it("reads the same gates the page itself refuses by", () => {
    expect(pageRefused("/price-structure/lab", holder())).toBe(true);
    expect(pageRefused("/price-structure/lab", holder("open.price_lab"))).toBe(false);
    expect(pageRefused("/library/URJ_VID_001", holder())).toBe(true);
    expect(pageRefused("/library/URJ_VID_001", holder("open.library"))).toBe(false);
  });

  it("opens Pricing's bare address with any one of its pages", () => {
    expect(pageRefused("/price-structure", holder())).toBe(true);
    expect(pageRefused("/price-structure", holder("open.price_results"))).toBe(false);
  });
});

/** Both found by measuring a production build; ui-system.md has the numbers. */
describe("the shell's two guards against React's own faults", () => {
  const layout = readFileSync("app/[brand]/(dashboard)/layout.tsx", "utf8");

  it("a navigation React forgot is finished: RouterNudge is mounted", () => {
    expect(layout).toMatch(/<RouterNudge \/>/);
  });

  it("the page never sits directly inside an HTML element (error #418)", () => {
    expect(layout).toMatch(/<PageSlot>\{children\}<\/PageSlot>/);
    const bare = [...files("app").filter((f) => f.endsWith("layout.tsx")), "components/layout/shell-frame.tsx"]
      .filter((f) => /<[a-z][^<>]*>\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?\{children\}/.test(readFileSync(f, "utf8")));
    expect(bare).toEqual([]);
  });
});
