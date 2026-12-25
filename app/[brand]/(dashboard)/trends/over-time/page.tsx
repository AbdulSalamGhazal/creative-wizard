import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";

type SearchParams = Record<string, string | string[] | undefined>;

// Analyzers → Changes merged into the Overview as its What changed section
// (2026-12, list 1.24). Kept as a stub so bookmarks — with their dates,
// filters and `dim` — land on that section.
export default async function TrendsOverTimeRedirect({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return brandRedirectKeepingQuery("/overview", await searchParams, {}, "#what-changed");
}
