import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A `sortable` header without an `onSort` is a button that does nothing: six
 * tables shipped like that, and nothing failed (2027-01-01).
 */
describe("every table that offers sorting sorts", () => {
  const files = ["components", "app"].flatMap((dir) =>
    readdirSync(path.join(process.cwd(), dir), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => path.join(dir, f)),
  );
  const tables = files.flatMap((file) => {
    if (file.endsWith("ui/data-table.tsx")) return [];
    const src = readFileSync(path.join(process.cwd(), file), "utf8");
    const count = src.match(/<DataTable\b/g)?.length ?? 0;
    return count > 0 && /sortable: true/.test(src) ? [{ file, src, count }] : [];
  });

  it("finds the tables", () => expect(tables.length).toBeGreaterThan(10));

  it.each(tables)("$file", ({ src, count }) => {
    // `sharedProps` (ad-set records, two tables) counts only if it holds one.
    const shared = /sharedProps = \{[^}]*\bonSort\b/.test(src) ? "|\\{\\.\\.\\.sharedProps\\}?" : "";
    const wired =
      src.match(new RegExp(`\\bonSort=|\\{\\.\\.\\.sorting\\}${shared}`, "g"))?.length ?? 0;
    expect(wired).toBeGreaterThanOrEqual(count);
  });
});
