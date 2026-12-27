"use client";

import { useId } from "react";
import { Info } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/ui/form-error";
import { InfoTip } from "@/components/ui/info-tip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  BUDGET_TYPE_LABEL,
  BUDGET_TYPES,
  budgetLevelsFor,
  type BudgetLevel,
  type BudgetType,
} from "@/lib/campaign-budget";
import type { AdNetwork } from "@/lib/campaign";

/** The draft the form holds — `""` = not picked yet (no silent default). */
export interface BudgetSetupDraft {
  level: BudgetLevel | "";
  type: BudgetType | "";
  endDate: string;
}

export const EMPTY_BUDGET_SETUP: BudgetSetupDraft = { level: "", type: "", endDate: "" };

/** A draft every rule accepts: both picked, and a lifetime one has its end date. */
export function budgetSetupReady(d: BudgetSetupDraft, network: AdNetwork | ""): boolean {
  if (d.level === "" || d.type === "") return false;
  if (!budgetLevelsFor(network).includes(d.level)) return false;
  return d.type !== "lifetime" || /^\d{4}-\d{2}-\d{2}$/.test(d.endDate);
}

/** The payload the actions take (validated again on the server). */
export function budgetSetupPayload(d: BudgetSetupDraft): {
  level: BudgetLevel;
  type: BudgetType;
  endDate: string | null;
} {
  return {
    level: d.level as BudgetLevel,
    type: d.type as BudgetType,
    endDate: d.type === "lifetime" ? d.endDate : null,
  };
}

/** A network change can make the picked level impossible (Google): drop it. */
export function fitBudgetToNetwork(d: BudgetSetupDraft, network: AdNetwork | ""): BudgetSetupDraft {
  const levels = budgetLevelsFor(network);
  if (levels.length === 1) return { ...d, level: levels[0]! };
  return d.level !== "" && !levels.includes(d.level) ? { ...d, level: "" } : d;
}

/**
 * Where a campaign's budget lives and what kind it is (2026-12) — "Add
 * campaign" and the setup dialog draw the same fields. The level is two cards
 * that say what each means (Studio, 2026-12-27). Google has one level, so its
 * one card is shown chosen.
 */
const LEVEL_CARD: Record<BudgetLevel, { title: string; words: string }> = {
  campaign: { title: "On the campaign", words: "one budget shared by its ad sets" },
  adset: { title: "On each ad set", words: "every ad set has its own" },
};

export function BudgetSetupFields({
  network,
  value,
  onChange,
  error,
  disabled,
}: {
  network: AdNetwork | "";
  value: BudgetSetupDraft;
  onChange: (next: BudgetSetupDraft) => void;
  error?: string | null;
  disabled?: boolean;
}) {
  const fid = useId();
  const levels = budgetLevelsFor(network);
  return (
    <div className="space-y-4">
      <Field
        label="Where the budget lives"
        tip={
          <InfoTip label="Where the budget lives">
            Where the budget lives in the ad platform. Meta CBO, and every Google campaign, is
            on the campaign; one budget per ad set is on each ad set. Uploads read the matching
            budget column.
          </InfoTip>
        }
      >
        <RadioGroup.Root
          aria-label="Where the budget lives"
          value={value.level}
          onValueChange={(level) => onChange({ ...value, level: level as BudgetLevel })}
          disabled={disabled}
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        >
          {levels.map((l) => (
            <RadioGroup.Item
              key={l}
              value={l}
              className="group flex items-start gap-2.5 rounded-md bg-surface-2 p-3 text-left outline-none ring-1 ring-inset ring-line transition-colors hover:bg-surface-3 focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:bg-module-soft data-[state=checked]:ring-2 data-[state=checked]:ring-module"
            >
              <span
                aria-hidden
                className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2 border-ink-3 group-data-[state=checked]:border-module"
              >
                <RadioGroup.Indicator className="size-2 rounded-full bg-module" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink">{LEVEL_CARD[l].title}</span>
                <span className="block text-xs text-ink-2">{LEVEL_CARD[l].words}</span>
              </span>
            </RadioGroup.Item>
          ))}
        </RadioGroup.Root>
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Budget type">
          <SegmentedControl<BudgetType | "">
            ariaLabel="Budget type"
            value={value.type}
            onChange={(type) => onChange({ ...value, type })}
            options={BUDGET_TYPES.map((t) => ({ value: t, label: BUDGET_TYPE_LABEL[t], disabled }))}
          />
        </Field>
        {value.type === "lifetime" && (
          <Field label="End date" htmlFor={`${fid}-end`}>
            <Input
              id={`${fid}-end`}
              type="date"
              value={value.endDate}
              onChange={(e) => onChange({ ...value, endDate: e.target.value })}
              disabled={disabled}
              className="tabular-nums"
            />
          </Field>
        )}
      </div>
      <p className="flex items-center gap-1.5 text-xs text-ink-2">
        <Info aria-hidden className="h-3.5 w-3.5 shrink-0" />
        Amounts are never typed here: each upload records them.
      </p>
      <FormError>{error}</FormError>
    </div>
  );
}
