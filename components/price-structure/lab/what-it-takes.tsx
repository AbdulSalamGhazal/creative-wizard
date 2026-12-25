"use client";

import { useMemo, useState } from "react";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import { evaluateOffer } from "@/price-structure/engine/evaluate";
import { goalSeek, LEVERS, leverNow, type GoalSeekResult, type LeverKey, type LeverMeta } from "@/price-structure/engine/goal-seek";
import { METRICS, metricValue } from "@/price-structure/engine/metrics";
import type { Offer, Product, Target, VersionData } from "@/price-structure/engine/types";
import { formatMetric, money2, pct1, pp1, roas2, signedPct1, usd2 } from "@/price-structure/format";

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
  if (result.kind === "always") return <span className="text-ink-3">Met at any value</span>;
  if (result.kind === "unreachable") return <span className="text-ink-3">Not reachable</span>;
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
 * "What it takes" for ONE offer (2026-12-25; it was a card of the Targets
 * page): how far each thing must move, alone, for the offer to reach a target.
 */
export function WhatItTakesDialog({
  open,
  onOpenChange,
  product,
  offer,
  data,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: Product;
  offer: Offer;
  data: VersionData;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">{open && <Body product={product} offer={offer} data={data} />}</DialogContent>
    </Dialog>
  );
}

function Body({ product, offer, data }: { product: Product; offer: Offer; data: VersionData }) {
  const [targetId, setTargetId] = useState("");
  const targets = data.targets.filter((t) => !METRICS[t.metric].monthly);
  const target = targets.find((t) => t.id === targetId) ?? targets.find((t) => t.enabled) ?? targets[0] ?? null;
  const now = target ? formatMetric(target.metric, metricValue(evaluateOffer(product, offer, data.settings), target.metric)) : "";
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          What it takes: <span dir="auto">{product.name} · {offer.name}</span>
        </DialogTitle>
        <DialogDescription>
          {target ? `${METRICS[target.metric].label} is ${now} now. Any one of these changes is enough on its own.` : "Add a target at the top of the page first."}
        </DialogDescription>
      </DialogHeader>
      {target && (
        <>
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
          <LeverTable data={data} product={product} offer={offer} target={target} />
        </>
      )}
    </>
  );
}

interface LeverRow {
  key: LeverKey;
  meta: LeverMeta;
  now: number;
  a: GoalSeekResult;
  b: GoalSeekResult;
}

function LeverTable({ data, product, offer, target }: { data: VersionData; product: Product; offer: Offer; target: Target }) {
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
  return <DataTable<LeverRow> columns={columns} rows={items} rowKey={(r) => r.key} minWidthClass="min-w-[600px]" {...cols.tableProps} />;
}
