"use client";

import { useId, useState } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { toast } from "sonner";
import { PlatformsPill } from "@/components/filters/platforms-pill";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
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
  type ReportFigure,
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
}: {
  block: ReportBlock;
  products: readonly ProductOption[];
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
          <Field label="Line" htmlFor={metricId} size="sm">
            <Select
              value={block.metric}
              onValueChange={(v) => {
                const metric = v as ReportFigure;
                const { metric2, ...rest } = block;
                onChange(metric2 && metric2 !== metric ? { ...rest, metric, metric2 } : { ...rest, metric });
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
          <Field label="Second line" htmlFor={secondId} size="sm">
            <Select
              value={block.metric2 ?? "none"}
              onValueChange={(v) => {
                const { metric2: _old, ...rest } = block;
                void _old;
                onChange(v === "none" ? rest : { ...rest, metric2: v as ReportFigure });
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
        </>
      )}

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

      {(block.kind === "figures" || block.kind === "trend" || (block.kind === "ranked" && block.dimension !== "sold")) && (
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
