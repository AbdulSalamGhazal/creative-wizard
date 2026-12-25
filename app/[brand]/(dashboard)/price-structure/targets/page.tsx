import { brandPermanentRedirect } from "@/lib/brand-redirect";

export const metadata = { title: "Pricing · Lab" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Pricing · Targets sit at the top of the Lab (2026-12-25). Old bookmarks land there, the open setup kept. */
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { v } = await searchParams;
  return brandPermanentRedirect(`/price-structure/lab${typeof v === "string" ? `?v=${encodeURIComponent(v)}` : ""}`);
}
