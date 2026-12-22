import { describe, expect, it } from "vitest";
import { libraryCoverage } from "@/lib/library-coverage";

describe("libraryCoverage (the Library's coverage strip, list 2.6)", () => {
  const rows = [
    { type: "video", stages: ["Awareness"], angles: ["ugc", "launch"] },
    { type: "video", stages: [], angles: ["ugc"] },
    { type: "image", stages: ["Awareness", "Retargeting"], angles: [] },
  ];

  it("counts every type, a zero kept as the gap", () => {
    const c = libraryCoverage(rows, []);
    expect(c.types).toEqual([
      { key: "video", count: 2 },
      { key: "slides", count: 0 },
      { key: "image", count: 1 },
    ]);
  });

  it("counts each stage a creative carries, and unassigned as none", () => {
    const c = libraryCoverage(rows, []);
    const by = Object.fromEntries(c.stages.map((s) => [s.key, s.count]));
    expect(by.Awareness).toBe(2);
    expect(by.Retargeting).toBe(1);
    expect(by.none).toBe(1);
    expect(c.stages.at(-1)!.key).toBe("none");
  });

  it("lists every vocabulary angle, fewest first, zeros leading", () => {
    const c = libraryCoverage(rows, ["ugc", "launch", "price"]);
    expect(c.angles).toEqual([
      { key: "price", count: 0 },
      { key: "launch", count: 1 },
      { key: "ugc", count: 2 },
    ]);
  });
});
