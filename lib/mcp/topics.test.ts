import { describe, expect, it } from "vitest";
import { AI_TOPICS, topicsFor } from "./topics";
import { TOOL_GATES } from "./tool-gates";

describe("Connect your AI says what the AI can read", () => {
  it("names every tool once", () => {
    expect(AI_TOPICS.flatMap((t) => t.tools).sort()).toEqual(Object.keys(TOOL_GATES).sort());
  });

  it("shows a member only what their pages open", () => {
    const budgetOnly = topicsFor((p) => p === "open.budget_daily").map((t) => t.label);
    expect(budgetOnly).toEqual(["The month so far", "Budget", "Your brands, products and how fresh the data is"]);
    expect(topicsFor(() => true)).toHaveLength(AI_TOPICS.length);
  });
});
