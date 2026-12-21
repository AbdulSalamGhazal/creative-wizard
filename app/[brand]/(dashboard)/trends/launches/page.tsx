import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";

type SearchParams = Record<string, string | string[] | undefined>;

// Analyzers → Launches became Fatigue (2026-12, list 13.1). Kept as a stub so
// bookmarks — with their launch dates and filters — still land.
export default async function TrendsLaunchesRedirect({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return brandRedirectKeepingQuery("/trends/fatigue", await searchParams);
}
