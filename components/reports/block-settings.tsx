"use client";

import { useId, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { PlatformsPill } from "@/components/filters/platforms-pill";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { plural } from "@/lib/format";
import {
  REPORT_BUCKETS,
  REPORT_CHART_LOOKS,
  REPORT_CHART_LOOK_LABEL,
  REPORT_CHART_SPLITS,
  REPORT_CHART_SPLIT_LABEL,
  REPORT_SUM_FIGURES,
  REPORT_TABLE_BESIDE,
  REPORT_TABLE_BESIDE_LABEL,
  REPORT_TABLE_COLUMNS_MAX,
  REPORT_TABLE_LIMITS,
  REPORT_TABLE_ROWS,
  REPORT_TABLE_ROWS_LABEL,
  chartPlanSource,
  isTimeRows,
  tableColumnBlocked,
  tableDefaultTitle,
  tablePlanBlocked,
  REPORT_FIGURES,
  REPORT_FIGURE_GROUPS,
  REPORT_FIGURE_META,
  REPORT_PLATFORMS,
  REPORT_RANK_DIMENSIONS,
  REPORT_RANK_LABEL,
  REPORT_RANK_LIMITS,
  REPORT_RANK_META,
  REPORT_SOURCE_META,
  REPORT_STATEMENT_COLUMNS,
  REPORT_STATEMENT_COLUMN_LABEL,
  REPORT_STATEMENT_ROWS_MAX,
  followsScope,
  scopeIsOn,
  REPORT_TEXT_MAX,
  REPORT_TITLE_MAX,
  rankMetricsFor,
  type ReportBlock,
  type ReportBucket,
  type ReportChartLook,
  type ReportChartSplit,
  type ReportFigure,
  type ReportTableBeside,
  type ReportTableRows,
  type TableBlock,
  type TrendBlock,
  type ReportRankDimension,
  type ReportRankMetric,
  type ReportStatementColumn,
} from "@/lib/reports";
import { cn } from "@/lib/utils";

const toggleClass = (on: boolean) =>
  cn(
    "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
    on ? "border-module bg-module-soft-2 text-module-ink" : "border-line-2 text-ink-2 hover:bg-surface-2",
  );

/** A set of on/off pills: every option is a checkbox a keyboard can reach. */
function Toggles<T extends string>({
  options,
  value,
  onChange,
  min = 0,
}: {
  options: ReadonlyArray<{ value: T; label: React.ReactNode }>;
  value: readonly T[];
  onChange: (next: T[]) => void;
  /** Never fewer than this many on: the last one stays. */
  min?: number;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value);
        const locked = on && value.length <= min;
        return (
          <button
            key={o.value}
            type="button"
            role="checkbox"
            aria-checked={on}
            aria-disabled={locked || undefined}
            title={locked ? "A block keeps at least one." : undefined}
            onClick={() => {
              if (locked) return;
              // Kept in the options' own order, so the block reads the same however it was built.
              const next = on ? value.filter((v) => v !== o.value) : [...value, o.value];
              onChange(options.map((x) => x.value).filter((v) => next.includes(v)));
            }}
            className={toggleClass(on)}
          >
            {on && <Check className="h-3 w-3" aria-hidden />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const NO_CUT = "A platform or product filter cuts ad numbers only.";

/**
 * The catalogue, by the page each number comes from. `off` greys a number
 * that can't be picked right now and says why.
 */
function FigurePicker({
  value,
  onChange,
  max,
  off,
}: {
  value: readonly ReportFigure[];
  onChange: (next: ReportFigure[]) => void;
  max?: number;
  off?: (figure: ReportFigure) => string | undefined;
}) {
  const full = max !== undefined && value.length >= max;
  return (
    <div className="space-y-2">
      {REPORT_FIGURE_GROUPS.map(({ source, figures }) => {
        const meta = REPORT_SOURCE_META[source];
        const unit = figures.map((f) => REPORT_FIGURE_META[f].unit).find(Boolean);
        return (
          <div key={source} role="group" aria-label={meta.label} className="grid gap-1.5 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
            <span className="inline-flex h-8 items-center gap-1.5 text-xs font-medium text-ink-2">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: meta.token }} aria-hidden />
              {meta.label}
              {unit && <span className="tabular-nums text-ink-3">{unit}</span>}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {figures.map((f) => {
              const on = value.includes(f);
              const reason = on
                ? value.length <= 1
                  ? "A block keeps at least one."
                  : undefined
                : (off?.(f) ?? (full ? `A statement holds up to ${max} lines.` : undefined));
              return (
                <DisabledReason key={f} disabled={reason !== undefined} reason={reason ?? ""}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    disabled={reason !== undefined}
                    onClick={() => {
                      const next = on ? value.filter((v) => v !== f) : [...value, f];
                      // Kept in the catalogue's order, so a block reads the same however it was built.
                      onChange(REPORT_FIGURES.filter((v) => next.includes(v)));
                    }}
                    className={cn(toggleClass(on), "disabled:opacity-50")}
                  >
                    {on && <Check className="h-3 w-3" aria-hidden />}
                    {REPORT_FIGURE_META[f].label}
                  </button>
                </DisabledReason>
              );
            })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A chart's line: the numbers their page has day by day, by page. */
function DailyOptions({ skip, cut }: { skip?: ReportFigure; cut: boolean }) {
  return (
    <>
      {REPORT_FIGURE_GROUPS.map(({ source, figures }) => {
        const daily = figures.filter((f) => REPORT_FIGURE_META[f].daily && f !== skip);
        if (daily.length === 0) return null;
        return (
          <SelectGroup key={source}>
            <SelectLabel>{REPORT_SOURCE_META[source].label}</SelectLabel>
            {daily.map((f) => (
              <SelectItem key={f} value={f} disabled={cut && !followsScope(f)} title={cut && !followsScope(f) ? NO_CUT : undefined}>
                {REPORT_FIGURE_META[f].label}
              </SelectItem>
            ))}
          </SelectGroup>
        );
      })}
    </>
  );
}

const NO_COMPARE = "The report compares with nothing.";
const BUCKET_LABEL: Record<ReportBucket, string> = { day: "Day", week: "Week", month: "Month" };

/** A table's row kind changed: what its rows can't carry leaves, and the table says how much. */
function withRows(block: TableBlock, rows: ReportTableRows): { block: TableBlock; dropped: number } {
  const kept = block.columns
    .filter((c) => tableColumnBlocked(rows, c.figure) === null)
    .map((c) => ({
      ...c,
      beside: c.beside.filter((b) => (b !== "plan" && b !== "vs_plan") || tablePlanBlocked(rows, c.figure) === null),
    }));
  const columns = kept.length ? kept : [{ figure: "spend" as const, beside: [] }];
  const has = (f: ReportFigure) => columns.some((c) => c.figure === f);
  const { shade, ...rest } = block;
  const time = isTimeRows(rows);
  return {
    dropped: block.columns.length - kept.length,
    block: {
      ...rest,
      // The heading nobody wrote follows the rows; one somebody wrote stays.
      ...(block.title === tableDefaultTitle(block.rows) ? { title: tableDefaultTitle(rows) } : {}),
      rows,
      columns,
      ...(shade && has(shade) ? { shade } : {}),
      // Periods read in order; things read biggest first.
      sort: time
        ? { by: "row", dir: "asc" }
        : block.sort.by !== "row" && has(block.sort.by)
          ? block.sort
          : { by: columns[0]!.figure, dir: "desc" },
    },
  };
}

function TableFields({
  block,
  compares,
  cut,
  onChange,
}: {
  block: TableBlock;
  compares: boolean;
  cut: boolean;
  onChange: (next: TableBlock) => void;
}) {
  const rowsId = useId();
  const addId = useId();
  const shadeId = useId();
  const sortId = useId();
  const time = isTimeRows(block.rows);
  const full = block.columns.length >= REPORT_TABLE_COLUMNS_MAX;
  const taken = new Set(block.columns.map((c) => c.figure));
  const setColumns = (columns: TableBlock["columns"]) => {
    const has = (f: ReportFigure) => columns.some((c) => c.figure === f);
    const { shade, ...rest } = block;
    onChange({
      ...rest,
      columns,
      ...(shade && has(shade) ? { shade } : {}),
      sort: block.sort.by === "row" || has(block.sort.by) ? block.sort : { by: "row", dir: block.sort.dir },
    });
  };
  const move = (i: number, by: -1 | 1) => {
    const next = [...block.columns];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    setColumns(next);
  };
  const why = (f: ReportFigure) => tableColumnBlocked(block.rows, f) ?? (cut && !followsScope(f) ? NO_CUT : null);

  return (
    <>
      <Field label="One row per" htmlFor={rowsId} size="sm">
        <Select
          value={block.rows}
          onValueChange={(v) => {
            const next = withRows(block, v as ReportTableRows);
            onChange(next.block);
            if (next.dropped > 0) {
              toast(
                `${plural(next.dropped, "column")} left the table: ${next.dropped === 1 ? "it has" : "they have"} no value by ${REPORT_TABLE_ROWS_LABEL[v as ReportTableRows].toLowerCase()}`,
                { action: { label: "Undo", onClick: () => onChange(block) } },
              );
            }
          }}
        >
          <SelectTrigger id={rowsId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REPORT_TABLE_ROWS.map((r) => (
              <SelectItem key={r} value={r}>
                {REPORT_TABLE_ROWS_LABEL[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {!time && (
        <Field label="Rows" size="sm">
          <SegmentedControl
            ariaLabel="Rows"
            options={REPORT_TABLE_LIMITS.map((n) => ({ value: String(n), label: String(n) }))}
            value={String(block.limit)}
            onChange={(v) => onChange({ ...block, limit: Number(v) })}
          />
        </Field>
      )}

      <Field label="Columns, in this order" size="sm" className="sm:col-span-2">
        <ul className="space-y-1.5">
          {block.columns.map((c, i) => {
            const meta = REPORT_FIGURE_META[c.figure];
            return (
              <li key={c.figure} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md bg-surface px-2 py-1.5">
                <span className="flex items-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Move ${meta.label} up`}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Move ${meta.label} down`}
                    disabled={i === block.columns.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </Button>
                </span>
                <span className="inline-flex min-w-[9rem] items-center gap-1.5 text-sm font-medium text-ink">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: REPORT_SOURCE_META[meta.source].token }}
                    aria-hidden
                  />
                  {meta.label}
                </span>
                <div role="group" aria-label={`Beside ${meta.label}`} className="flex flex-1 flex-wrap gap-1">
                  {REPORT_TABLE_BESIDE.map((b) => {
                    const on = c.beside.includes(b);
                    const reason = on
                      ? undefined
                      : b === "plan" || b === "vs_plan"
                        ? (tablePlanBlocked(block.rows, c.figure) ?? undefined)
                        : compares
                          ? undefined
                          : NO_COMPARE;
                    return (
                      <DisabledReason key={b} disabled={reason !== undefined} reason={reason ?? ""}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          disabled={reason !== undefined}
                          onClick={() => {
                            const next = on ? c.beside.filter((x) => x !== b) : [...c.beside, b];
                            setColumns(
                              block.columns.map((x) =>
                                x.figure === c.figure
                                  ? { ...x, beside: REPORT_TABLE_BESIDE.filter((v): v is ReportTableBeside => next.includes(v)) }
                                  : x,
                              ),
                            );
                          }}
                          className={cn(toggleClass(on), "h-7 px-2.5 disabled:opacity-50")}
                        >
                          {on && <Check className="h-3 w-3" aria-hidden />}
                          {REPORT_TABLE_BESIDE_LABEL[b]}
                        </button>
                      </DisabledReason>
                    );
                  })}
                </div>
                <DisabledReason disabled={block.columns.length <= 1} reason="A table keeps at least one column.">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${meta.label}`}
                    disabled={block.columns.length <= 1}
                    onClick={() => setColumns(block.columns.filter((x) => x.figure !== c.figure))}
                  >
                    <X />
                  </Button>
                </DisabledReason>
              </li>
            );
          })}
        </ul>
        <div className="mt-2">
          <DisabledReason disabled={full} reason={`A table holds up to ${REPORT_TABLE_COLUMNS_MAX} columns.`}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button id={addId} type="button" variant="outline" size="sm" disabled={full}>
                  <Plus />
                  Add a column
                  <ChevronDown className="text-ink-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
                {REPORT_FIGURE_GROUPS.map(({ source, figures }) => {
                  const free = figures.filter((f) => !taken.has(f));
                  if (free.length === 0) return null;
                  return (
                    <DropdownMenuGroup key={source}>
                      <DropdownMenuLabel className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ background: REPORT_SOURCE_META[source].token }}
                          aria-hidden
                        />
                        {REPORT_SOURCE_META[source].label}
                      </DropdownMenuLabel>
                      {free.map((f) => {
                        const reason = why(f);
                        return (
                          <DropdownMenuItem
                            key={f}
                            disabled={reason !== null}
                            onSelect={() => setColumns([...block.columns, { figure: f, beside: [] }])}
                            className="flex-col items-start gap-0"
                          >
                            {REPORT_FIGURE_META[f].label}
                            {/* The reason is printed, not a tooltip: a greyed row can't be hovered on a phone. */}
                            {reason && <span className="text-xs text-ink-2">{reason}</span>}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuGroup>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </DisabledReason>
        </div>
      </Field>

      <Field label="Sort by" htmlFor={sortId} size="sm">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={block.sort.by}
            onValueChange={(v) => onChange({ ...block, sort: { ...block.sort, by: v as ReportFigure | "row" } })}
          >
            <SelectTrigger id={sortId} className="min-w-40 flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="row">{time ? "Date" : "Name"}</SelectItem>
              {block.columns.map((c) => (
                <SelectItem key={c.figure} value={c.figure}>
                  {REPORT_FIGURE_META[c.figure].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <SegmentedControl
            ariaLabel="Order"
            options={
              block.sort.by === "row" && time
                ? [
                    { value: "asc", label: "Oldest first" },
                    { value: "desc", label: "Newest first" },
                  ]
                : block.sort.by === "row"
                  ? [
                      { value: "asc", label: "A to Z" },
                      { value: "desc", label: "Z to A" },
                    ]
                  : [
                      { value: "desc", label: "Highest first" },
                      { value: "asc", label: "Lowest first" },
                    ]
            }
            value={block.sort.dir}
            onChange={(dir: "asc" | "desc") => onChange({ ...block, sort: { ...block.sort, dir } })}
          />
        </div>
      </Field>
      <Field label="Shade a column" htmlFor={shadeId} size="sm">
        <Select
          value={block.shade ?? "none"}
          onValueChange={(v) => {
            const { shade: _old, ...rest } = block;
            void _old;
            onChange(v === "none" ? rest : { ...rest, shade: v as ReportFigure });
          }}
        >
          <SelectTrigger id={shadeId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">None</SelectItem>
            {block.columns.map((c) => (
              <SelectItem key={c.figure} value={c.figure}>
                {REPORT_FIGURE_META[c.figure].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Also" size="sm" className="sm:col-span-2">
        <Toggles<"total">
          options={[{ value: "total", label: "Total row" }]}
          value={block.total ? ["total"] : []}
          onChange={(next) => onChange({ ...block, total: next.includes("total") })}
        />
      </Field>
    </>
  );
}

/** A chart after its numbers changed: a choice the new numbers can't carry falls back, never breaks the save. */
function soundChart(block: TrendBlock): TrendBlock {
  const { split, look, running, showPlan, ...rest } = block;
  const ad = followsScope(block.metric);
  const keepSplit = split && split !== "none" && ad && !block.metric2 ? split : undefined;
  const sums = REPORT_SUM_FIGURES.has(block.metric) && (!block.metric2 || REPORT_SUM_FIGURES.has(block.metric2));
  const keepLook =
    look === "stacked" && !(keepSplit && REPORT_SUM_FIGURES.has(block.metric))
      ? "bars"
      : look === "combo" && !block.metric2
        ? "bars"
        : look;
  return {
    ...rest,
    ...(keepLook ? { look: keepLook } : {}),
    ...(keepSplit ? { split: keepSplit } : {}),
    ...(running && sums ? { running } : {}),
    ...(showPlan && !keepSplit && chartPlanSource(block.metric) !== null ? { showPlan } : {}),
  };
}

/** A chart's own choices: how it is drawn, what it is split by, and what it is read against. */
function ChartFields({
  block,
  compares,
  cut,
  onChange,
}: {
  block: TrendBlock;
  compares: boolean;
  cut: boolean;
  onChange: (next: TrendBlock) => void;
}) {
  const look = block.look ?? "area";
  const split = block.split ?? "none";
  const isSplit = split !== "none";
  const adds = REPORT_SUM_FIGURES.has(block.metric) && (!block.metric2 || REPORT_SUM_FIGURES.has(block.metric2));
  const name = REPORT_FIGURE_META[block.metric].label;

  const lookOff: Partial<Record<ReportChartLook, string>> = {
    ...(block.metric2 ? {} : { combo: "Pick a second number first." }),
    ...(!followsScope(block.metric)
      ? { stacked: "Only an ad number can be split into a stack." }
      : !REPORT_SUM_FIGURES.has(block.metric)
        ? { stacked: `${name} is a rate: its parts don't add up to it.` }
        : block.metric2
          ? { stacked: "A stack shows one number: take the second one off." }
          : {}),
  };
  const splitOff = !followsScope(block.metric)
    ? "Only an ad number can be split."
    : block.metric2
      ? "A split shows one number: take the second one off."
      : null;

  const setLook = (next: ReportChartLook) => {
    // A stack needs something to stack: it starts split by platform. Leaving it keeps the split.
    const { showPlan: _plan, ...rest } = block;
    void _plan;
    onChange(next === "stacked" && !isSplit ? { ...rest, look: next, split: "platform" } : { ...block, look: next });
  };
  const setSplit = (next: ReportChartSplit) => {
    const { showPlan: _plan, ...rest } = block;
    void _plan;
    if (next === "none") onChange({ ...block, split: next, look: look === "stacked" ? "bars" : look });
    else onChange({ ...rest, split: next });
  };

  const alsoOff: Record<"compare" | "plan" | "running", string | undefined> = {
    compare: !compares
      ? NO_COMPARE
      : block.metric2
        ? "Two numbers already fill the chart."
        : isSplit
          ? "A split chart shows this period only."
          : undefined,
    plan: isSplit
      ? "A split chart shows this period only."
      : chartPlanSource(block.metric) === null
        ? `${name} has no plan by day.`
        : cut
          ? "A plan can't be cut by platform or product."
          : undefined,
    running: adds ? undefined : "A running total needs a number that adds up.",
  };
  const also: Array<{ key: "compare" | "plan" | "running"; label: string; on: boolean }> = [
    { key: "compare", label: "Comparison period", on: !block.hideCompare && !alsoOff.compare },
    { key: "plan", label: "Plan", on: block.showPlan === true && !alsoOff.plan },
    { key: "running", label: "Running total", on: block.running === true && !alsoOff.running },
  ];
  const flip = (key: "compare" | "plan" | "running", on: boolean) => {
    if (key === "compare") onChange({ ...block, hideCompare: !on });
    else if (key === "plan") onChange({ ...block, showPlan: on });
    else onChange({ ...block, running: on });
  };

  return (
    <>
      <Field label="Look" size="sm" className="sm:col-span-2">
        <SegmentedControl
          ariaLabel="Look"
          options={REPORT_CHART_LOOKS.map((l) => ({
            value: l,
            label: REPORT_CHART_LOOK_LABEL[l],
            disabled: lookOff[l] !== undefined,
            title: lookOff[l],
          }))}
          value={look}
          onChange={setLook}
        />
      </Field>
      <Field label="Split by" size="sm">
        <SegmentedControl
          ariaLabel="Split by"
          options={REPORT_CHART_SPLITS.map((x) => ({
            value: x,
            label: REPORT_CHART_SPLIT_LABEL[x],
            disabled: x !== "none" && splitOff !== null,
            title: x !== "none" ? (splitOff ?? undefined) : undefined,
          }))}
          value={split}
          onChange={setSplit}
        />
      </Field>
      <Field label="One point per" size="sm">
        <SegmentedControl
          ariaLabel="One point per"
          options={REPORT_BUCKETS.map((b) => ({ value: b, label: BUCKET_LABEL[b] }))}
          value={block.bucket ?? "day"}
          onChange={(bucket: ReportBucket) => onChange({ ...block, bucket })}
        />
      </Field>
      <Field label="Also draw" size="sm" className="sm:col-span-2">
        <div className="flex flex-wrap gap-1.5">
          {also.map((o) => (
            <DisabledReason key={o.key} disabled={alsoOff[o.key] !== undefined} reason={alsoOff[o.key] ?? ""}>
              <button
                type="button"
                role="checkbox"
                aria-checked={o.on}
                disabled={alsoOff[o.key] !== undefined}
                onClick={() => flip(o.key, !o.on)}
                className={cn(toggleClass(o.on), "disabled:opacity-50")}
              >
                {o.on && <Check className="h-3 w-3" aria-hidden />}
                {o.label}
              </button>
            </DisabledReason>
          ))}
        </div>
      </Field>
    </>
  );
}

export interface ProductOption {
  id: string;
  name: string;
}

/** Which platforms and products an ad block counts; nothing picked = all of them. */
function ScopeFields({
  block,
  products,
  onChange,
}: {
  block: Extract<ReportBlock, { platforms: unknown }>;
  products: readonly ProductOption[];
  onChange: (patch: { platforms?: typeof block.platforms; productIds?: string[] }) => void;
}) {
  const picked = block.productIds.filter((id) => products.some((p) => p.id === id));
  return (
    <Field label="Counts" size="sm" className="sm:col-span-2">
      <div className="flex flex-wrap items-center gap-2">
        <PlatformsPill
          options={REPORT_PLATFORMS}
          selected={block.platforms}
          onToggle={(platform) =>
            onChange({
              platforms: block.platforms.includes(platform)
                ? block.platforms.filter((p) => p !== platform)
                : REPORT_PLATFORMS.filter((p) => p === platform || block.platforms.includes(p)),
            })
          }
        />
        {products.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="justify-between">
                {picked.length === 0 ? "All products" : plural(picked.length, "product")}
                <ChevronDown className="text-ink-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-72 w-64 overflow-y-auto">
              {products.map((p) => (
                <DropdownMenuCheckboxItem
                  key={p.id}
                  checked={picked.includes(p.id)}
                  // Stay open: picking several is the point.
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(on) =>
                    onChange({ productIds: on ? [...picked, p.id] : picked.filter((id) => id !== p.id) })
                  }
                >
                  <span className="truncate" dir="auto">
                    {p.name}
                  </span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </Field>
  );
}

/** One block's settings, edited in place above what it prints. */
export function BlockSettings({
  block,
  products,
  onChange,
  insightRequest,
  compares,
}: {
  block: ReportBlock;
  products: readonly ProductOption[];
  /** The report compares its period with another. */
  compares: boolean;
  onChange: (next: ReportBlock) => void;
  /** The request to hand to the person's own Claude (insight blocks). */
  insightRequest: string;
}) {
  const titleId = useId();
  const bodyId = useId();
  const metricId = useId();
  const secondId = useId();
  const dimensionId = useId();
  const cut = "platforms" in block && scopeIsOn(block);
  const [copied, setCopied] = useState(false);

  const copyRequest = async () => {
    try {
      await navigator.clipboard.writeText(insightRequest);
      setCopied(true);
      toast.success("Request copied. Paste it to your Claude.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it by hand.");
    }
  };

  return (
    <div className="grid gap-3 rounded-md bg-surface-2 p-3 sm:grid-cols-2" data-print-hide>
      <Field label="Heading" htmlFor={titleId} size="sm" className="sm:col-span-2">
        <Input
          id={titleId}
          value={block.title}
          onChange={(e) => onChange({ ...block, title: e.target.value })}
          maxLength={REPORT_TITLE_MAX}
          placeholder="No heading"
          dir="auto"
        />
      </Field>

      {block.kind === "figures" && (
        <Field label="Figures" size="sm" className="sm:col-span-2">
          <FigurePicker
            value={block.figures}
            onChange={(figures) => onChange({ ...block, figures })}
            off={(f) => (cut && !followsScope(f) ? NO_CUT : undefined)}
          />
        </Field>
      )}

      {block.kind === "statement" && (
        <>
          <Field label="Lines" size="sm" className="sm:col-span-2">
            <FigurePicker
              value={block.rows}
              max={REPORT_STATEMENT_ROWS_MAX}
              onChange={(rows) => onChange({ ...block, rows })}
            />
          </Field>
          <Field label="Beside each" size="sm" className="sm:col-span-2">
            <Toggles<ReportStatementColumn>
              options={REPORT_STATEMENT_COLUMNS.map((c) => ({ value: c, label: REPORT_STATEMENT_COLUMN_LABEL[c] }))}
              value={block.columns}
              onChange={(columns) => onChange({ ...block, columns })}
            />
          </Field>
        </>
      )}

      {block.kind === "trend" && (
        <>
          <Field label="Number" htmlFor={metricId} size="sm">
            <Select
              value={block.metric}
              onValueChange={(v) => {
                const metric = v as ReportFigure;
                const { metric2, ...rest } = block;
                onChange(soundChart(metric2 && metric2 !== metric ? { ...rest, metric, metric2 } : { ...rest, metric }));
              }}
            >
              <SelectTrigger id={metricId} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <DailyOptions cut={cut} />
              </SelectContent>
            </Select>
          </Field>
          <Field label="Second number" htmlFor={secondId} size="sm">
            <Select
              value={block.metric2 ?? "none"}
              onValueChange={(v) => {
                const { metric2: _old, ...rest } = block;
                void _old;
                onChange(soundChart(v === "none" ? rest : { ...rest, metric2: v as ReportFigure }));
              }}
            >
              <SelectTrigger id={secondId} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                <DailyOptions skip={block.metric} cut={cut} />
              </SelectContent>
            </Select>
          </Field>
          <ChartFields block={block} compares={compares} cut={cut} onChange={onChange} />
        </>
      )}

      {block.kind === "table" && <TableFields block={block} compares={compares} cut={cut} onChange={onChange} />}

      {block.kind === "ranked" && (
        <>
          <Field label="Rank" htmlFor={dimensionId} size="sm">
            <Select
              value={block.dimension}
              onValueChange={(v) => {
                const dimension = v as ReportRankDimension;
                const allowed = rankMetricsFor(dimension);
                onChange({
                  ...block,
                  dimension,
                  metric: allowed.includes(block.metric) ? block.metric : allowed[0]!,
                  // What sold is Pricing's whole row: no platform or product cuts it.
                  ...(dimension === "sold" ? { platforms: [], productIds: [] } : {}),
                });
              }}
            >
              <SelectTrigger id={dimensionId} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REPORT_RANK_DIMENSIONS.map((d) => (
                  <SelectItem key={d} value={d}>
                    {REPORT_RANK_LABEL[d]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="By" htmlFor={metricId} size="sm">
            <Select value={block.metric} onValueChange={(v) => onChange({ ...block, metric: v as ReportRankMetric })}>
              <SelectTrigger id={metricId} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {rankMetricsFor(block.dimension).map((m) => (
                  <SelectItem key={m} value={m}>
                    {REPORT_RANK_META[m].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Rows" size="sm">
            <SegmentedControl
              ariaLabel="Rows"
              options={REPORT_RANK_LIMITS.map((n) => ({ value: String(n), label: String(n) }))}
              value={String(block.limit)}
              onChange={(v) => onChange({ ...block, limit: Number(v) })}
            />
          </Field>
        </>
      )}

      {(block.kind === "figures" ||
        block.kind === "trend" ||
        block.kind === "table" ||
        (block.kind === "ranked" && block.dimension !== "sold")) && (
        <ScopeFields block={block} products={products} onChange={(patch) => onChange({ ...block, ...patch })} />
      )}

      {(block.kind === "text" || block.kind === "insight") && (
        <Field
          label={block.kind === "insight" ? "Insights" : "Text"}
          htmlFor={bodyId}
          size="sm"
          className="sm:col-span-2"
          hint="**bold**, *italic*, and lines starting with - for a list"
          aside={
            block.kind === "insight" ? (
              <Button type="button" variant="ghost" size="xs" onClick={copyRequest}>
                {copied ? <Check /> : <Copy />}
                Copy request for Claude
              </Button>
            ) : undefined
          }
        >
          <Textarea
            id={bodyId}
            value={block.body}
            onChange={(e) => onChange({ ...block, body: e.target.value })}
            maxLength={REPORT_TEXT_MAX}
            rows={block.kind === "insight" ? 5 : 4}
            placeholder={
              block.kind === "insight"
                ? "Paste what your Claude wrote, or write your own."
                : "What happened, and what you want the reader to take away."
            }
            dir="auto"
          />
        </Field>
      )}
    </div>
  );
}
