import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";

/** UTMs became part of Attribution on 2026-12-24; its old links open there. */
export default async function StoreUtmsRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { from, to, includeExcluded } = await searchParams;
  return brandRedirectKeepingQuery("/store/attribution", { from, to, includeExcluded });
}
