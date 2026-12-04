import { brandPermanentRedirect } from "@/lib/brand-redirect";

export const metadata = { title: "Pricing · CML" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Pricing · Actual became Pricing · CML (2026-12-04): its plan comparison
 * moved to Plan's "vs actual". Old bookmarks land on CML, range and version
 * kept.
 */
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) if (typeof v === "string") q.set(k, v);
  const qs = q.toString();
  return brandPermanentRedirect(`/price-structure/cml${qs ? `?${qs}` : ""}`);
}
