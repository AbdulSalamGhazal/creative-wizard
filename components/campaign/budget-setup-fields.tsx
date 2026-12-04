"use client";

import { useId } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/ui/form-error";
import { InfoTip } from "@/components/ui/info-tip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  BUDGET_LEVEL_LABEL,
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
 * Where a campaign's budget lives and what kind it is (2026-12) — the create
 * form and the setup dialog draw the same three fields. Google has one level,
 * so its choice is shown, not offered.
 */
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
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <Field
        label="Budget set on"
        tip={
          <InfoTip label="Where the budget is set">
            Where the budget lives in the ad platform. Meta CBO, and every Google campaign, is
            Campaign; one budget per ad set is Ad set. Uploads read the matching budget column.
          </InfoTip>
        }
      >
        <SegmentedControl<BudgetLevel | "">
          ariaLabel="Budget set on"
          value={value.level}
          onChange={(level) => onChange({ ...value, level })}
          options={levels.map((l) => ({
            value: l,
            label: BUDGET_LEVEL_LABEL[l],
            disabled,
          }))}
          className="text-xs"
        />
      </Field>
      <Field label="Budget type">
        <SegmentedControl<BudgetType | "">
          ariaLabel="Budget type"
          value={value.type}
          onChange={(type) => onChange({ ...value, type })}
          options={BUDGET_TYPES.map((t) => ({ value: t, label: BUDGET_TYPE_LABEL[t], disabled }))}
          className="text-xs"
        />
      </Field>
      {value.type === "lifetime" && (
        <Field label="Ends on" htmlFor={`${fid}-end`}>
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
      <FormError className="sm:col-span-3">{error}</FormError>
    </div>
  );
}
