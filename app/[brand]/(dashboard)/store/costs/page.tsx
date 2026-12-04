import { brandRedirect } from "@/lib/brand-redirect";

// Store → Product costs became Store → Products (2026-12-04, user decision:
// the page is the brand's products list, costs are one thing on it).
export default async function StoreCostsRedirect() {
  return brandRedirect("/store/products");
}
