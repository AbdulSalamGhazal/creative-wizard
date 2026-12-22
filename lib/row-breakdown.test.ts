import { describe, expect, it } from "vitest";
import {
  PERIOD_BREAKDOWNS,
  ROW_BREAKDOWNS,
  breakdownOptions,
  periodLabel,
} from "@/lib/row-breakdown";

describe("Break down by (2026-12)", () => {
  it("offers Off first, then the table's splits", () => {
    expect(breakdownOptions(PERIOD_BREAKDOWNS).map((o) => o.label)).toEqual([
      "Off",
      "Day",
      "Week",
      "Month",
    ]);
    expect(breakdownOptions(ROW_BREAKDOWNS).map((o) => o.value)).toEqual([
      "off",
      "day",
      "week",
      "month",
      "adset",
    ]);
  });

  it("labels a period from its first day", () => {
    expect(periodLabel("day", "2026-12-03")).toBe("2026-12-03");
    expect(periodLabel("week", "2026-11-29")).toBe("Week of 2026-11-29");
    expect(periodLabel("month", "2026-12-01")).toBe("Dec 2026");
    expect(periodLabel("month", "2027-01-01")).toBe("Jan 2027");
  });
});
