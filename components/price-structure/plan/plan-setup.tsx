"use client";

import { SegmentedControl } from "@/components/ui/segmented-control";
import { planDates, planDays, type PlanResult } from "@/price-structure/engine/plan";
import type { Plan, PlanAds, PlanGoal } from "@/price-structure/engine/types";
import { num2 } from "@/price-structure/format";
import { Field, NumberField } from "../fields";
import { PlanDates } from "./plan-dates";

/** What the page's numbers cover. */
export type Per = "plan" | "day" | "week" | "month";
export const PER_OPTIONS: readonly Per[] = ["plan", "day", "week", "month"];

/** The plan's dates in the setup row, with how many days they are. */
export function PlanPeriod({ plan, onChange, extrasExist, readOnly }: { plan: Plan; onChange: (fn: (p: Plan) => Plan) => void; /** Budget holds extra costs a plan with no dates can't count. */ extrasExist: boolean; readOnly: boolean }) {
  const dates = planDates(plan);
  const days = planDays(plan);
  return (
    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <PlanDates value={dates} disabled={readOnly} onChange={(r) => onChange((p) => ({ ...p, from: r?.from, to: r?.to }))} />
      <span className="text-xs tabular-nums text-ink-2">{dates ? `${days} ${days === 1 ? "day" : "days"}` : extrasExist ? "30 days. Extra costs need dates." : "30 days"}</span>
    </span>
  );
}

/** What the page's numbers cover: the right end of the setup row. */
export function PerSwitch({ per, onPer, dated }: { per: Per; onPer: (p: Per) => void; dated: boolean }) {
  return (
    <SegmentedControl<Per>
      ariaLabel="Show numbers for"
      value={per}
      onChange={onPer}
      options={[
        ...(dated ? [{ value: "plan" as const, label: "Whole plan" }] : []),
        { value: "day", label: "Day" },
        { value: "week", label: "Week" },
        { value: "month", label: dated ? "30 days" : "Month" },
      ]}
    />
  );
}

/**
 * What the plan starts from, at the head of its figures: the orders (or the
 * revenue to reach), and what sets the ad spend (each offer's own ad cost, or
 * the CML to end at). Switching a start point carries today's numbers over, so
 * nothing jumps.
 */
export function PlanSetup({
  plan,
  result,
  onChange,
  readOnly,
}: {
  plan: Plan;
  result: PlanResult;
  onChange: (fn: (p: Plan) => Plan) => void;
  readOnly: boolean;
}) {
  const dates = planDates(plan);
  const days = planDays(plan);
  const goalBy: PlanGoal = plan.goalBy ?? "orders";
  const adBy: PlanAds = plan.adBy ?? "offers";
  const setGoalBy = (next: PlanGoal) =>
    onChange((p) =>
      next === "revenue"
        ? { ...p, goalBy: next, revenueGoal: result.total.gross > 0 ? Math.round(result.total.gross * days) : (p.revenueGoal ?? 0) }
        : { ...p, goalBy: next, ordersPerDay: result.target > 0 ? Math.round(result.target * 10) / 10 : p.ordersPerDay },
    );
  const setAdBy = (next: PlanAds) =>
    onChange((p) => ({
      ...p,
      adBy: next,
      ...(next === "cml" && p.cmlGoal === undefined ? { cmlGoal: result.total.margin > 0 ? Math.round(result.total.margin * 1000) / 1000 : 0.4 } : {}),
    }));

  return (
    <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
      <Field
        label="Start from"
        hint={
          goalBy === "revenue"
            ? `Incl. VAT, for ${dates ? "these dates" : "30 days"} · ${num2(Math.round(result.offers.orders * 10) / 10)} orders a day`
            : `${num2(Math.round(plan.ordersPerDay * 7))} a week · ${num2(Math.round(plan.ordersPerDay * 30))} a month`
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<PlanGoal>
            ariaLabel="Start from"
            value={goalBy}
            onChange={setGoalBy}
            options={[
              { value: "orders", label: "Orders", disabled: readOnly },
              { value: "revenue", label: "Revenue", disabled: readOnly },
            ]}
          />
          {goalBy === "orders" ? (
            <NumberField ariaLabel="Orders per day" unit="a day" min={0} value={plan.ordersPerDay} wrapperClassName="w-28" disabled={readOnly} onChange={(v) => onChange((p) => ({ ...p, ordersPerDay: v }))} />
          ) : (
            <NumberField ariaLabel="Revenue to reach" unit="SAR" min={0} value={plan.revenueGoal ?? 0} wrapperClassName="w-36" disabled={readOnly} onChange={(v) => onChange((p) => ({ ...p, revenueGoal: v }))} />
          )}
        </div>
      </Field>
      <Field label="Ad spend from">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<PlanAds>
            ariaLabel="Ad spend from"
            value={adBy}
            onChange={setAdBy}
            options={[
              { value: "offers", label: "Offers", title: "Each offer's own ad cost, set in the Lab", disabled: readOnly },
              { value: "cml", label: "CML target", title: "What the CML you need leaves for ads", disabled: readOnly },
            ]}
          />
          {adBy === "cml" && (
            <NumberField ariaLabel="CML to end at" unit="%" pct min={0} max={95} value={plan.cmlGoal ?? 0} wrapperClassName="w-20" disabled={readOnly} onChange={(v) => onChange((p) => ({ ...p, cmlGoal: v }))} />
          )}
        </div>
      </Field>
    </div>
  );
}
