import { brandPermanentRedirect } from "@/lib/brand-redirect";

export const metadata = { title: "Pricing · Lab" };

type Params = Promise<{ path?: string[] }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Pricing · Products & offers became the Lab (2026-12-25). Old links keep their product, offer and setup. */
export default async function Page({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { path = [] } = await params;
  const { v } = await searchParams;
  const to = ["/price-structure/lab", ...path.map((p) => encodeURIComponent(decodeURIComponent(p)))].join("/");
  return brandPermanentRedirect(`${to}${typeof v === "string" ? `?v=${encodeURIComponent(v)}` : ""}`);
}
