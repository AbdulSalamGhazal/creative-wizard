"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setDeliveryRate } from "@/app/actions/account";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";

/** A fraction as the percent the control shows: 0.85 → "85", 0.825 → "82.5". */
const asPct = (rate: number) => String(Math.round(rate * 1000) / 10);

/**
 * The brand's ONE delivery rate (2026-12-05): every Pricing version's plan
 * model and Pricing · Results read it. Typed as a percent; Enter or Save; Escape
 * puts the stored one back.
 */
export function DeliveryRateControl({ brandId, rate }: { brandId: string; rate: number }) {
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft === null || draft === "" ? null : Number(draft);
  const changed = value !== null && value !== Number(asPct(rate));

  const save = () => {
    if (value === null || !changed) return;
    if (!Number.isFinite(value) || value < 1 || value > 100) {
      toast.error("The delivery rate must be between 1% and 100%");
      return;
    }
    startTransition(async () => {
      const res = await safeAction(() => setDeliveryRate({ id: brandId, rate: value / 100 }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't update the delivery rate");
        return;
      }
      // The action revalidated: this page arrived re-rendered in its response.
      setDraft(null);
      toast.success(`Delivery rate set to ${asPct(value / 100)}%`);
    });
  };

  return (
    <div className="flex items-center gap-1.5">
      <Input
        type="number"
        inputMode="decimal"
        step="0.1"
        min={1}
        max={100}
        aria-label="Delivery rate, percent of placed orders"
        value={draft ?? asPct(rate)}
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
        className="h-7 w-20 text-xs tabular-nums"
      />
      <span className="text-xs text-ink-3">%</span>
      {changed && (
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={save} className="h-7 text-xs">
          Save
        </Button>
      )}
    </div>
  );
}
