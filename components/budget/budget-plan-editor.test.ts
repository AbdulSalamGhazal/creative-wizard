import { describe, expect, it } from "vitest";
import { unsavedWords } from "./budget-plan-editor";

// What a restore during an edit would throw away (2026-12-27).
type Draft = Parameters<typeof unsavedWords>[1];
const draft = (over: Partial<Draft> = {}) =>
  ({ total: "1000", revenue: "5000", reserveShare: "10", platformShares: { tiktok: "50", facebook: "40" }, ...over }) as Draft;
const was = JSON.stringify([draft()]);

describe("unsavedWords", () => {
  it("names what moved, two at most, then counts the rest", () => {
    expect(unsavedWords(was, draft())).toBe("Unsaved changes");
    expect(unsavedWords(was, draft({ platformShares: { ...draft().platformShares, tiktok: "60" } }))).toContain("50% → 60%");
    const many = unsavedWords(was, draft({ total: "2000", reserveShare: "20", revenue: "9000" }));
    expect(many).toMatch(/^Unsaved: total .* and 1 more$/);
  });
});
