import { brandRedirect } from "@/lib/brand-redirect";

// The Video page went (17, 2026-12): each video's hook, hold and complete rates
// and its viewer curve live on its own page, and the rates stay on Ads. Kept as
// a stub so bookmarks and shared links land on Ads, filtered to videos.
export default async function TrendsVideoRedirect() {
  return brandRedirect("/summary?types=video");
}
