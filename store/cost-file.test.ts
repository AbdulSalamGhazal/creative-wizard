import { describe, expect, it } from "vitest";
import { costFileCsv, looseSku, readCostFile } from "./cost-file";

const codes = (r: ReturnType<typeof readCostFile>) => r.errors.map((e) => e.code);

describe("the cost file", () => {
  it("reads two columns with no header: SKU, then cost", () => {
    const r = readCostFile([
      ["NM-30ML", "22"],
      ["RA-TRAVEL-KIT", "1,250.5 SAR"],
    ]);
    expect(r.errors).toEqual([]);
    expect(r.rows).toBe(2);
    expect([...r.costs]).toEqual([
      ["NM-30ML", { cost: "22.00", row: 1 }],
      ["RA-TRAVEL-KIT", { cost: "1250.50", row: 2 }],
    ]);
  });

  it("a header row names its columns in any order and case; extra columns are ignored", () => {
    const r = readCostFile([
      ["Name", "Cost", "SKU"],
      ["Night Musk", "31.50", "NM-50ML"],
    ]);
    expect(r.errors).toEqual([]);
    expect(r.costs.get("NM-50ML")).toEqual({ cost: "31.50", row: 2 });
  });

  it("a header that names only the SKU takes the next column as the cost", () => {
    const r = readCostFile([
      ["sku", "price we pay"],
      ["LM-250", "17.25"],
    ]);
    expect(r.costs.get("LM-250")?.cost).toBe("17.25");
  });

  it("a blank cost cell changes nothing, and blank rows are skipped", () => {
    const r = readCostFile([["sku", "cost"], ["A", ""], ["", ""], ["B", "5"]]);
    expect(r.errors).toEqual([]);
    expect(r.blank).toBe(1);
    expect(r.rows).toBe(2);
    expect([...r.costs.keys()]).toEqual(["B"]);
  });

  it("the same SKU twice is read once when the costs agree, refused when they differ", () => {
    const same = readCostFile([["A", "84"], ["A", "84.00"]]);
    expect(same.errors).toEqual([]);
    expect(same.costs.get("A")).toEqual({ cost: "84.00", row: 1 });
    const differ = readCostFile([["A", "84"], ["A", "85"]]);
    expect(codes(differ)).toEqual(["S072"]);
    expect(differ.errors[0]!.message).toBe("Row 2: “A” is already on row 1 with another cost (84.00). One cost per SKU.");
  });

  it("refuses a cost that is not an amount, and a cost with no SKU", () => {
    const r = readCostFile([["sku", "cost"], ["HS-6PC", "12O"], ["", "55"], ["X", "-3"]]);
    expect(codes(r)).toEqual(["S073", "S078", "S073"]);
    expect(r.errors[0]).toMatchObject({ row: 2, severity: "ERROR" });
    expect(r.costs.size).toBe(0);
  });

  it("a file with one column has no cost column; a header without the SKU has no SKU column", () => {
    expect(codes(readCostFile([["A"], ["B"]]))).toEqual(["S077"]);
    expect(codes(readCostFile([["sku"], ["B"]]))).toEqual(["S077"]);
    expect(codes(readCostFile([["name", "cost"], ["B", "5"]]))).toEqual(["S070"]);
    expect(readCostFile([]).rows).toBe(0);
  });

  it("matches SKUs exactly after trimming: capitals are kept", () => {
    const r = readCostFile([[" sb-blk ", "84.5"]]);
    expect([...r.costs.keys()]).toEqual(["sb-blk"]);
    expect(looseSku("SB - BLK")).toBe(looseSku("sb-blk"));
  });

  it("the download round-trips, formula guard included", () => {
    const csv = costFileCsv([
      { sku: "=EVIL", cost: 84.5 },
      { sku: "A,B", cost: null },
    ]);
    expect(csv).toBe("\uFEFFsku,cost\r\n'=EVIL,84.50\r\n\"A,B\",\r\n");
    const r = readCostFile([["sku", "cost"], ["'=EVIL", "84.50"], ["A,B", ""]]);
    expect([...r.costs]).toEqual([["=EVIL", { cost: "84.50", row: 2 }]]);
    expect(r.blank).toBe(1);
  });
});
