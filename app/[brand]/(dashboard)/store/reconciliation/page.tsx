import { brandRedirectKeepingQuery } from "@/lib/brand-redirect";

/** Reconciliation became part of Attribution on 2026-12-24; its old links open there. */
export default async function ReconciliationRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { from, to, includeExcluded } = await searchParams;
  return brandRedirectKeepingQuery("/store/attribution", { from, to, includeExcluded });
}
