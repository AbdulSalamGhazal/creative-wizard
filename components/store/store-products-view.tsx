"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { AdCosts } from "@/db/queries/price-structure-actual";
import { usd0 } from "@/lib/format";
import { shallowParams } from "@/lib/shallow-url";
import { AdCostsView } from "./ad-costs-view";

/**
 * Store → Products holds two readings of one list (2026-12-24): the products
 * with their SKUs and unit costs, and the ad costs each advertised product
 * brings them. `?view=ads` is presentation only — both are already in the tab.
 */
export function StoreProductsView({ costs, canEdit, children }: { costs: AdCosts; canEdit: boolean; children: ReactNode }) {
  const view = useSearchParams().get("view") === "ads" ? "ads" : "products";
  const show = (next: "ads" | "products") =>
    shallowParams((p) => {
      if (next === "ads") p.set("view", "ads");
      else p.delete("view");
    }, "push");
  const loose = costs.rows.filter((r) => r.by === "none" && r.spendUsd > 0);
  return (
    <div className="space-y-3">
      <SegmentedControl
        ariaLabel="Show products or ad costs"
        value={view}
        onChange={show}
        options={[
          { value: "products", label: "Products" },
          { value: "ads", label: "Ad costs" },
        ]}
      />
      {view === "products" && loose.length > 0 && (
        <Callout tone="warn" className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {usd0(loose.reduce((s, r) => s + r.spendUsd, 0))} of ad spend in the last 30 days belongs to no product:{" "}
            {loose.map((r, i) => (
              <span key={r.id}>
                {i > 0 && ", "}
                <bdi>{r.name}</bdi>
              </span>
            ))}
          </span>
          <Button type="button" variant="outline" size="xs" onClick={() => show("ads")}>
            {canEdit ? "Choose products" : "See ad costs"}
          </Button>
        </Callout>
      )}
      {view === "ads" ? <AdCostsView costs={costs} canEdit={canEdit} /> : children}
    </div>
  );
}
