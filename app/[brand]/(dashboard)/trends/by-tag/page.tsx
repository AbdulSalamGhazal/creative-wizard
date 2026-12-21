import { brandRedirect } from "@/lib/brand-redirect";

// The "tag" concept was renamed "angle" (2026-09), and Angles became
// Breakdown's Angles view (2026-12). Kept so old bookmarks still land.
export default async function ByTagRedirect() {
  return brandRedirect("/trends/breakdown");
}
