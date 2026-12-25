import { brandPermanentRedirect } from "@/lib/brand-redirect";

export const metadata = { title: "Pricing · Results" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Pricing · CML (and Actual before it) became Results (2026-12-25). Old bookmarks land there, the range kept. */
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) if (typeof v === "string" && (k === "from" || k === "to")) q.set(k, v);
  const qs = q.toString();
  return brandPermanentRedirect(`/price-structure/results${qs ? `?${qs}` : ""}`);
}
