import type { SessionUser } from "@/lib/auth";
import { can } from "@/lib/auth";
import { HOME_GATE, PAGE_PERMS, passes, type Gate } from "@/lib/page-gates";
import { permissionLabel } from "@/lib/permissions";

/**
 * A member's AI reads what the member may open (2026-12-25, with a grant per
 * page): each tool names the page it reads for, and ANY of the listed ones is
 * enough. A tool missing here is refused — `tool-gates.test.ts` fails first.
 */
const P = PAGE_PERMS;
export const TOOL_GATES: Record<string, Gate> = {
  // Names, ids and dates only: every other tool needs them to be asked at all.
  list_brands: null,
  list_products: null,
  get_data_freshness: null,
  // Its parts are split further, as the page's are (`homeAccess`).
  get_home: HOME_GATE,
  get_brands_overview: HOME_GATE,
  get_kpis: [P["/overview"], P["/summary"], P["/compare"]],
  get_timeseries: [P["/overview"], P["/compare"], P["/trends/breakdown"]],
  list_creatives: [P["/library"], P["/summary"]],
  get_creative: [P["/library"]],
  list_campaigns: [P["/campaigns"]],
  get_campaign: [P["/campaigns"]],
  diagnose_campaign: [P["/campaigns"]],
  get_summary: [P["/summary"]],
  get_funnel: [P["/funnel"]],
  get_trends: [P["/trends/breakdown"], P["/trends/fatigue"]],
  get_canvas_patterns: [P["/canvas"]],
  get_landing_pages: [P["/landing-pages"]],
  get_budget: [P["/budget"], P["/budget/plan"]],
  get_budget_review: [P["/budget"], P["/budget/plan"]],
  // Its parts are split further — `storeParts`.
  get_store: [P["/store/insights"], P["/store/attribution"]],
  get_actual_cml: [P["/price-structure/results"]],
  get_pricing_setup: [P["/price-structure/lab"], P["/price-structure/plan"]],
  // A block from a page closed to the reader is withheld inside the answer.
  list_reports: [P["/reports"]],
  get_report: [P["/reports"]],
};

type Holder = Pick<SessionUser, "role" | "permissions">;

/** Why `user` can't use `tool`, or null when they can. */
export function toolRefusal(tool: string, user: Holder): string | null {
  const gate = TOOL_GATES[tool];
  if (gate === undefined) return "This tool isn't open to anyone yet.";
  if (passes(gate, (p) => can(user, p))) return null;
  const names = (typeof gate === "string" ? [gate] : (gate ?? [])).map((p) => `«${permissionLabel(p)}»`);
  return `You don't have access to this. Ask an admin for the ${names.join(" or ")} permission.`;
}

/** What `get_store` says that isn't on Insights: Attribution's own parts, and unit costs. */
const ATTRIBUTION_PARTS = ["attribution", "reconciliation"];
const FEED_PARTS = ["store_data_through", "salla_feed"];

/** `get_store`'s payload cut to the Store pages `user` may open. */
export function storeParts(user: Holder, data: Record<string, unknown>): Record<string, unknown> {
  const insights = can(user, P["/store/insights"]);
  const attribution = can(user, P["/store/attribution"]);
  const costs = can(user, P["/store/products"]);
  return Object.fromEntries(
    Object.entries(data).filter(([key]) => {
      if (FEED_PARTS.includes(key)) return true;
      if (ATTRIBUTION_PARTS.includes(key)) return attribution;
      return insights && (costs || (key !== "gross_profit" && key !== "top_products"));
    }),
  );
}
