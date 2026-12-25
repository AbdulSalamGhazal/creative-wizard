"use client";

import { useState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/info-tip";
import { panelClass } from "@/components/ui/panel";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { UnitInput } from "@/components/ui/unit-input";
import { saveAdSharing } from "@/app/actions/store-costs";
import type { AdCostRow, AdCosts } from "@/db/queries/price-structure-actual";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { pct1, usd0 } from "@/lib/format";
import { cn } from "@/lib/utils";
import { shareFractions, totalsTo100, wholePercents } from "@/price-structure/actual/ad-shares";
import { StoreHeading } from "./store-card";
import { StoreProductPicker } from "./store-product-picker";

/**
 * Store → Products → Ad costs (2026-12-24): the sharing of ad spend read from
 * the ADS side — one row per advertised (Library) product, its last 30 days of
 * spend, and the store products that carry it. Editing happens in the row:
 * who shares it, and by revenue or by typed percentages, the money following
 * every keystroke before anything is saved (`ad-shares.ts`). Pricing's Results
 * uses this split only when the brand takes ad spend from Advertising; by
 * default it shares ads by revenue. Editing needs `config.store`; everyone else reads.
 */
export function AdCostsView({ costs, canEdit }: { costs: AdCosts; canEdit: boolean }) {
  const [editing, setEditing] = useState<string | null>(null);
  if (costs.rows.length === 0) {
    return <EmptyState size="lg" title="No ad spend in the last 30 days" hint="Advertised products appear here once their ads are uploaded." />;
  }
  const total = costs.rows.reduce((s, r) => s + r.spendUsd, 0);
  return (
    <section aria-label="Ad costs by advertised product" className={panelClass({ padding: "none" })}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pb-1 pt-4">
        <StoreHeading
          title="Ad costs"
          info={"Pricing’s Results uses this split when a product’s ad spend is taken from Advertising. By default Results shares ads by revenue."}
          note={`${usd0(total)} ad spend, last 30 days`}
        />
      </div>
      <ul className="divide-y divide-line">
        {costs.rows.map((r) => (
          <li key={r.id} className="px-5 py-3">
            {editing === r.id ? (
              <Editor row={r} products={costs.products} onClose={() => setEditing(null)} />
            ) : (
              <Reading row={r} onEdit={canEdit ? () => setEditing(r.id) : null} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The advertised product's name and spend, the same in both states. */
function Head({ row }: { row: AdCostRow }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 @2xl/main:block">
      <span className="block min-w-0 truncate text-left font-medium" dir="auto" title={row.name}>
        {row.name}
        {row.archived && <span className="font-normal text-ink-2"> · archived</span>}
      </span>
      <span className="shrink-0 text-sm text-ink-2 tabular-nums">{usd0(row.spendUsd)}</span>
    </div>
  );
}

const GRID = "grid gap-x-6 gap-y-2 @2xl/main:grid-cols-[9rem_minmax(0,1fr)_auto] @5xl/main:grid-cols-[16rem_minmax(0,1fr)_auto]";
/** One product's share: its name, a bar, the share, the money. */
const LINE = "grid grid-cols-[minmax(0,1fr)_3.5rem_4.5rem] items-center gap-3 text-sm @xl/main:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_3.5rem_4.5rem]";

function ShareBar({ share }: { share: number }) {
  return (
    <span className="hidden h-1.5 overflow-hidden rounded-full bg-surface-2 @xl/main:block" aria-hidden>
      <span className="block h-full rounded-full bg-brand/60" style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} />
    </span>
  );
}

const MODE: Record<AdCostRow["by"], string | null> = {
  typed: "By percentage",
  revenue: "By revenue",
  name: "Same name",
  none: null,
};

function Reading({ row, onEdit }: { row: AdCostRow; onEdit: (() => void) | null }) {
  const id = (p: AdCostRow["parts"][number], i: number) => p.storeProductId ?? `sku-${i}`;
  const keyed = row.parts.map((p, i) => ({ ...p, id: id(p, i) }));
  const revenue = new Map(keyed.map((p) => [p.id, p.netRevenue]));
  const shares = shareFractions(keyed, (k) => revenue.get(k) ?? 0);
  // One product takes it all: how it is shared is no question.
  const mode = row.by === "name" || row.parts.length > 1 ? MODE[row.by] : null;
  return (
    <div className={GRID}>
      <Head row={row} />
      <div className="min-w-0 space-y-1.5">
        {keyed.length === 0 ? (
          <Chip tone="warn">No product carries it</Chip>
        ) : (
          <ul className="space-y-1.5">
            {keyed.map((p, i) => (
              <li key={p.id} className={LINE}>
                <span className="truncate text-left" dir="auto" title={p.name}>
                  {p.name}
                </span>
                <ShareBar share={shares[i]!} />
                <span className="text-right text-ink-2 tabular-nums">{pct1(shares[i]!, 0)}</span>
                <span className="text-right tabular-nums">{usd0(row.spendUsd * shares[i]!)}</span>
              </li>
            ))}
          </ul>
        )}
        {mode && <p className="text-xs text-ink-2">{mode}</p>}
      </div>
      {onEdit && (
        <div className="@2xl/main:text-right">
          <Button type="button" variant="outline" size="sm" onClick={onEdit} aria-label={`Edit who carries the ad costs of ${row.name}`}>
            {row.parts.length === 0 ? "Choose products" : "Edit"}
          </Button>
        </div>
      )}
    </div>
  );
}

interface Draft {
  id: string;
  name: string;
  /** The percentage as typed; kept while sharing by revenue, so switching back loses nothing. */
  text: string;
}

const parse = (text: string): number | null => (/^\d{1,3}(\.\d{1,2})?$/.test(text.trim()) ? Number(text) : null);

function Editor({ row, products, onClose }: { row: AdCostRow; products: AdCosts["products"]; onClose: () => void }) {
  const revenue = new Map(products.map((p) => [p.id, p.netRevenue]));
  const revenueOf = (id: string) => revenue.get(id) ?? 0;
  const [by, setBy] = useState<"revenue" | "percent">(row.by === "typed" ? "percent" : "revenue");
  const [parts, setParts] = useState<Draft[]>(() =>
    row.parts.flatMap((p) => (p.storeProductId ? [{ id: p.storeProductId, name: p.name, text: p.pct === null ? "" : String(p.pct) }] : [])),
  );
  const [pending, start] = useTransition();

  const typing = by === "percent" && parts.length > 1;
  const pcts = parts.map((p) => parse(p.text));
  const sum = pcts.reduce<number>((s, p) => s + (p ?? 0), 0);
  const byRevenue = shareFractions(parts.map((p) => ({ id: p.id, pct: null })), revenueOf);
  const shares = typing ? pcts.map((p) => (p ?? 0) / 100) : byRevenue;
  const left = Math.round((100 - sum) * 100) / 100;
  const blocked = typing && (pcts.some((p) => p === null) || !totalsTo100(pcts.map((p) => p ?? 0)));

  const switchTo = (next: "revenue" | "percent") => {
    // Start from today's split, so switching alone moves (almost) no money.
    if (next === "percent" && parts.every((p) => p.text === "")) {
      const whole = wholePercents(byRevenue);
      setParts((ps) => ps.map((p, i) => ({ ...p, text: String(whole[i]!) })));
    }
    setBy(next);
  };
  const add = (o: { id: string; name: string }) => setParts((ps) => [...ps, { ...o, text: typing && left > 0 ? String(left) : by === "percent" ? "0" : "" }]);
  const save = () =>
    start(async () => {
      const res = await safeAction(() =>
        saveAdSharing({
          libraryProductId: row.id,
          by: typing ? "percent" : "revenue",
          parts: parts.map((p) => ({ storeProductId: p.id, pct: typing ? parse(p.text) : null })),
        }),
      );
      if (!res.ok) return toastActionFailure(res, "Couldn't save");
      toast.success("Saved");
      onClose();
    });

  return (
    <form
      className={GRID}
      aria-label={`Who carries the ad costs of ${row.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!blocked && !pending) save();
      }}
    >
      <Head row={row} />
      <div className="min-w-0 space-y-3">
        {parts.length > 1 && (
          <div className="flex items-center gap-2">
            <SegmentedControl
              ariaLabel="Share the spend"
              value={by}
              onChange={switchTo}
              options={[
                { value: "revenue", label: "By revenue" },
                { value: "percent", label: "By percentage" },
              ]}
            />
            <InfoTip label="How sharing works">
              By revenue follows each product&apos;s net sales in the dates you are looking at, here the last 30 days. A percentage stays the same for every date.
            </InfoTip>
          </div>
        )}
        {parts.length > 0 && (
          <ul className="space-y-1.5">
            {parts.map((p, i) => (
              <li key={p.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-left text-sm" dir="auto" title={p.name}>
                  {p.name}
                </span>
                {typing ? (
                  <UnitInput
                    unit="%"
                    value={p.text}
                    inputMode="decimal"
                    disabled={pending}
                    aria-label={`Share of ${p.name}`}
                    aria-invalid={pcts[i] === null ? true : undefined}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                      const text = e.target.value.replace(/[^0-9.]/g, "");
                      setParts((ps) => ps.map((x) => (x.id === p.id ? { ...x, text } : x)));
                    }}
                    wrapperClassName="w-20 shrink-0"
                    className="h-8 text-sm"
                  />
                ) : (
                  <span className="w-20 shrink-0 text-right text-sm text-ink-2 tabular-nums">{pct1(shares[i]!, 0)}</span>
                )}
                <span className="w-18 shrink-0 text-right text-sm tabular-nums">{usd0(row.spendUsd * shares[i]!)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={pending}
                  aria-label={`Remove ${p.name}`}
                  onClick={() => setParts((ps) => ps.filter((x) => x.id !== p.id))}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {typing && (
          <p className={cn("text-xs tabular-nums", blocked ? "text-warn" : "text-ink-2")} role="status">
            {left === 0 ? "100% shared" : left > 0 ? `${left}% left to share` : `${-left}% too much`}
          </p>
        )}
        <StoreProductPicker
          options={products.filter((p) => !parts.some((x) => x.id === p.id))}
          onPick={add}
          emptyText={products.length === 0 ? "No Store products yet." : "Every product is in the list."}
        >
          <Button type="button" variant="outline" size="sm" disabled={pending}>
            <Plus className="size-3.5" />
            Add product
          </Button>
        </StoreProductPicker>
      </div>
      <div className="flex items-start gap-2 @2xl/main:flex-row-reverse">
        <DisabledReason disabled={blocked} reason="The percentages must add up to 100%.">
          <Button type="submit" size="sm" disabled={pending || blocked}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </DisabledReason>
        <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
