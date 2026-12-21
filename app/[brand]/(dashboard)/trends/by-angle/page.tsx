import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";

type SearchParams = Record<string, string | string[] | undefined>;

// Angles became Breakdown's Angles view (2026-12, list 12.3).
// Kept as a stub so bookmarks — with their dates and filters — still land.
export default async function ByAngleRedirect({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return brandRedirectKeepingQuery("/trends/breakdown", await searchParams, { view: "angles" });
}
