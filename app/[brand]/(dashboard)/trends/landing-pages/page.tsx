import { brandRedirect } from "@/lib/brand-redirect";

type SearchParams = Record<string, string | string[] | undefined>;

// Analyzers → LPs became the main-menu Landing pages (10.1, 2026-12). Kept as a
// stub so bookmarks and shared links — with their dates and filters — still land.
export default async function TrendsLandingPagesRedirect({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) qs.append(k, one);
  }
  const q = qs.toString();
  return brandRedirect(q ? `/landing-pages?${q}` : "/landing-pages");
}
