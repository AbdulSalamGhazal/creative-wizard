import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * 2026-12-22: the sticky DialogFooter sat 24px above where its -mb-6 put it,
 * covering the last line of every short dialog by 8px. A sticky offset counts
 * from the scroll container's padding-inset edge, so `bottom-0` stuck the
 * footer to the content edge, not the dialog's bottom. The offset must cancel
 * the padding exactly as the negative margin does.
 */
describe("DialogFooter sticky offset", () => {
  const src = readFileSync(
    path.join(process.cwd(), "components/ui/dialog.tsx"),
    "utf8",
  );
  const footer = src.slice(src.indexOf("function DialogFooter"));
  const cls = footer.match(/"(sticky [^"]+)"/)?.[1] ?? "";

  it("is sticky", () => {
    expect(cls).toMatch(/^sticky /);
  });

  it("pins at the dialog's edge: offset equals the negative margin", () => {
    const margin = cls.match(/(?:^| )-mb-(\d+)(?: |$)/)?.[1];
    const offset = cls.match(/(?:^| )-bottom-(\d+)(?: |$)/)?.[1];
    expect(margin).toBeDefined();
    expect(offset).toBe(margin);
    expect(cls).not.toMatch(/(?:^| )bottom-0(?: |$)/);
  });
});
