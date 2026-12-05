"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setUsdToSarRate } from "@/app/actions/account";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { fxRate } from "@/lib/format";

/**
 * The brand's ONE USD→SAR rate (2026-12-05): Budget, every Pricing version,
 * SAR ad uploads and the MCP read it. Type a rate, Enter or Save; Escape
 * puts the stored one back.
 */
export function UsdSarRateControl({ brandId, rate }: { brandId: string; rate: number }) {
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft === null ? null : Number(draft);
  const changed = value !== null && draft !== "" && value !== rate;

  const save = () => {
    if (value === null || !changed) return;
    if (!Number.isFinite(value) || value <= 0 || value > 100) {
      toast.error("The rate must be greater than 0 and at most 100");
      return;
    }
    startTransition(async () => {
      const res = await safeAction(() => setUsdToSarRate({ id: brandId, rate: value }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't update the rate");
        return;
      }
      // The action revalidated: this page arrived re-rendered in its response.
      setDraft(null);
      toast.success(`USD → SAR set to ${fxRate(value)}`);
    });
  };

  return (
    <div className="flex items-center gap-1.5">
      <Input
        type="number"
        inputMode="decimal"
        step="0.0001"
        min={0.0001}
        max={100}
        aria-label="SAR per US dollar"
        value={draft ?? String(rate)}
        disabled={pending}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            save();
          } else if (e.key === "Escape") {
            setDraft(null);
          }
        }}
        className="h-7 w-24 text-xs tabular-nums"
      />
      <span className="text-xs text-ink-3">SAR</span>
      {changed && (
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={save} className="h-7 text-xs">
          Save
        </Button>
      )}
    </div>
  );
}
