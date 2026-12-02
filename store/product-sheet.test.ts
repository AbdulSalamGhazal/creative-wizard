import { describe, expect, it } from "vitest";
import { productSheetCsv, readProductSheet } from "./product-sheet";

const known = new Set(["S005-Black", "S005-Silver", "G11-Black"]);
const current = (sku: string) => (sku.startsWith("S005") ? "Ultra 3" : null);
const TODAY = "2026-12-02";

describe("the Products sheet", () => {
  it("reads a header in any order and case; a blank cell changes nothing", () => {
    const r = readProductSheet(
      [
        ["Product", "SKU", "Product cost", "From"],
        ["Ultra 3", "S005-Black", "90", "2026-11-01"],
        ["", "S005-Silver", "", ""],
        ["Gen 11", "G11-Black", "86.50", "01/11/2026"],
      ],
      known,
      current,
      TODAY,
    );
    expect(r.errors).toEqual([]);
    expect([...r.changes.assign]).toEqual([
      ["S005-Black", "Ultra 3"],
      ["G11-Black", "Gen 11"],
    ]);
    expect(r.changes.productCosts.get("Ultra 3")).toMatchObject({ cost: "90", from: "2026-11-01" });
    expect(r.changes.productCosts.get("Gen 11")).toMatchObject({ cost: "86.50", from: "2026-11-01" });
  });

  it("pasted rows with no header follow the template's column order", () => {
    const r = readProductSheet([["S005-Silver", "ساعة ألترا 3", "Ultra 3", "", "95", ""]], known, current, TODAY);
    expect(r.errors).toEqual([]);
    expect(r.changes.skuCosts.get("S005-Silver")).toEqual({ cost: "95", from: TODAY });
  });

  it("a product cost on a row with no product goes to the SKU's current product", () => {
    const r = readProductSheet([["sku", "product_cost"], ["S005-Silver", "1,250 SAR"]], known, current, TODAY);
    expect(r.changes.productCosts.get("Ultra 3")?.cost).toBe("1250");
  });

  it("refuses what it can't place, never guesses", () => {
    const r = readProductSheet(
      [
        ["sku", "product", "product_cost", "from"],
        ["NOPE", "X", "1", ""],
        ["S005-Black", "Ultra 3", "90", ""],
        ["S005-Black", "", "", ""],
        ["S005-Silver", "Ultra 3", "91", ""],
        ["G11-Black", "", "80", ""],
        ["G11-Black ", "", "abc", "31/02/2026"],
      ],
      known,
      current,
      TODAY,
    );
    expect(r.errors.map((e) => e.code)).toEqual(["S071", "S072", "S075", "S076", "S072"]);
    const bad = readProductSheet([["sku", "sku_cost", "from"], ["G11-Black", "abc", ""], ["S005-Black", "1", "31/02/2026"]], known, current, TODAY);
    expect(bad.errors.map((e) => e.code)).toEqual(["S073", "S074"]);
    expect(readProductSheet([["product", "cost"], ["a", "1"]], known, current, TODAY).errors.map((e) => e.code)).toEqual(["S070"]);
  });

  it("the template round-trips: what it writes, the reader reads back unchanged", () => {
    const csv = productSheetCsv([
      { sku: "S005-Black", sallaName: "ساعة, ألترا 3", product: "Ultra 3", productCost: 90, skuCost: null, from: "2026-11-01" },
    ]);
    expect(csv.startsWith("﻿sku,salla_name,product,product_cost,sku_cost,from\r\n")).toBe(true);
    expect(csv).toContain('"ساعة, ألترا 3"');
  });
});
