"use client";

import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/brand-nav";
import { useNavTransition } from "@/lib/nav-progress";
import { SegmentedControl } from "@/components/ui/segmented-control";

export type CampaignView = "campaigns" | "grouped" | "adsets";

const OPTIONS: ReadonlyArray<{ value: CampaignView; label: string }> = [
  { value: "campaigns", label: "Campaigns" },
  { value: "grouped", label: "With ad sets" },
  { value: "adsets", label: "Ad sets only" },
];

/**
 * The params every view of the Campaigns page reads the same way — the dates,
 * the filters, the Excluded switch and the split. Sort, columns and the open
 * row belong to one view's table, so a switch leaves them behind.
 */
const SHARED_PARAMS = [
  "from",
  "to",
  "platforms",
  "objectives",
  "statuses",
  "budget",
  "q",
  "includeExcluded",
  "by",
] as const;

/**
 * Campaigns · With ad sets · Ad sets only (2026-12, Ads list 5.4–5.6) — one
 * page, three views. "Ad sets only" is the flat ranking at /ad-sets (its own
 * saved views and columns, kept as they were); the other two are /campaigns.
 */
export function CampaignViewSwitch({ value }: { value: CampaignView }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startNav] = useNavTransition();

  const onChange = (next: CampaignView) => {
    if (next === value) return;
    const params = new URLSearchParams();
    for (const k of SHARED_PARAMS) {
      const v = searchParams.get(k);
      if (v !== null) params.set(k, v);
    }
    if (next === "grouped") params.set("show", "grouped");
    const path = next === "adsets" ? "/ad-sets" : "/campaigns";
    const qs = params.toString();
    // The view is part of the address: an explicit "view=none" keeps a bare
    // address from landing on the user's default saved view instead.
    const href = qs ? `${path}?${qs}` : `${path}?view=none`;
    startNav(() => router.push(href, { scroll: false }));
  };

  return (
    <SegmentedControl ariaLabel="Show campaigns, ad sets under them, or ad sets only" options={OPTIONS} value={value} onChange={onChange} />
  );
}
