"use client";

import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { newId } from "@/price-structure/engine/ids";
import { METRIC_LIST, METRICS } from "@/price-structure/engine/metrics";
import { eligibleRoasTargets } from "@/price-structure/engine/targets";
import type { MetricKey, Target } from "@/price-structure/engine/types";
import { NumberField } from "../fields";
import { RoasTargetPicker } from "../roas-target-picker";
import { SectionCard } from "../section-card";
import { useVersion } from "../version-provider";

const UNIT_LABEL = { pct: "%", sar: "SAR", x: "×", usd: "$" } as const;

/** The targets, at the top of the Lab: per target its switch, its number and remove, then A and B as two large figures. */
export function TargetsEditor() {
  const { open, updateData, access } = useVersion();
  if (!open) return null;
  const targets = open.data.targets;
  const setTargets = (fn: (t: Target[]) => Target[]) => updateData("data.targets", (d) => ({ ...d, targets: fn(d.targets) }));
  const patch = (id: string, p: Partial<Target>) => setTargets((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));
  const add = () => setTargets((ts) => [...ts, { id: newId(), metric: "margin", a: 0.25, b: 0.35, enabled: true }]);
  const eligible = eligibleRoasTargets(targets);

  return (
    <SectionCard
      id="targets"
      title="Targets"
      info="Every offer below shows whether it reaches B, reaches A or misses. Turn a target off to leave it out."
      actions={
        access.edit ? (
          <Button type="button" size="sm" variant="outline" onClick={add}>
            <Plus aria-hidden /> Add target
          </Button>
        ) : undefined
      }
      contentClassName="space-y-3"
    >
      <fieldset disabled={!access.edit} className="min-w-0 space-y-3">
      {targets.length === 0 ? (
        <p className="text-xs text-ink-2">No targets yet.</p>
      ) : (
        <ul className="space-y-4">
          {targets.map((t) => {
            const meta = METRICS[t.metric];
            const unit = UNIT_LABEL[meta.unit];
            const pct = meta.unit === "pct";
            const sign = meta.higherIsBetter ? "≥" : "≤";
            const rule = meta.higherIsBetter ? "Higher is better" : "Lower is better";
            return (
              <li key={t.id} className="space-y-2">
                <div className="flex items-center gap-2">
                  <Switch checked={t.enabled} onCheckedChange={(v) => patch(t.id, { enabled: v })} aria-label={`${meta.label} target on`} />
                  <div className="min-w-0 flex-1 sm:max-w-64">
                    <Select value={t.metric} onValueChange={(m) => patch(t.id, { metric: m as MetricKey })}>
                      <SelectTrigger size="sm" className="h-8 w-full text-xs" aria-label="Target metric">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {/* Monthly numbers belong to the plan; one chosen before stays readable. */}
                        {METRIC_LIST.filter((m) => !m.monthly || m.key === t.metric).map((m) => (
                          <SelectItem key={m.key} value={m.key}>
                            {m.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {access.edit && (
                    <Button type="button" size="icon-xs" variant="ghost" className="ml-auto" aria-label="Remove target" title="Remove" onClick={() => setTargets((ts) => ts.filter((x) => x.id !== t.id))}>
                      <X aria-hidden />
                    </Button>
                  )}
                </div>
                <div className={cn("grid grid-cols-2 gap-3", !t.enabled && "opacity-60")}>
                  {(["a", "b"] as const).map((k) => (
                    <label key={k} className="min-w-0 space-y-1.5 rounded-md bg-surface-2 p-3" title={rule}>
                      <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                        <span className="text-label text-ink-2">Target {k.toUpperCase()}</span>
                        <span className="text-xs text-ink-2">
                          {k === "a" ? "minimum" : "goal"} {sign}
                        </span>
                      </span>
                      <NumberField
                        value={t[k]}
                        pct={pct}
                        unit={unit}
                        ariaLabel={`Target ${k.toUpperCase()}`}
                        className="h-11 bg-surface text-xl font-bold"
                        onChange={(v) => patch(t.id, k === "a" ? { a: v } : { b: v })}
                      />
                    </label>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {eligible.length >= 2 ? (
        <div className="flex justify-end">
          <RoasTargetPicker />
        </div>
      ) : eligible.length === 0 ? (
        <p className="text-xs text-ink-2">Turn on a CML target to see the ROAS and the cost per order each offer needs.</p>
      ) : null}
      </fieldset>
    </SectionCard>
  );
}
