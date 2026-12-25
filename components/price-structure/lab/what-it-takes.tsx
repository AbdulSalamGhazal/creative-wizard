"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ListHeading } from "@/components/creative/list-heading";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { InfoTip } from "@/components/ui/info-tip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import { evaluateOffer } from "@/price-structure/engine/evaluate";
import { goalSeek, LEVERS, leverNow, type GoalSeekResult, type LeverKey, type LeverMeta } from "@/price-structure/engine/goal-seek";
import { METRICS, metricValue } from "@/price-structure/engine/metrics";
import type { Offer, Product, Target, VersionData } from "@/price-structure/engine/types";
import { formatMetric, money2, pct1, pp1, roas2, signedPct1, usd2 } from "@/price-structure/format";
import { SectionCard } from "../section-card";

function leverValue(meta: LeverMeta, v: number): string {
  switch (meta.unit) {
    case "sar":
      return `${money2(v)} SAR`;
    case "usd":
      return usd2(v);
    case "x":
      return `${roas2(v)}×`;
    case "pct":
      return pct1(v);
  }
}

/** A solved cell: "≥ value" / "≤ value", then "✓ already" or the change from now (brief §5.7). */
function GoalCell({ result, meta }: { result: GoalSeekResult; meta: LeverMeta }) {
  if (result.kind === "always") return <span className="text-ink-2">Met at any value</span>;
  if (result.kind === "unreachable") return <span className="text-ink-2">Not reachable</span>;
  const arrow = result.direction === "gte" ? "≥" : "≤";
  let note: string | null = null;
  if (result.alreadyMet) note = "✓ already";
  else if (meta.unit === "pct") note = pp1(result.value - result.now);
  else if (result.now !== 0) note = signedPct1(result.value / result.now - 1);
  return (
    <span className="tabular-nums">
      {arrow} {leverValue(meta, result.value)}
      {note && <span className={cn("ml-1.5 text-[11px]", result.alreadyMet ? "text-pos" : "text-ink-2")}>{note}</span>}
    </span>
  );
}

/**
 * "What would it take" for the open offer (a card beside the calculation since
 * Studio, 2026-12-26; it was a window): how far each thing must move, alone,
 * for the offer to reach a target.
 */
export function WhatItTakes({ product, offer, data }: { product: Product; offer: Offer; data: VersionData }) {
  const [targetId, setTargetId] = useState("");
  const targets = data.targets.filter((t) => !METRICS[t.metric].monthly);
  const target = targets.find((t) => t.id === targetId) ?? targets.find((t) => t.enabled) ?? targets[0] ?? null;
  if (!target) {
    return (
      <SectionCard title={TITLE} subtitle={<bdi>{offer.name}</bdi>}>
        <p className="text-xs text-ink-2">Add a target above to see how far each number must move to reach it.</p>
      </SectionCard>
    );
  }
  const now = formatMetric(target.metric, metricValue(evaluateOffer(product, offer, data.settings), target.metric));
  return (
    <LeverTable
      data={data}
      product={product}
      offer={offer}
      target={target}
      heading={
        <ListHeading
          title={
            <span className="inline-flex items-center gap-1.5">
              {TITLE}
              <InfoTip label="About this card">Any one of these changes is enough on its own.</InfoTip>
            </span>
          }
          count={
            <>
              <bdi>{offer.name}</bdi> · {METRICS[target.metric].short} {now} now
            </>
          }
        >
          {targets.length > 1 && (
            <Select value={target.id} onValueChange={setTargetId}>
              <SelectTrigger size="sm" className="h-8 w-fit text-xs" aria-label="Target">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targets.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {METRICS[t.metric].label}
                    {!t.enabled && " (off)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </ListHeading>
      }
    />
  );
}

const TITLE = "What would it take";
export const WHAT_IT_TAKES_ID = "what-it-takes";

/** From the open offer to this card, at the foot of the page. */
export function showWhatItTakes() {
  const el = document.getElementById(WHAT_IT_TAKES_ID);
  if (!el) return;
  el.focus({ preventScroll: true });
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 96, behavior: "smooth" });
}

interface LeverRow {
  key: LeverKey;
  meta: LeverMeta;
  now: number;
  a: GoalSeekResult;
  b: GoalSeekResult;
}

function LeverTable({ data, product, offer, target, heading }: { data: VersionData; product: Product; offer: Offer; target: Target; heading: ReactNode }) {
  const items = useMemo<LeverRow[]>(() => {
    const r = evaluateOffer(product, offer, data.settings);
    return LEVERS.map((l) => ({
      key: l.key,
      meta: l,
      now: leverNow(l.key, product, r),
      a: goalSeek(product, offer, data.settings, l.key, target.metric, target.a),
      b: goalSeek(product, offer, data.settings, l.key, target.metric, target.b),
    }));
  }, [product, offer, data.settings, target]);
  const columns: DataColumn<LeverRow>[] = [
    { key: "lever", label: "Change only", pinned: true, render: (r) => r.meta.label },
    { key: "now", label: "Now", align: "right", render: (r) => <span className="tabular-nums">{leverValue(r.meta, r.now)}</span> },
    { key: "a", label: `For A (${formatMetric(target.metric, target.a)})`, align: "right", render: (r) => <GoalCell result={r.a} meta={r.meta} /> },
    { key: "b", label: `For B (${formatMetric(target.metric, target.b)})`, align: "right", render: (r) => <GoalCell result={r.b} meta={r.meta} /> },
  ];
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_WHAT_IT_TAKES, hideable, defaults: hideable });
  return <DataTable<LeverRow> heading={heading} columns={columns} rows={items} rowKey={(r) => r.key} minWidthClass="min-w-[520px]" {...cols.tableProps} />;
}
