import { describe, expect, it } from "vitest";
import { salesMix, type MixProduct } from "./mix";

// Pricing · Results' sales mix (2026-12-29): a product's share of what sold,
// beside the share the plan gave it.

const p = (name: string, orders: number, revenue: number, planOrders: number | null, planRevenue: number | null): MixProduct => ({
  key: name, name, colorSlot: 0, orders, revenue, planOrders, planRevenue,
});
const products = [
  p("Burner", 60, 6000, 50, 5000),
  p("Oud", 30, 1500, 40, 3000),
  p("Candle", 0, 0, 10, 1000),
  p("Bag", 10, 500, null, null),
];
const sum = (xs: Array<number | null>) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);

describe("sales mix", () => {
  it("a share is the line over the lines added up, and the plan's the same on its side", () => {
    const m = salesMix(products, "orders", true, 0);
    expect(m.total).toBe(100);
    expect(m.planTotal).toBe(100);
    expect(m.lines.map((l) => [l.name, l.share, l.planShare])).toEqual([["Burner", 0.6, 0.5], ["Oud", 0.3, 0.4], ["Candle", 0, 0.1]]);
  });
  it("sold and planned shares each add to 100%, whatever is outside the plan", () => {
    for (const measure of ["orders", "revenue"] as const) {
      const m = salesMix(products, measure, true, measure === "revenue" ? 1000 : 0);
      expect(sum(m.lines.map((l) => l.share)) + (m.outside?.share ?? 0)).toBeCloseTo(1, 12);
      expect(sum(m.lines.map((l) => l.planShare)) + (m.outside?.planShare ?? 0)).toBeCloseTo(1, 12);
    }
  });
  it("a planned product that sold nothing keeps its line", () => {
    const candle = salesMix(products, "revenue", true, 0).lines.find((l) => l.name === "Candle")!;
    expect(candle.share).toBe(0);
    expect(candle.planShare).toBeCloseTo(1000 / 9000, 12);
  });
  it("what sold outside the plan is one line over its products", () => {
    const m = salesMix(products, "orders", true, 0);
    expect(m.outside).toEqual({ value: 10, share: 0.1, planShare: null, lines: [{ key: "Bag", name: "Bag", colorSlot: 0, value: 10, share: 0.1, planShare: null }] });
  });
  it("in net revenue that line is held against the plan's other products; in orders nothing is", () => {
    expect(salesMix(products, "revenue", true, 1000).outside!.planShare).toBeCloseTo(1000 / 10000, 12);
    expect(salesMix(products, "orders", true, 0).outside!.planShare).toBeNull();
  });
  it("the plan's other products keep their line when nothing sold outside the plan", () => {
    const m = salesMix(products.slice(0, 3), "revenue", true, 1000);
    expect(m.outside).toEqual({ value: 0, share: 0, planShare: 0.1, lines: [] });
    expect(salesMix(products.slice(0, 3), "orders", true, 0).outside).toBeNull();
  });
  it("with nothing planned every product that sold is a line, with no plan beside it", () => {
    const m = salesMix(products, "orders", false, 500);
    expect(m.planTotal).toBeNull();
    expect(m.outside).toBeNull();
    expect(m.lines.map((l) => [l.name, l.planShare])).toEqual([["Burner", null], ["Oud", null], ["Bag", null]]);
    expect(sum(m.lines.map((l) => l.share))).toBeCloseTo(1, 12);
  });
  it("nothing sold is no share, never a division by zero", () => {
    const m = salesMix([p("Burner", 0, 0, 50, 5000)], "revenue", true, 0);
    expect(m.lines[0]).toMatchObject({ share: null, planShare: 1 });
  });
  it("lines run from the biggest seller down, then the biggest plan", () => {
    const m = salesMix([p("A", 0, 0, 5, 0), p("B", 0, 0, 9, 0), p("C", 3, 0, 1, 0)], "orders", true, 0);
    expect(m.lines.map((l) => l.name)).toEqual(["C", "B", "A"]);
  });
});
