import { TOOL_GATES } from "@/lib/mcp/tool-gates";
import { passes } from "@/lib/page-gates";
import type { Permission } from "@/lib/permissions";

/**
 * What a member's AI can read, in the words of the menu, each with something
 * to ask it (Connect your AI, 2026-12-25). Every tool belongs to one topic —
 * `topics.test.ts` fails on a tool nobody is told about.
 */
export const AI_TOPICS: ReadonlyArray<{ label: string; ask: string; tools: readonly string[] }> = [
  {
    label: "Ad results",
    ask: "How did our ads do last week against the week before?",
    tools: ["get_kpis", "get_timeseries", "get_summary"],
  },
  {
    label: "Creatives",
    ask: "Which videos had the best return this month, and which angle do they share?",
    tools: ["list_creatives", "get_creative"],
  },
  {
    label: "Campaigns and ad sets",
    ask: "Why did this campaign get worse this week?",
    tools: ["list_campaigns", "get_campaign", "diagnose_campaign"],
  },
  {
    label: "Canvas",
    ask: "Which creatives win in one ad set and lose in another?",
    tools: ["get_canvas_patterns"],
  },
  {
    label: "Funnel",
    ask: "Where do we lose people between the click and the purchase?",
    tools: ["get_funnel"],
  },
  {
    label: "Landing pages",
    ask: "Which landing page turns the most visits into orders?",
    tools: ["get_landing_pages"],
  },
  {
    label: "Trends and fatigue",
    ask: "Which creatives are getting tired?",
    tools: ["get_trends"],
  },
  {
    label: "The month so far",
    ask: "How is the month going, and what needs action now?",
    tools: ["get_home", "get_brands_overview"],
  },
  {
    label: "Budget",
    ask: "Are we on plan this month, and which platform is furthest off?",
    tools: ["get_budget", "get_budget_review"],
  },
  {
    label: "Store",
    ask: "How many new customers came back for a second order?",
    tools: ["get_store"],
  },
  {
    label: "Pricing",
    ask: "What did we really earn per order this month?",
    tools: ["get_actual_cml", "get_pricing_setup"],
  },
  {
    label: "Reports",
    ask: "Read this week's report and tell me what changed.",
    tools: ["list_reports", "get_report"],
  },
  {
    label: "Your brands, products and how fresh the data is",
    ask: "When was the last ads upload for each platform?",
    tools: ["list_brands", "list_products", "get_data_freshness"],
  },
];

/** The topics a holder of `has` can really ask about. */
export function topicsFor(has: (p: Permission) => boolean) {
  return AI_TOPICS.filter((t) => t.tools.some((tool) => passes(TOOL_GATES[tool]!, has)));
}
