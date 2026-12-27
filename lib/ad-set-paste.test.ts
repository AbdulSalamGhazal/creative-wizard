import { describe, expect, it } from "vitest";
import { namesFromPaste } from "@/lib/ad-set-paste";

describe("namesFromPaste", () => {
  it("takes one name per line, trimmed, without blanks", () => {
    expect(namesFromPaste("  Broad \r\n\n Retarget 7d\n", [])).toEqual(["Broad", "Retarget 7d"]);
  });
  it("takes a repeated name once, and never one the form already has", () => {
    expect(namesFromPaste("A\nA\nB\nC", ["B ", ""])).toEqual(["A", "C"]);
  });
  it("keeps case: matching is exact", () => {
    expect(namesFromPaste("broad", ["Broad"])).toEqual(["broad"]);
  });
});
