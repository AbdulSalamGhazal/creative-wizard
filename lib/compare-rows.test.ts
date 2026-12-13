import { describe, expect, it } from "vitest";
import { compareChartRows, type CompareRowPoint } from "@/lib/compare-rows";

const p = (creativeId: string, date: string, value: number | null): CompareRowPoint => ({
  creativeId,
  date,
  value,
});

describe("compareChartRows", () => {
  it("by date: a day with no data on any side is a row of nulls, so the line breaks", () => {
    const rows = compareChartRows(
      [p("A", "2026-03-30", 10), p("B", "2026-03-30", 5), p("A", "2026-04-02", 20)],
      ["A", "B"],
      false,
    );
    expect(rows).toEqual([
      { date: "2026-03-30", A: 10, B: 5 },
      { date: "2026-03-31", A: null, B: null },
      { date: "2026-04-01", A: null, B: null },
      { date: "2026-04-02", A: 20, B: null },
    ]);
  });

  it("aligned: each side starts at its own D1 and a shared pause keeps its days", () => {
    const rows = compareChartRows(
      [p("A", "2026-05-01", 1), p("A", "2026-05-04", 4), p("B", "2026-06-10", 7), p("B", "2026-06-13", 9)],
      ["A", "B"],
      true,
    );
    expect(rows).toEqual([
      { day: 1, A: 1, B: 7 },
      { day: 2, A: null, B: null },
      { day: 3, A: null, B: null },
      { day: 4, A: 4, B: 9 },
    ]);
  });

  it("only the shown sides set the axis; nothing shown → no rows", () => {
    const points = [p("A", "2026-03-01", 1), p("B", "2026-03-05", 2)];
    expect(compareChartRows(points, ["B"], false)).toEqual([{ date: "2026-03-05", B: 2 }]);
    expect(compareChartRows(points, [], false)).toEqual([]);
    expect(compareChartRows([], ["A"], true)).toEqual([]);
  });
});
