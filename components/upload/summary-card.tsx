"use client";

import type { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { panelClass } from "@/components/ui/panel";
import { int, plural, usd } from "@/lib/format";
import type { UploadTotals } from "@/csv/upload-totals";
import { MetricCard } from "@/components/overview/metric-card";
import type { ValidationError } from "@/csv/errors";
import { Chip } from "@/components/ui/chip";

interface Summary {
  rows: number;
  creatives: number;
  /** Rows per ` @code` landing page; absent/empty when every row is main-page. */
  landingPages?: { code: string; rows: number }[];
  dateRange: { from: string; to: string } | null;
  /** Absent on a summary from before R-082 (an open tab). */
  totals?: UploadTotals;
  /** The budgets this file changes (2026-12); absent on an older summary. */
  budgetChanges?: BudgetChangeRow[];
  upsert?: true;
  newRows?: number;
  updatedRows?: number;
}

/** One budget the file changes — `BudgetChangePreview` as the route sends it. */
interface BudgetChangeRow {
  campaign: string;
  /** null = the campaign's own budget. */
  adsetName: string | null;
  date: string;
  amount: number;
  /** null = its first recording. */
  previous: number | null;
}

export function SummaryCard({
  summary,
  warnings,
}: {
  summary: Summary;
  warnings: ValidationError[];
}) {
  const isUpsert = summary.upsert === true;
  const landing = summary.landingPages ?? [];
  const budgetChanges = summary.budgetChanges ?? [];
  return (
    <section aria-label="File check" className={`${panelClass()} space-y-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <CheckCircle2 aria-hidden className="w-5 h-5 text-pos" />
        <h2 className="text-base font-bold tracking-tight text-ink">The file is clean</h2>
        {isUpsert && (
          <>
            <Chip tone="pos">{int(summary.newRows ?? 0)} new</Chip>
            <Chip tone="brand">{int(summary.updatedRows ?? 0)} updated</Chip>
          </>
        )}
        {warnings.length > 0 && <Chip tone="warn">{plural(warnings.length, "warning")}</Chip>}
      </div>

      {/* The figures a buyer checks against Ads Manager before importing
          (R-082) sit with the shape of the file. */}
      <div className="grid grid-cols-2 gap-3 @2xl/main:grid-cols-3 @4xl/main:grid-cols-6">
        <Stat label="Rows" value={int(summary.rows)} />
        <Stat label="Creatives" value={int(summary.creatives)} />
        {summary.totals && (
          <>
            <Stat label="Ad sets" value={int(summary.totals.campaigns)} />
            <Stat label="Spend" value={usd(summary.totals.spend)} />
            <Stat label="Conversions" value={int(summary.totals.conversions)} />
            <Stat label="Revenue" value={usd(summary.totals.revenue)} />
          </>
        )}
      </div>

      <div className="grid grid-cols-1 gap-x-6 gap-y-5 @3xl/main:grid-flow-col @3xl/main:auto-cols-fr">
        {/* The ` @code` split, made visible: which landing pages this file's
            rows go to, and how many rows each. Main-page rows aren't listed. */}
        <Group title={landing.length > 0 ? "Dates and landing pages" : "Dates"}>
          <ul className="space-y-1.5">
            <li className="flex items-center justify-between gap-3">
              <span className="text-ink-2">In the file</span>
              <span className="font-semibold tabular-nums text-ink">
                {summary.dateRange
                  ? `${summary.dateRange.from} → ${summary.dateRange.to}`
                  : "—"}
              </span>
            </li>
            {landing.map((l) => (
              <li key={l.code} className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-ink-2">@{l.code}</span>
                <span className="shrink-0 font-semibold tabular-nums text-ink">
                  {plural(l.rows, "row")}
                </span>
              </li>
            ))}
          </ul>
        </Group>

        {/* The budgets this file changes (2026-12) — one date, the file's last:
            an export states the budget as of when it was exported. */}
        {budgetChanges.length > 0 && (
          <Group title={`Budgets · ${budgetChanges[0]!.date}`}>
            <ul className="max-h-48 space-y-1.5 overflow-y-auto">
              {budgetChanges.map((b) => {
                const delta =
                  b.previous !== null && b.previous > 0
                    ? (b.amount - b.previous) / b.previous
                    : null;
                return (
                  <li
                    key={`${b.campaign}\u0001${b.adsetName ?? ""}`}
                    className="flex items-center justify-between gap-3"
                  >
                    <span
                      className="min-w-0 truncate text-ink-2"
                      dir="auto"
                      title={b.adsetName !== null ? `${b.campaign} › ${b.adsetName}` : b.campaign}
                    >
                      {b.campaign}
                      {b.adsetName !== null && <> › {b.adsetName}</>}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-ink">
                      {b.previous === null ? (
                        <>
                          <span className="sr-only">first recorded budget </span>
                          {usd(b.amount)}
                        </>
                      ) : (
                        <>
                          {usd(b.previous)} → {usd(b.amount)}
                          {delta !== null && (
                            <span className="ml-1.5 font-normal text-ink-2">
                              {delta > 0 ? "+" : "−"}
                              {Math.abs(Math.round(delta * 100))}%
                            </span>
                          )}
                        </>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Group>
        )}

        {warnings.length > 0 && (
          <Group title="Warnings">
            <ul className="max-h-48 space-y-2 overflow-y-auto">
              {warnings.map((w, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Chip tone="warn">{w.code}</Chip>
                  <span className="min-w-0 pt-0.5 text-ink-2">{w.message}</span>
                </li>
              ))}
            </ul>
          </Group>
        )}
      </div>
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 text-xs">
      <h3 className="mb-2 text-xs font-semibold text-ink">{title}</h3>
      {children}
    </div>
  );
}

/** The house tile (R-010), inline size, quiet inside this card. */
function Stat({ label, value }: { label: string; value: string }) {
  return <MetricCard size="sm" variant="quiet" label={label} value={value} hideBreakdown />;
}
