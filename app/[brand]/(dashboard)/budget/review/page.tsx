import { brandRedirect } from "@/lib/brand-redirect";

/** Review was removed in the 2026-12-24 rebuild: who changed a plan, and its first version, are in the Plan page's history. The months compared stay in the MCP (`get_budget_review`). */
export default async function BudgetReviewRedirect() {
  return brandRedirect("/budget/plan");
}
