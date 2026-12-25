import type { Gate } from "@/lib/page-gates";

/** Words and shapes a brand's setup shares between the server and the page. */

/** What a new brand still needs, in the order it is done. */
export type BrandSetupStep = "orders" | "product" | "costs" | "ads" | "budget";

export const BRAND_SETUP: Record<
  BrandSetupStep,
  {
    label: string;
    href: string;
    /** Who can do it — nobody else is shown the line. */
    gate: Gate;
  }
> = {
  orders: { label: "Upload the first store orders", href: "/store/uploads/new", gate: "store.upload" },
  product: { label: "Add the first product", href: "/store/products", gate: "config.store" },
  costs: { label: "Enter unit costs", href: "/store/products", gate: "config.store" },
  ads: { label: "Upload the first ads", href: "/uploads/new", gate: "upload.import" },
  budget: { label: "Plan the first budget", href: "/budget/plan", gate: "budget.manage" },
};

/** What starting from another brand brought with it. */
export interface BrandCopy {
  columnNames: number;
}

/** What goes with a brand when it is deleted. */
export interface BrandDeletionSummary {
  creatives: number;
  campaigns: number;
  adRecords: number;
  /** USD. */
  spend: number;
  orders: number;
  budgetMonths: number;
  pricingSetups: number;
  comments: number;
  salla: boolean;
}
