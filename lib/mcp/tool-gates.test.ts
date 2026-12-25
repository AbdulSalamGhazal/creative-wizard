import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TOOL_GATES, storeParts, toolRefusal } from "./tool-gates";

const registered = [
  ...readFileSync(path.join(__dirname, "tools.ts"), "utf8").matchAll(/server\.registerTool\(\s*"([a-z_]+)"/g),
].map((m) => m[1]!);
const member = (permissions: string[]) => ({ role: "viewer" as const, permissions });

describe("every MCP tool names the page it reads for", () => {
  it("lists exactly the registered tools", () => {
    expect(Object.keys(TOOL_GATES).sort()).toEqual([...registered].sort());
  });
  it("a member without Budget gets no budget from their AI, and is told what to ask for", () => {
    const m = member(["open.overview"]);
    expect(toolRefusal("get_kpis", m)).toBeNull();
    expect(toolRefusal("get_budget", m)).toContain("Open Budget · Daily");
    expect(toolRefusal("get_budget", { role: "admin", permissions: null })).toBeNull();
  });
  it("a tool nobody decided about is refused", () => {
    expect(toolRefusal("get_new_thing", member(["open.overview"]))).not.toBeNull();
  });
  it("the store tool gives each Store page's own part", () => {
    const all = { salla_feed: 1, totals_sar: 1, top_products: 1, gross_profit: 1, attribution: 1, reconciliation: 1 };
    expect(Object.keys(storeParts(member(["open.insights"]), all))).toEqual(["salla_feed", "totals_sar"]);
    expect(Object.keys(storeParts(member(["open.attribution"]), all))).toEqual(["salla_feed", "attribution", "reconciliation"]);
    expect(Object.keys(storeParts(member(["open.insights", "open.store_products", "open.attribution"]), all))).toHaveLength(6);
  });
});
