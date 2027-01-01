import { describe, expect, it } from "vitest";
import { sortGrouped } from "@/lib/group-sort";

describe("sortGrouped", () => {
  const rows = [
    { k: "Meta", head: true, v: 10 },
    { k: "m1", head: false, v: 1 },
    { k: "m2", head: false, v: 9 },
    { k: "Snap", head: true, v: 30 },
    { k: "s1", head: false, v: 30 },
  ];
  const sorted = (dir: 1 | -1) =>
    sortGrouped(rows, (r) => r.head, (a, b) => (a.v - b.v) * dir).map((r) => r.k);

  it("sorts heads, and each head's lines under it, never across groups", () => {
    expect(sorted(-1)).toEqual(["Snap", "s1", "Meta", "m2", "m1"]);
    expect(sorted(1)).toEqual(["Meta", "m1", "m2", "Snap", "s1"]);
  });

  it("leaves the input alone", () => {
    sorted(-1);
    expect(rows.map((r) => r.k)).toEqual(["Meta", "m1", "m2", "Snap", "s1"]);
  });
});
