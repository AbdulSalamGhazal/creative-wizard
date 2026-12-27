import { describe, expect, it } from "vitest";
import { auditPersonHref, isWholeLog } from "@/lib/audit-range";
import { shiftIso, todayIso } from "@/lib/date-presets";
import { parseAuditBefore, parseAuditFilters } from "@/validators/audit";

describe("audit log cursor (R-117)", () => {
  it("takes a positive integer id", () => {
    expect(parseAuditBefore("4021")).toBe(4021);
  });
  it("anything else starts at the newest", () => {
    for (const raw of [undefined, "", "0", "-3", "1.5", "abc"]) {
      expect(parseAuditBefore(raw)).toBeUndefined();
    }
  });
});

describe("the days the log shows", () => {
  it("opens on the last 7, today included", () => {
    const today = todayIso();
    const f = parseAuditFilters({});
    expect(f.range).toEqual({ from: shiftIso(today, -6), to: today });
    expect(f.daysPicked).toBe(false);
  });
  it("takes the days picked, and falls back on ones that aren't days", () => {
    expect(parseAuditFilters({ from: "2026-03-01", to: "2026-03-04" })).toMatchObject({
      range: { from: "2026-03-01", to: "2026-03-04" },
      daysPicked: true,
    });
    expect(parseAuditFilters({ from: "2026-02-30", to: "2026-03-04" }).daysPicked).toBe(false);
  });
  it("a member's link covers the whole log", () => {
    const params = new URL(auditPersonHref("u1"), "http://x").searchParams;
    expect(params.get("actor")).toBe("u1");
    expect(isWholeLog({ from: params.get("from")!, to: params.get("to")! })).toBe(true);
  });
});
