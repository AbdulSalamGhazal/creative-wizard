import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXPLANATIONS } from "@/lib/explain/catalog";

/** Every .tsx under components/ and app/ (the only places a number is drawn). */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (path.endsWith(".tsx")) out.push(readFileSync(path, "utf8"));
  }
  return out;
}

const code = [...sources("components"), ...sources("app")].join("\n");
const keys = Object.keys(EXPLANATIONS);

describe("the explanation catalog", () => {
  it("has no entry that no page uses", () => {
    // An entry nobody opens is words that will go stale unseen.
    const unused = keys.filter((k) => !code.includes(`"${k}"`));
    expect(unused).toEqual([]);
  });

  it("names and words every entry, in sentences", () => {
    for (const [key, e] of Object.entries(EXPLANATIONS)) {
      expect(e.title.trim().length, key).toBeGreaterThan(0);
      expect(e.text.trim().endsWith("."), key).toBe(true);
      // The house rule: nothing is set in capitals, and no dash stands in for a sentence break.
      expect(e.text, key).not.toMatch(/\u2014/);
    }
  });

  it("keeps every key inside a known area", () => {
    for (const key of keys) expect(key).toMatch(/^(home|ads|budget|store|pricing)\.[a-zA-Z0-9]+$/);
  });
});
