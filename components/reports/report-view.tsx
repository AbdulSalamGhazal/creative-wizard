"use client";

import type { CSSProperties, ReactNode } from "react";
import { EyeOff, Lock, RefreshCw } from "lucide-react";
import { PaceBar, Verdict } from "@/components/budget/budget-shared";
import { CommentBody } from "@/components/comments/comment-body";
import { MetricCard } from "@/components/overview/metric-card";
import { DeltaBadge } from "@/components/kpi/delta-badge";
import { TrendLines } from "@/components/store/attribution/trend-lines";
import { monthLabel, type TrackerBar } from "@/lib/budget";
import { int, intCompact, longDate, monthDay, pct1, roas, sar, sar0, usd, usd0, usdCompact } from "@/lib/format";
import { computeDelta, deltaVsLabel } from "@/lib/period";
import { cn } from "@/lib/utils";
import {
  REPORT_FIGURE_META,
  REPORT_HIGHLIGHT_META,
  REPORT_RANK_META,
  REPORT_RANK_ROW_LABEL,
  REPORT_STATEMENT_COLUMN_LABEL,
  figureSource,
  inReportCurrency,
  rankMetricsFor,
  type BlockResult,
  type FigureFormat,
  type FigureValue,
  type PaceSide,
  type RankedBlock,
  type ReportBlock,
  type ReportCurrency,
  type ReportDoc,
  type ReportFigure,
  type ReportRankMetric,
  type StatementBlock,
  type ReportResults,
  type ReportUnit,
} from "@/lib/reports";

/**
 * A report as it READS — the one drawing of it, shared by the editor, a saved
 * version, the public page and the printed page. It is given numbers and
 * prints them: every formula stays with the page a block came from.
 */

interface Money {
  currency: ReportCurrency;
  rate: number;
}

const moneyFmt = (unit: "USD" | "SAR", precise: boolean) =>
  unit === "USD" ? (precise ? usd : usd0) : precise ? sar : sar0;

function formatFigure(
  value: number | null,
  format: FigureFormat,
  unit: ReportUnit,
  money: Money,
): string {
  if (format === "roas") return roas(value);
  if (format === "int") return int(value);
  if (format === "pct") return pct1(value, 2);
  if (format === "share") return pct1(value);
  if (format === "signed") return value == null ? "—" : `${value > 0 ? "+" : value < 0 ? "−" : ""}${pct1(Math.abs(value))}`;
  const m = inReportCurrency(value, unit ?? "USD", money.currency, money.rate);
  return moneyFmt(m.unit, format === "money")(m.value);
}

function axisFigure(format: FigureFormat, unit: ReportUnit, money: Money): (v: number) => string {
  if (format === "roas") return (v) => roas(v);
  if (format === "int") return (v) => intCompact(v);
  if (format === "pct" || format === "share" || format === "signed") return (v) => pct1(v, 1);
  // The points are converted before they are drawn; the axis only words them.
  const target = money.currency === "page" ? (unit ?? "USD") : money.currency;
  // A SAR tick carries no suffix: the axis is 44px wide and "3.2K SAR" was cut to "2K SAR". The
  // tooltip and the report's head both name the currency.
  return (v) => (target === "USD" ? usdCompact(v) : intCompact(v));
}

const convert = (value: number | null, meta: { unit: ReportUnit }, money: Money): number | null =>
  meta.unit ? inReportCurrency(value, meta.unit, money.currency, money.rate).value : value;

function rangeWords(from: string, to: string): string {
  return from === to ? longDate(from) : `${monthDay(from)} – ${longDate(to)}`;
}

function BlockHeading({ children }: { children: ReactNode }) {
  return <h2 className="text-base font-bold tracking-tight text-ink">{children}</h2>;
}

/** A block that has nothing to print, and why — never a blank. */
function BlockNote({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2.5 text-sm text-ink-2">
      {icon}
      {children}
    </p>
  );
}

/** The dot that says which page a number comes from; its name is read out, not printed. */
function SourceDot({ figure }: { figure: ReportFigure }) {
  const source = figureSource(figure);
  return (
    <span
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ background: source.token }}
      title={`From ${source.page}`}
      role="img"
      aria-label={`From ${source.page}`}
    />
  );
}

const FIGURE_NOTE = {
  setup: "No live pricing setup",
  cost: "Something sold has no cost",
  products: "An order lists no products",
  ads: "Ads not uploaded yet",
  filter: "Can't be cut by platform or product",
  plan: "No plan in Budget for these dates",
} as const;

/** How far a number is from another: points for a share, a relative change for everything else. */
function gapOf(value: number | null, base: number | null, format: FigureFormat): { text: string; up: boolean } | null {
  if (value == null || base == null) return null;
  if (format === "share" || format === "pct" || format === "signed") {
    const pts = (value - base) * 100;
    if (Math.abs(pts) < 0.05) return { text: "0.0 pts", up: true };
    return { text: `${pts > 0 ? "+" : "−"}${Math.abs(pts).toFixed(1)} pts`, up: pts > 0 };
  }
  if (base === 0) return null;
  const rel = value / base - 1;
  return { text: `${rel > 0 ? "+" : rel < 0 ? "−" : ""}${pct1(Math.abs(rel))}`, up: rel >= 0 };
}

function Gap({ gap, inverted, against }: { gap: { text: string; up: boolean }; inverted?: boolean; against: string }) {
  return (
    <span className={cn("tabular-nums", gap.up !== Boolean(inverted) ? "text-pos" : "text-neg")}>
      {gap.text}
      <span className="sr-only"> against {against}</span>
    </span>
  );
}

function Figures({
  figures,
  results,
  money,
}: {
  figures: FigureValue[];
  results: ReportResults;
  money: Money;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 @2xl/report:grid-cols-3">
      {figures.map((f) => {
        const meta = REPORT_FIGURE_META[f.key];
        const fmt = (v: number | null) => formatFigure(v, meta.format, meta.unit, money);
        const dot = figureSource(f.key).token;
        if (f.closed || f.note) {
          return (
            <div key={f.key} className="@container">
              <MetricCard
                variant="quiet"
                size="sm"
                hideBreakdown
                label={meta.label}
                dot={dot}
                value="—"
                empty
                caption={
                  <span className="inline-flex items-center gap-1">
                    {f.closed && <Lock className="h-3 w-3 shrink-0" aria-hidden />}
                    {f.closed ? `${f.closed} is closed to you` : FIGURE_NOTE[f.note!]}
                  </span>
                }
              />
            </div>
          );
        }
        // A number its page plans is read against that plan; any other against the period before.
        const planGap = f.plan != null ? gapOf(f.value, f.plan, meta.format) : null;
        return (
          <div key={f.key} className="@container">
            <MetricCard
              variant="quiet"
              size="sm"
              hideBreakdown
              label={meta.label}
                dot={dot}
              value={fmt(f.value)}
              empty={f.value == null}
              delta={f.plan == null && results.prev ? computeDelta(f.value, f.previous) : undefined}
              deltaInverted={meta.inverted}
              deltaVs={
                f.plan == null && results.prev
                  ? deltaVsLabel(results.range.from, results.range.to, fmt(f.previous))
                  : undefined
              }
              caption={
                f.plan != null ? (
                  <span className="tabular-nums">
                    plan {fmt(f.plan)}
                    {planGap && (
                      <>
                        {" · "}
                        <Gap gap={planGap} inverted={meta.inverted} against="plan" />
                      </>
                    )}
                  </span>
                ) : results.prev && f.previous != null ? (
                  <span className="tabular-nums">{fmt(f.previous)}</span>
                ) : undefined
              }
            />
          </div>
        );
      })}
    </div>
  );
}

function Statement({
  block,
  rows,
  results,
  money,
}: {
  block: StatementBlock;
  rows: FigureValue[];
  results: ReportResults;
  money: Money;
}) {
  // The period before has no column when the report compares with nothing.
  const columns = block.columns.filter((c) => results.prev || (c !== "previous" && c !== "change"));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[26rem] text-sm">
        <thead>
          <tr className="text-xs text-ink-2">
            <th scope="col" className="pb-2 text-left font-medium">
              <span className="sr-only">Number</span>
            </th>
            <th scope="col" className="whitespace-nowrap pb-2 pl-3 text-right font-medium tabular-nums">
              {monthDay(results.range.from)} – {monthDay(results.range.to)}
            </th>
            {columns.map((c) => (
              <th key={c} scope="col" className="whitespace-nowrap pb-2 pl-3 text-right font-medium tabular-nums">
                {c === "previous" && results.prev
                  ? `${monthDay(results.prev.from)} – ${monthDay(results.prev.to)}`
                  : REPORT_STATEMENT_COLUMN_LABEL[c]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => {
            const meta = REPORT_FIGURE_META[f.key];
            const fmt = (v: number | null | undefined) => formatFigure(v ?? null, meta.format, meta.unit, money);
            const why = f.closed ? `${f.closed} is closed to you` : f.note ? FIGURE_NOTE[f.note] : null;
            return (
              <tr key={f.key} className="border-t border-line">
                <th scope="row" className="py-2 text-left font-medium text-ink">
                  <span className="inline-flex items-center gap-2">
                    <SourceDot figure={f.key} />
                    {meta.label}
                  </span>
                </th>
                {why ? (
                  <td colSpan={columns.length + 1} className="py-2 pl-3 text-right text-xs text-ink-2">
                    <span className="inline-flex items-center gap-1">
                      {f.closed && <Lock className="h-3 w-3 shrink-0" aria-hidden />}
                      {why}
                    </span>
                  </td>
                ) : (
                  <>
                    <td className="whitespace-nowrap py-2 pl-3 text-right font-semibold tabular-nums text-ink">{fmt(f.value)}</td>
                    {columns.map((c) => {
                      const gap =
                        c === "vs_plan"
                          ? gapOf(f.value, f.plan ?? null, meta.format)
                          : c === "change"
                            ? gapOf(f.value, f.previous, meta.format)
                            : null;
                      return (
                        <td key={c} className="whitespace-nowrap py-2 pl-3 text-right tabular-nums text-ink-2">
                          {c === "plan" ? (
                            fmt(f.plan)
                          ) : c === "previous" ? (
                            fmt(f.previous)
                          ) : gap ? (
                            <Gap gap={gap} inverted={meta.inverted} against={c === "vs_plan" ? "plan" : "the period before"} />
                          ) : (
                            "—"
                          )}
                        </td>
                      );
                    })}
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Trend({
  title,
  result,
  results,
  money,
  highlight,
}: {
  title: string;
  result: Extract<BlockResult, { kind: "trend" }>;
  results: ReportResults;
  money: Money;
  highlight: string;
}) {
  const meta = REPORT_FIGURE_META[result.metric];
  const other = result.metric2 ? REPORT_FIGURE_META[result.metric2] : null;
  // The points are already in the report's currency: format them as that unit.
  const shown: Money = { currency: "page", rate: money.rate };
  const unitOf = (m: { unit: ReportUnit }) => (m.unit ? inReportCurrency(0, m.unit, money.currency, money.rate).unit : null);
  const unit = unitOf(meta);
  // Two numbers in one unit share the axis; two units get one each.
  const twoAxes = other !== null && (other.format !== meta.format || unitOf(other) !== unit);
  const series = other
    ? [
        { key: "now", label: twoAxes && unit ? `${meta.label} · ${unit}` : meta.label, color: highlight },
        {
          key: "second",
          label: twoAxes && unitOf(other) ? `${other.label} · ${unitOf(other)}` : other.label,
          // Ink, never a module colour: it must part from whichever highlight the report picked.
          color: "var(--ink-2)",
          right: twoAxes,
        },
      ]
    : [
        { key: "now", label: `${monthDay(results.range.from)} – ${monthDay(results.range.to)}`, color: highlight },
        ...(results.prev && result.points.some((p) => p.previous !== null)
          ? [
              {
                key: "before",
                label: `${monthDay(results.prev.from)} – ${monthDay(results.prev.to)}`,
                color: "var(--ink-3)",
              },
            ]
          : []),
      ];
  const points = result.points.map((p) => ({
    key: p.date,
    label: monthDay(p.date),
    values: {
      now: convert(p.value, meta, money),
      before: convert(p.previous, meta, money),
      second: other ? convert(p.second ?? null, other, money) : null,
    },
  }));
  const named = other ? `${meta.label} and ${other.label}` : meta.label;
  return (
    <TrendLines
      title={title || `${named} by day`}
      summary={`${named} by day, ${rangeWords(results.range.from, results.range.to)}`}
      series={series}
      points={points}
      format={(v) => formatFigure(v, meta.format, unit, shown)}
      axisFormat={axisFigure(meta.format, unit, shown)}
      rightAxis={
        other && twoAxes
          ? {
              format: (v) => formatFigure(v, other.format, unitOf(other), shown),
              axisFormat: axisFigure(other.format, unitOf(other), shown),
            }
          : undefined
      }
      emptyText="Nothing to draw in these dates."
    />
  );
}

function rankCell(row: Extract<BlockResult, { kind: "ranked" }>["rows"][number], m: ReportRankMetric, money: Money) {
  const meta = REPORT_RANK_META[m];
  return formatFigure(row[meta.field] ?? null, meta.format, meta.unit, money);
}

function Ranked({
  block,
  rows,
  money,
}: {
  block: RankedBlock;
  rows: Extract<BlockResult, { kind: "ranked" }>["rows"];
  money: Money;
}) {
  if (rows.length === 0) {
    return <BlockNote>{block.dimension === "sold" ? "Nothing sold in these dates." : "No ad data in these dates."}</BlockNote>;
  }
  // The ranking metric first, then the rest of what the rows carry (a link that hides CML took its columns out).
  const metrics = [block.metric, ...rankMetricsFor(block.dimension).filter((m) => m !== block.metric)].filter((m) =>
    rows.some((r) => r[REPORT_RANK_META[m].field] !== undefined),
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-sm">
        <thead>
          <tr className="text-left text-xs text-ink-2">
            <th scope="col" className="w-8 pb-2 font-medium">
              <span className="sr-only">Rank</span>
            </th>
            <th scope="col" className="pb-2 font-medium">
              {REPORT_RANK_ROW_LABEL[block.dimension]}
            </th>
            {metrics.map((m) => (
              <th key={m} scope="col" className="pb-2 pl-3 text-right font-medium">
                {REPORT_RANK_META[m].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.key} className="border-t border-line">
              <td className="py-2 tabular-nums text-ink-3">{i + 1}</td>
              <td className="max-w-[16rem] py-2">
                <span className="flex items-center gap-2">
                  {row.thumbnailUrl && (
                    // A plain img: the public page has no session for the image optimiser's allow-list to matter, and print wants the bytes as they are.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={row.thumbnailUrl} alt="" className="h-8 w-8 shrink-0 rounded-sm object-cover" />
                  )}
                  <span className="truncate font-medium text-ink" title={row.name} dir="auto">
                    {row.name}
                  </span>
                </span>
              </td>
              {metrics.map((m, j) => (
                <td key={m} className={cn("py-2 pl-3 text-right tabular-nums", j === 0 ? "font-semibold text-ink" : "text-ink-2")}>
                  {rankCell(row, m, money)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PaceRow({
  name,
  side,
  unit,
  money,
}: {
  name: string;
  side: PaceSide;
  unit: "USD" | "SAR";
  money: Money;
}) {
  const to = (v: number) => inReportCurrency(v, unit, money.currency, money.rate);
  const shownUnit = to(0).unit;
  const fmt = moneyFmt(shownUnit, false);
  const bar: TrackerBar = {
    key: name,
    label: name,
    plan: to(side.plan).value ?? 0,
    actual: to(side.actual).value ?? 0,
    planToDate: to(side.planToDate).value ?? 0,
    delta: (to(side.actual).value ?? 0) - (to(side.planToDate).value ?? 0),
    deviation: side.deviation,
  };
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-sm font-medium text-ink">{name}</span>
        <span className="flex items-baseline gap-2">
          <span className="font-display text-xl tabular-nums text-ink">{fmt(bar.actual)}</span>
          <span className="whitespace-nowrap text-xs tabular-nums text-ink-2">of {fmt(bar.plan)}</span>
          <Verdict bar={bar} fmt={fmt} />
        </span>
      </div>
      <PaceBar bar={bar} fmt={fmt} name={name} anchor={side.through ? `through ${monthDay(side.through)}` : "so far"} />
    </div>
  );
}

function Pace({ result, money }: { result: Extract<BlockResult, { kind: "pace" }>; money: Money }) {
  if (!result.planned) {
    return <BlockNote>{monthLabel(result.month)} has no plan in Budget yet.</BlockNote>;
  }
  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-2">{monthLabel(result.month)}</p>
      <PaceRow name="Spend" side={result.spend} unit="USD" money={money} />
      <PaceRow name="Revenue" side={result.revenue} unit="SAR" money={money} />
      {result.roas != null && (
        <p className="text-sm text-ink-2">
          ROAS <span className="font-semibold tabular-nums text-ink">{roas(result.roas)}</span>
        </p>
      )}
    </div>
  );
}

const CML_WITHHELD = {
  cost: "CML is withheld: something sold in these dates has no cost in Store.",
  products: "CML is withheld: an order in these dates lists no products.",
  ads: "CML is withheld: the ads for these dates are not uploaded yet.",
} as const;

function Cml({ result, results, money }: { result: Extract<BlockResult, { kind: "cml" }>; results: ReportResults; money: Money }) {
  if (!result.setup) return <BlockNote>There is no live pricing setup to work CML from.</BlockNote>;
  if (result.withheld) return <BlockNote>{CML_WITHHELD[result.withheld]}</BlockNote>;
  if (result.pct == null) return <BlockNote>Nothing sold or spent in these dates.</BlockNote>;
  const amount = inReportCurrency(result.sar, "SAR", money.currency, money.rate);
  const net = inReportCurrency(result.netRevenueSar, "SAR", money.currency, money.rate);
  const gap = result.planPct == null ? null : result.pct - result.planPct;
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="font-display text-4xl leading-none tabular-nums text-ink">{pct1(result.pct)}</span>
          {results.prev && result.prevPct != null && (
            <DeltaBadge
              delta={computeDelta(result.pct, result.prevPct)}
              vs={deltaVsLabel(results.range.from, results.range.to, pct1(result.prevPct))}
            />
          )}
        </div>
        <p className="mt-1.5 text-xs tabular-nums text-ink-2">
          {moneyFmt(amount.unit, false)(amount.value)} of {moneyFmt(net.unit, false)(net.value)} net revenue
        </p>
      </div>
      {result.planPct != null && gap != null && (
        <div>
          <p className="text-xs text-ink-2">Planned</p>
          <p className="text-lg font-semibold tabular-nums text-ink">
            {pct1(result.planPct)}{" "}
            <span className={cn("text-sm", gap >= 0 ? "text-pos" : "text-neg")}>
              {gap >= 0 ? "+" : "−"}
              {Math.abs(gap * 100).toFixed(1)} pts
              <span className="sr-only">{gap >= 0 ? " above plan" : " below plan"}</span>
            </span>
          </p>
        </div>
      )}
    </div>
  );
}

/** One block's body: its numbers, its words, or the reason there are none. */
export function ReportBlockBody({
  block,
  result,
  results,
  doc,
}: {
  block: ReportBlock;
  result: BlockResult | undefined;
  results: ReportResults;
  doc: Pick<ReportDoc, "currency" | "highlight">;
}) {
  const money: Money = { currency: doc.currency, rate: results.rate };
  const highlight = REPORT_HIGHLIGHT_META[doc.highlight].token;
  if (result?.kind === "withheld") {
    return <BlockNote icon={<Lock className="h-4 w-4 shrink-0" aria-hidden />}>{result.page} is closed to you.</BlockNote>;
  }
  if (result?.kind === "hidden") {
    return <BlockNote icon={<EyeOff className="h-4 w-4 shrink-0" aria-hidden />}>Not shared on this link.</BlockNote>;
  }
  if (block.kind === "text" || block.kind === "insight") {
    if (!block.body.trim()) return null;
    return (
      <div
        className={cn(block.kind === "insight" && "rounded-md px-4 py-3")}
        style={
          block.kind === "insight"
            ? { background: `color-mix(in srgb, ${highlight} 9%, var(--surface))` }
            : undefined
        }
      >
        <CommentBody body={block.body} mentionNames={[]} className="comment-body text-sm leading-relaxed text-ink" />
      </div>
    );
  }
  if (!result) return <BlockNote icon={<RefreshCw className="h-4 w-4 shrink-0" aria-hidden />}>Filling in…</BlockNote>;
  if (block.kind === "figures" && result.kind === "figures") {
    return <Figures figures={result.figures} results={results} money={money} />;
  }
  if (block.kind === "statement" && result.kind === "statement") {
    return <Statement block={block} rows={result.rows} results={results} money={money} />;
  }
  if (block.kind === "trend" && result.kind === "trend") {
    return <Trend title={block.title} result={result} results={results} money={money} highlight={highlight} />;
  }
  if (block.kind === "ranked" && result.kind === "ranked") {
    return <Ranked block={block} rows={result.rows} money={money} />;
  }
  if (block.kind === "pace" && result.kind === "pace") return <Pace result={result} money={money} />;
  if (block.kind === "cml" && result.kind === "cml") return <Cml result={result} results={results} money={money} />;
  return <BlockNote>Filling in…</BlockNote>;
}

/** A trend's chart carries its own title; every other block prints its heading. */
export function blockHasOwnHeading(block: ReportBlock, result: BlockResult | undefined): boolean {
  return block.kind === "trend" && result?.kind === "trend";
}

export function ReportBlockHeading({ block, result }: { block: ReportBlock; result: BlockResult | undefined }) {
  if (!block.title || blockHasOwnHeading(block, result)) return null;
  return <BlockHeading>{block.title}</BlockHeading>;
}

/** The report's own head: whose it is, what it is called, the dates it covers. */
export function ReportHead({
  brand,
  name,
  doc,
  results,
  chip,
  nameSlot,
}: {
  brand: { name: string; logoUrl: string | null };
  name: string;
  doc: Pick<ReportDoc, "theme" | "highlight" | "period" | "includeExcluded" | "currency">;
  results: ReportResults;
  /** What this copy is: "Live", or the saved version. */
  chip?: ReactNode;
  /** The editor's name field, in place of the printed name. */
  nameSlot?: ReactNode;
}) {
  const highlight = REPORT_HIGHLIGHT_META[doc.highlight].token;
  const style: CSSProperties =
    doc.theme === "soft"
      ? { background: `color-mix(in srgb, ${highlight} 10%, var(--surface))` }
      : doc.theme === "plain"
        ? { borderBottom: `3px solid ${highlight}` }
        : {};
  const ink = doc.theme === "ink";
  return (
    // A div, not a <header>: on paper the shell's own header is taken out by tag.
    <div
      className={cn("flex flex-col gap-2.5 px-5 py-5 sm:px-7", ink && "bg-ink text-surface")}
      style={style}
      data-report-head
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          {brand.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.logoUrl} alt="" className="h-6 w-6 shrink-0 rounded-sm object-cover" />
          )}
          <span className="truncate" dir="auto">
            {brand.name}
          </span>
        </span>
        {chip}
      </div>
      {nameSlot ?? (
        <h1 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-[1.75rem]" dir="auto">
          {name}
        </h1>
      )}
      <p className="text-sm font-semibold tabular-nums">
        {rangeWords(results.range.from, results.range.to)}
        {results.prev && (
          <span className={cn("font-medium", ink ? "opacity-70" : "text-ink-2")}>
            {" "}
            vs {rangeWords(results.prev.from, results.prev.to)}
          </span>
        )}
      </p>
      {(doc.currency !== "page" || !doc.includeExcluded) && (
        <p className={cn("flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums", ink ? "opacity-70" : "text-ink-2")}>
          {doc.currency !== "page" && (
            <span>
              All money in {doc.currency} at 1 USD = {results.rate.toFixed(4).replace(/0{1,2}$/, "")} SAR
            </span>
          )}
          {!doc.includeExcluded && <span>Excluded records left out of the ad figures</span>}
        </p>
      )}
    </div>
  );
}

/** A whole report, read-only: a saved version, the public page, the print. */
export function ReportDocument({
  brand,
  name,
  doc,
  results,
  chip,
  footer,
}: {
  brand: { name: string; logoUrl: string | null };
  name: string;
  doc: ReportDoc;
  results: ReportResults;
  chip?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <article data-print-root className="@container/report overflow-hidden rounded-lg bg-surface shadow-1">
      <ReportHead brand={brand} name={name} doc={doc} results={results} chip={chip} />
      {doc.blocks.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-ink-2 sm:px-7">This report has no blocks.</p>
      ) : (
        <div className="divide-y divide-line">
          {doc.blocks.map((block) => {
            // Words nobody wrote are not printed: a heading over nothing reads as a mistake.
            if ((block.kind === "text" || block.kind === "insight") && !block.body.trim()) return null;
            const result = results.blocks[block.id];
            const body = <ReportBlockBody block={block} result={result} results={results} doc={doc} />;
            return (
              <section key={block.id} data-report-block className="space-y-3 px-5 py-5 sm:px-7">
                <ReportBlockHeading block={block} result={result} />
                {body}
              </section>
            );
          })}
        </div>
      )}
      {footer}
    </article>
  );
}

/** "Live" / "Version 4 · saved Dec 25" — the chip in a report's head. */
export function VersionChip({ number, label, savedAt }: { number: number; label: string; savedAt: string }) {
  return (
    // Its own span, not a Chip: it sits on the Ink theme's dark head too, and takes that head's colour.
    <span className="max-w-full truncate rounded-full border border-current/30 px-2.5 py-0.5 text-xs font-semibold tabular-nums">
      Version {number} · {label} · saved {monthDay(savedAt)}
    </span>
  );
}
