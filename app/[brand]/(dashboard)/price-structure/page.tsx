import { brandRedirect } from "@/lib/brand-redirect";

/** The module's index is the Lab; the open setup travels along. */
export default async function PriceStructureIndex({
  searchParams,
}: {
  searchParams: Promise<{ v?: string }>;
}) {
  const { v } = await searchParams;
  return brandRedirect(v ? `/price-structure/lab?v=${encodeURIComponent(v)}` : "/price-structure/lab");
}
