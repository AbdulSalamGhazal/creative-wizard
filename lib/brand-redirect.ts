import { permanentRedirect, redirect } from "next/navigation";
import { withBrand } from "@/lib/brand-path";
import { getActiveAccount, requestedBrandSlug } from "@/lib/tenant";

/**
 * Next's `redirect()`, put under the request's brand (2026-11 — the brand is
 * in the URL, lib/brand-path.ts). A dashboard page that redirects to
 * `/library` lands on `/urjwan/library` when it was itself served under
 * `/urjwan/…`. Async because the brand comes from the request headers:
 * write `return brandRedirect(…)` (or `await`) so control flow still ends
 * there.
 */
export async function brandRedirect(href: string): Promise<never> {
  const slug = (await requestedBrandSlug()) ?? (await getActiveAccount()).slug;
  redirect(withBrand(slug, href));
}

/** `permanentRedirect()` (308), put under the request's brand — for a moved
 *  page whose old address bookmarks still name. */
export async function brandPermanentRedirect(href: string): Promise<never> {
  const slug = (await requestedBrandSlug()) ?? (await getActiveAccount()).slug;
  permanentRedirect(withBrand(slug, href));
}

/**
 * A moved page's old address, sent on with its query string (dates, filters)
 * and any params the new page needs added — e.g. `/trends/by-type` →
 * `/trends/breakdown?view=types&from=…`. Added params win over the old ones.
 */
export async function brandRedirectKeepingQuery(
  path: string,
  params: Record<string, string | string[] | undefined>,
  add: Record<string, string> = {},
  hash = "",
): Promise<never> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (k in add) continue;
    for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) qs.append(k, one);
  }
  for (const [k, v] of Object.entries(add)) qs.set(k, v);
  const q = qs.toString();
  return brandRedirect(`${path}${q ? `?${q}` : ""}${hash}`);
}
