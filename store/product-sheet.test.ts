import { describe, expect, it } from "vitest";
import { productSheetCsv, readProductSheet } from "./product-sheet";

const known = new Set(["S005-Black", "S005-Silver", "G11-Black"]);
const current = (sku: string) => (sku.startsWith("S005") ? "Ultra 3" : null);

describe("the Products sheet", () => {
  it("reads a header in any order and case; a blank cell changes nothing; other columns are ignored", () => {
    const r = readProductSheet(
      [
        ["Product", "SKU", "Product cost", "From"],
        ["Ultra 3", "S005-Black", "90", "2026-11-01"],
        ["", "S005-Silver", "", ""],
        ["Gen 11", "G11-Black", "86.50", "whatever"],
      ],
      known,
      current,
    );
    expect(r.errors).toEqual([]);
    expect([...r.changes.assign]).toEqual([
      ["S005-Black", "Ultra 3"],
      ["G11-Black", "Gen 11"],
    ]);
    expect(r.changes.productCosts.get("Ultra 3")).toMatchObject({ cost: "90" });
    expect(r.changes.productCosts.get("Gen 11")).toMatchObject({ cost: "86.50" });
  });

  it("pasted rows with no header follow the sheet's column order", () => {
    const r = readProductSheet([["S005-Silver", "ساعة ألترا 3", "Ultra 3", "", "95"]], known, current);
    expect(r.errors).toEqual([]);
    expect(r.changes.skuCosts.get("S005-Silver")).toEqual({ cost: "95" });
  });

  it("a product cost on a row with no product goes to the SKU's current product", () => {
    const r = readProductSheet([["sku", "product_cost"], ["S005-Silver", "1,250 SAR"]], known, current);
    expect(r.changes.productCosts.get("Ultra 3")?.cost).toBe("1250");
  });

  it("refuses what it can't place, never guesses", () => {
    const r = readProductSheet(
      [
        ["sku", "product", "product_cost"],
        ["NOPE", "X", "1"],
        ["S005-Black", "Ultra 3", "90"],
        ["S005-Black", "", ""],
        ["S005-Silver", "Ultra 3", "91"],
        ["G11-Black", "", "80"],
      ],
      known,
      current,
    );
    expect(r.errors.map((e) => e.code)).toEqual(["S072", "S075", "S076"]);
    // NOPE has no order: not refused. Its cost waits on the SKU; its product is skipped, and said so.
    expect(r.changes.skuCosts.get("NOPE")).toEqual({ cost: "1" });
    expect(r.changes.assign.has("NOPE")).toBe(false);
    expect(r.warnings.map((w) => [w.code, w.row])).toEqual([["S080", 2]]);
    const bad = readProductSheet([["sku", "sku_cost"], ["G11-Black", "abc"]], known, current);
    expect(bad.errors.map((e) => e.code)).toEqual(["S073"]);
    expect(readProductSheet([["product", "cost"], ["a", "1"]], known, current).errors.map((e) => e.code)).toEqual(["S070"]);
  });

  it("a SKU no order carries is never refused: its cost waits on the SKU", () => {
    const r = readProductSheet(
      [
        ["sku", "product", "product_cost", "sku_cost"],
        ["NEW-1", "", "", "12.5"], // its own cost: waits, nothing to say
        ["NEW-2", "", "40", ""], // a product cost with no product to hold it: the SKU's own
        ["NEW-3", "Later", "", ""], // only a product: nothing to keep, and said so
        ["NEW-4", "Later", "9", "8"], // both costs: its own waits, the rest is skipped
        ["NEW-5", "", "", "abc"],
        ["NEW-1", "", "", "13"],
      ],
      known,
      current,
    );
    expect([...r.changes.skuCosts].map(([k, v]) => [k, v.cost])).toEqual([
      ["NEW-1", "12.5"],
      ["NEW-2", "40"],
      ["NEW-4", "8"],
    ]);
    expect(r.changes.assign.size).toBe(0);
    expect(r.changes.productCosts.size).toBe(0);
    expect(r.warnings.map((w) => [w.code, w.row])).toEqual([
      ["S080", 4],
      ["S080", 5],
    ]);
    expect(r.errors.map((e) => [e.code, e.row])).toEqual([
      ["S073", 6],
      ["S072", 7],
    ]);
  });

  it("two columns, SKU and cost, are the SKU's own cost: under sku,cost or with no header", () => {
    const headed = readProductSheet([["SKU", "Cost"], ["S005-Black", "90"], ["NEW-1", "7"]], known, current);
    expect(headed.errors).toEqual([]);
    expect(headed.warnings).toEqual([]);
    expect(headed.changes.productCosts.size).toBe(0);
    expect([...headed.changes.skuCosts].map(([k, v]) => [k, v.cost])).toEqual([
      ["S005-Black", "90"],
      ["NEW-1", "7"],
    ]);
    const bare = readProductSheet([["G11-Black", "84.50"], ["NEW-1", "7"], ["NEW-2", ""]], known, current);
    expect(bare.errors).toEqual([]);
    expect([...bare.changes.skuCosts].map(([k, v]) => [k, v.cost])).toEqual([
      ["G11-Black", "84.50"],
      ["NEW-1", "7"],
    ]);
    // A named target keeps its meaning, and the template's own rows are untouched.
    expect(readProductSheet([["sku", "product_cost"], ["S005-Black", "90"]], known, current).changes.productCosts.get("Ultra 3")?.cost).toBe("90");
    expect(readProductSheet([["S005-Black", "ساعة ألترا 3", "", "", ""]], known, current).changes.skuCosts.size).toBe(0);
    expect(readProductSheet([["S005-Black", "12O"], ["G11-Black", "5"]], known, current).errors.map((e) => e.code)).toEqual(["S073"]);
  });

  it("the sheet file: every SKU, Excel-safe UTF-8, quoted when needed", () => {
    const csv = productSheetCsv([{ sku: "S005-Black", sallaName: "ساعة, ألترا 3", product: "Ultra 3", productCost: 90, skuCost: null }]);
    expect(csv.startsWith("﻿sku,salla_name,product,product_cost,sku_cost\r\n")).toBe(true);
    expect(csv).toContain('"ساعة, ألترا 3"');
  });

  it("a formula-shaped name is written as text and still reads back as itself", () => {
    const csv = productSheetCsv([{ sku: "=G11", sallaName: "=HYPERLINK(\"x\")", product: "@Gen", productCost: null, skuCost: null }]);
    expect(csv).toContain("'=G11,");
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(",'@Gen,");
    const r = readProductSheet([["sku", "product"], ["'=G11", "'@Gen"]], new Set(["=G11"]), () => null);
    expect(r.errors).toEqual([]);
    expect([...r.changes.assign]).toEqual([["=G11", "@Gen"]]);
  });
});
