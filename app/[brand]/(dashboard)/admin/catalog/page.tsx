import { brandRedirect } from "@/lib/brand-redirect";

/**
 * The old Configuration page. Its last two tabs left on 2026-12-25 — Brands to
 * its own page, notification routing to Notifications — and every `?tab=` it
 * ever had still opens the new place: those links are in bookmarks and in old
 * notifications.
 */
const MOVED_TABS: Record<string, string> = {
  brands: "/admin/brands",
  notifications: "/notifications?view=who",
  products: "/library?tab=products",
  angles: "/library?tab=angles",
  tags: "/library?tab=angles", // pre-rename bookmarks (tag → angle, 2026-09)
  rating: "/ads-settings?tab=rating",
  exclusions: "/ads-settings?tab=exclusions",
  platforms: "/ads-settings?tab=columns",
  mapping: "/ads-settings?tab=columns",
  store_fields: "/store/uploads?tab=fields",
  status: "/ads-settings?tab=window",
};

export default async function ConfigurationRedirect({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  return brandRedirect((tab && MOVED_TABS[tab]) || "/admin/brands");
}
