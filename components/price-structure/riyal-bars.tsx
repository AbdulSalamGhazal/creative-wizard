"use client";

import { cn } from "@/lib/utils";
import { money0, money2, pct1 } from "@/price-structure/format";
import { EXTRA_COLOR, PART_COLOR, PART_LABEL, PARTS, type Part } from "./palette";

export interface RiyalRow {
  key: string;
  label: string;
  sublabel?: string;
  /** A product colour dot before the label. */
  color?: string;
  /** SAR per delivered order (or per period): the four parts of net revenue. */
  parts: Record<Part, number>;
  /** Budget's extra costs, on the row of a whole plan. */
  extra?: number;
  /** Net revenue the parts add up to (CML may be negative). */
  netRevenue: number;
  emphasis?: boolean;
}

/**
 * "Where each riyal goes" (brief §6.1, §6.4): one horizontal 100%-stacked bar
 * per row made of CML, COGS and Marketing — or, in SAR mode,
 * absolute stacked bars on one scale. CSS, like the house rating-mix bars;
 * each segment carries its "% · SAR" as its title.
 */
export function RiyalBars({ rows, mode, className }: { rows: readonly RiyalRow[]; mode: "pct" | "sar"; className?: string }) {
  const maxSar = Math.max(1, ...rows.map((r) => Math.max(r.netRevenue, sumPositive(r))));
  return (
    <div className={cn("@container/riyal space-y-2.5 @md/riyal:space-y-1.5", className)}>
      {rows.map((row) => {
        const denom = mode === "pct" ? Math.max(sumPositive(row), 1e-9) : maxSar;
        return (
          <div key={row.key} className="flex flex-col gap-1 @md/riyal:flex-row @md/riyal:items-center @md/riyal:gap-2.5">
            <div className="flex min-w-0 items-baseline gap-2 text-xs leading-tight @md/riyal:block @md/riyal:w-44 @md/riyal:shrink-0 @md/riyal:text-right">
              <span className={cn("inline-flex max-w-full items-center justify-end gap-1.5", row.emphasis ? "font-medium text-ink" : "text-ink-2")}>
                {row.color && <span className="size-2 shrink-0 rounded-full" style={{ background: row.color }} aria-hidden />}
                <span className="truncate" dir="auto" title={row.label}>
                  {row.label}
                </span>
              </span>
              {row.sublabel && <span className="block min-w-0 truncate text-[11px] text-ink-2">{row.sublabel}</span>}
            </div>
            <div className={cn("flex h-6 w-full overflow-hidden rounded-md bg-surface-2", row.emphasis && "h-7", "@md/riyal:w-auto @md/riyal:flex-1")} role="img" aria-label={ariaOf(row)}>
              {segments(row).map(({ part, sar, label, color }) => {
                if (!(sar > 0)) return null;
                const frac = sar / denom;
                const share = row.netRevenue > 0 ? sar / row.netRevenue : 0;
                return (
                  <span
                    key={part}
                    title={`${label}: ${pct1(share)} · ${money2(sar)} SAR`}
                    className="flex items-center justify-center overflow-hidden text-[10px] font-semibold leading-none text-on-fill [text-shadow:0_1px_1.5px_rgb(0_0_0/0.4)] dark:[text-shadow:none]"
                    style={{ width: `${frac * 100}%`, background: color }}
                  >
                    {frac >= 0.12 ? (mode === "pct" ? pct1(share) : money0(sar)) : ""}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs text-ink-2">
        {PARTS.map((part) => (
          <span key={part} className="inline-flex items-center gap-1">
            <span className="size-2 rounded-sm" style={{ background: PART_COLOR[part] }} aria-hidden />
            {PART_LABEL[part]}
          </span>
        ))}
        {rows.some((r) => (r.extra ?? 0) > 0) && (
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-sm" style={{ background: EXTRA_COLOR }} aria-hidden />
            {EXTRA_LABEL}
          </span>
        )}
      </div>
    </div>
  );
}

const EXTRA_LABEL = "Extra costs";

function segments(row: RiyalRow): Array<{ part: Part | "extra"; sar: number; label: string; color: string }> {
  const parts = PARTS.map((part) => ({ part, sar: row.parts[part], label: PART_LABEL[part], color: PART_COLOR[part] }));
  return row.extra ? [...parts, { part: "extra", sar: row.extra, label: EXTRA_LABEL, color: EXTRA_COLOR }] : parts;
}

function sumPositive(row: RiyalRow): number {
  return segments(row).reduce((s, x) => s + Math.max(0, x.sar), 0);
}

function ariaOf(row: RiyalRow): string {
  return `${row.label}: ${segments(row).map((x) => `${x.label} ${pct1(row.netRevenue > 0 ? x.sar / row.netRevenue : 0)}`).join(", ")}`;
}
