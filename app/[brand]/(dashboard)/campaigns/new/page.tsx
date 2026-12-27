import { brandRedirect } from "@/lib/brand-redirect";

/**
 * "Add campaign" is a dialog over the Campaigns page (2026-12-27). This old
 * address opens it there; the list decides who may see it.
 */
export default async function NewCampaignPage() {
  return brandRedirect("/campaigns?new=1");
}
