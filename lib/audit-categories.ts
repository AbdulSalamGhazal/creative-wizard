import type { AuditEntityType } from "@/lib/audit";

/**
 * One label per audit entity type. Typed as a FULL Record, so adding a new
 * entity type to `AuditEntityType` fails compilation until it's labelled here —
 * the old hand-kept array had silently fallen three categories behind
 * (campaign, store, budget were unreachable in the filter).
 */
export const AUDIT_CATEGORY_LABEL: Record<AuditEntityType, string> = {
  creative: "Creatives",
  campaign: "Ad sets",
  parent_campaign: "Campaigns",
  product: "Products",
  landing_page: "Landing pages",
  angle: "Angles",
  // Legacy: rows written before the 2026-09 tag → angle rename.
  tag: "Tags (legacy)",
  upload: "Ad uploads",
  store: "Store",
  budget: "Budget",
  audience: "Funnel audience",
  notification: "Notifications",
  comment: "Comments",
  price_structure: "Pricing",
  report: "Reports",
  exclusion: "Exclusions",
  user: "Team",
  mapping: "Column names",
  auth: "Sign-ins",
  view: "Views",
  rating: "Rate rules",
  account: "Brands",
};

export const AUDIT_CATEGORY_OPTIONS = (
  Object.entries(AUDIT_CATEGORY_LABEL) as Array<[AuditEntityType, string]>
).map(([value, label]) => ({ value, label }));

/** `?category=` as a category, or nothing when it isn't one. */
export function auditCategory(raw: string | undefined): AuditEntityType | undefined {
  return AUDIT_CATEGORY_OPTIONS.find((c) => c.value === raw)?.value;
}
