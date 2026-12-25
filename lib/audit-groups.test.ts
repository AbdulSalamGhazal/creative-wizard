import { describe, expect, it } from "vitest";
import { auditTime, groupAudit } from "./audit-groups";

const row = (id: number, at: string, action: string, who: string | null) => ({
  id,
  at: new Date(at),
  action,
  actor: who ? { id: who } : null,
});

describe("the audit log by day, repeats folded", () => {
  it("groups by the KSA day, names today and yesterday, keeps the order", () => {
    const days = groupAudit(
      [
        row(4, "2026-12-24T21:30:00Z", "a", "x"), // 00:30 on the 25th in Riyadh
        row(3, "2026-12-24T20:00:00Z", "a", "x"),
        row(2, "2026-12-20T09:00:00Z", "a", "x"),
      ],
      "2026-12-25",
    );
    expect(days.map((d) => [d.day, d.label])).toEqual([
      ["2026-12-25", "Today"],
      ["2026-12-24", "Yesterday"],
      ["2026-12-20", "Dec 20, 2026"],
    ]);
    expect(auditTime(new Date("2026-12-24T21:30:00Z"))).toBe("00:30");
  });

  it("folds three or more of the same thing by the same person, never two, never across people or days", () => {
    const at = "2026-12-25T10:00:00Z";
    const [day] = groupAudit(
      [
        row(9, at, "up", "x"),
        row(8, at, "up", "x"),
        row(7, at, "up", "x"),
        row(6, at, "up", "y"),
        row(5, at, "up", "y"),
        row(4, at, "edit", "x"),
        row(3, at, "up", null),
        row(2, at, "up", null),
        row(1, at, "up", null),
      ],
      "2026-12-25",
    );
    expect(day!.runs.map((r) => r.rows.map((x) => x.id))).toEqual([[9, 8, 7], [6], [5], [4], [3, 2, 1]]);
  });
});
