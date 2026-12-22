import { platformEnum } from "@/lib/enums";

type Platform = (typeof platformEnum)[number];

/**
 * A Landing pages table row's key (2026-12): `product::page::platform`, with
 * `none` for no product, `product` for the product's own page and `all` for
 * an unsplit row. The table keys its rows with it, and `?open=` carries it
 * for "Break down by", so the server can read that one row's split.
 */
export function lpRowKey(
  productId: string | null,
  landingPageId: string | null,
  platform: Platform | null,
): string {
  return `${productId ?? "none"}::${landingPageId ?? "product"}::${platform ?? "all"}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The row an `?open=` names, or null for anything that is not one. */
export function parseLpRowKey(
  key: string | undefined,
): { productId: string | null; landingPageId: string | null; platform: Platform | null } | null {
  if (!key) return null;
  const parts = key.split("::");
  if (parts.length !== 3) return null;
  const [product, page, platform] = parts as [string, string, string];
  if (product !== "none" && !UUID.test(product)) return null;
  if (page !== "product" && !UUID.test(page)) return null;
  if (platform !== "all" && !(platformEnum as readonly string[]).includes(platform)) return null;
  return {
    productId: product === "none" ? null : product,
    landingPageId: page === "product" ? null : page,
    platform: platform === "all" ? null : (platform as Platform),
  };
}
