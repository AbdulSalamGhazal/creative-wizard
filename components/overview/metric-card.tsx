import { SeriesSwatch } from "@/components/platform/platform-logo";
import { ArrowRight } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import Link from "@/components/nav/link";
import { DeltaBadge } from "@/components/kpi/delta-badge";
import { Explain } from "@/components/explain/explain";
import type { ExplainKey, ExplainStep } from "@/lib/explain/catalog";
import type { Delta } from "@/lib/period";
import { cn } from "@/lib/utils";

export interface BreakdownBar {
  key: string;
  label: string;
  color: string;
  /** Bar fill, 0..1. Share of total (share mode) or value/max (value mode). */
  fraction: number;
  /** Right-aligned figure (already formatted). */
  display: string;
  /** The two letters under the bar when the breakdown is drawn as columns. */
  short?: string;
}

/**
 * A headline figure's size: `max` normally, stepped down only as far as the
 * card is actually too narrow for the string. A wide figure — `999,999.00 SAR`
 * in Budget's SAR mode — needs ~216px at 2.6rem, but a two-column card at 375px
 * offers ~124px, so it used to clip.
 *
 * `100cqi` is the card's own content width, so the caller must give the card
 * `@container` (the query box already excludes its padding). The divisor is the
 * string's width in ems, added up from the glyphs of Plus Jakarta Sans 800
 * (measured, rounded up): a tabular digit is 0.7em, a `,` or `.` 0.41em, a `%`
 * 1.07em. One average per character let "$86,897" out of a phone's tile.
 * Because it's a `min()`, anything that already fits still renders at exactly
 * `max`. `beside` is what a drawing next to the figure takes from the width.
 */
export function displayValueFontSize(value: string, max = "2.6rem", beside?: string): string {
  let ems = 0;
  for (const ch of value) {
    ems += /\d/.test(ch) ? 0.7 : /[.,]/.test(ch) ? 0.41 : /\s/.test(ch) ? 0.25 : ch === "%" ? 1.07 : 0.75;
  }
  const room = beside ? `(100cqi - ${beside})` : "100cqi";
  return `min(${max}, ${room} / ${Math.max(1, ems).toFixed(2)})`;
}

/** The tile frame, shared with its skeletons so a stream-in never jumps. */
export function metricCardFrame(
  variant: "card" | "quiet" = "card",
  size: "md" | "sm" = "md",
): string {
  return cn(
    // Radius scale (R-089): a tile is lg, a tile nested in a card is md.
    "@container min-w-0 flex flex-col",
    variant === "quiet" ? "rounded-md bg-surface-2" : "rounded-lg bg-surface shadow-1",
    size === "sm" ? "p-3.5 gap-2.5" : "p-4 gap-3.5 sm:p-5",
  );
}

/**
 * The app's ONE KPI / stat tile (R-010): a label, a big headline figure and
 * whatever the metric adds below it. Every "label + big number" surface uses
 * it — the Dashboard and Store tiles, Budget's hero cards (via `Hero`), the
 * Funnel rate tiles, Trends' stat tiles and the upload summary — so a tile
 * looks the same on every page. Presentational only — all metric math + bar
 * fractions are computed by the caller.
 *
 * - `variant="quiet"` is the borderless `surface-2` fill for a tile nested
 *   INSIDE a card (the Dashboard's Funnel rates).
 * - `size="sm"` is the inline stat (tighter padding, smaller figure).
 * - The label is always `text-label text-ink-2`; the value is always sized
 *   through `displayValueFontSize`, so it never leaves the tile at 375px.
 */
export function MetricCard({
  label,
  labelScope,
  value,
  icon: Icon,
  dot,
  bars = [],
  barLayout = "rows",
  delta,
  deltaInverted = false,
  deltaVs,
  aside,
  caption,
  emptyText = "No data in this range.",
  footer,
  hideBreakdown = false,
  empty = false,
  variant = "card",
  size = "md",
  valueTitle,
  figure,
  trend,
  deltaBelow,
  door,
  explain,
  children,
}: {
  label: string;
  /** What the figure covers, after the label ("Spend · [logo] TikTok"). */
  labelScope?: ReactNode;
  value: string;
  /** The label's icon. Omit for a plain label (or pass `dot`). */
  icon?: ComponentType<{ className?: string }>;
  /** A colour marker before the label instead of an icon (the funnel rates). */
  dot?: string;
  bars?: BreakdownBar[];
  /**
   * `rows` (default) names each bar and prints its figure. `columns` is the
   * Overview's small upright bars: colour and two letters only, the name and
   * figure in each bar's title and in sr-only text.
   */
  barLayout?: "rows" | "columns";
  /** Period-over-period change vs the previous equal window. */
  delta?: Delta;
  /** Lower-is-better metric (e.g. CPA) → flip the badge color semantics. */
  deltaInverted?: boolean;
  /** The delta's baseline for its title / sr-only text (`deltaVsLabel`). */
  deltaVs?: string;
  /** Anything else for the header's right side (an order count, "planned"). */
  aside?: ReactNode;
  /** One context line right under the figure ("of $12,000 + $600 reserve"). */
  caption?: ReactNode;
  /** Subline under the headline when there are no bars (string or rich node —
   *  Budget stacks a plan line + a projection line here). */
  emptyText?: ReactNode;
  /**
   * A caption under the card — a projection, a plan line, anything that isn't
   * the breakdown. Budget used to smuggle these through `emptyText`, which only
   * renders when `bars` is empty and is styled as an italic "no data" note.
   */
  footer?: ReactNode;
  /** Render only the headline + delta (no per-dimension breakdown). */
  hideBreakdown?: boolean;
  /**
   * No data in the current range. Suppresses the delta chip — a red "Gone"
   * or any % change next to an empty "—" value reads as an error, not signal.
   */
  empty?: boolean;
  /** `card` (bordered, default) or `quiet` (borderless fill, nested in a card). */
  variant?: "card" | "quiet";
  /** `md` (default) or `sm` (the inline stat: tighter padding, smaller figure). */
  size?: "md" | "sm";
  /** Hover text for the figure (e.g. the exact value behind a rounded one). */
  valueTitle?: string;
  /**
   * A composite figure (several coloured counts, each with its word) drawn in
   * place of `value`, which still names the figure for sizing. It wraps
   * instead of shrinking.
   */
  figure?: ReactNode;
  /** A small line drawn beside the figure; a narrow tile drops it. */
  trend?: ReactNode;
  /** Put the delta under the figure, with these words after it ("vs previous 7 days"). */
  deltaBelow?: ReactNode;
  /** The page the figure comes from: a link at the foot of the tile. */
  door?: { href: string; label: string };
  /**
   * Explanation mode: the entry that says how this figure is worked out, and
   * the parts behind it when the page holds them. Off, the tile is unchanged.
   */
  explain?: { k: ExplainKey; steps?: readonly ExplainStep[] };
  /** Rich content under the figure — Budget's pace bar + verdict, a sparkline. */
  children?: ReactNode;
}) {
  const hasCaption = caption !== null && caption !== undefined && caption !== "";
  return (
    <div className={metricCardFrame(variant, size)}>
      {/* Headline */}
      <div>
        {/* In a phone's two-column grid the header is ~124px, and
            "CONVERSIONS" (~119px) beside any delta chip ran the chip out of
            the tile and the page sideways (W3, 375px). A narrow tile stacks
            the chip under the label — EVERY narrow tile, so the values in a
            row stay level; a wider one keeps them side by side. */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 @max-[12rem]:flex-col @max-[12rem]:items-start">
          <div className="flex min-w-0 max-w-full items-center gap-2 text-label text-ink-2">
            {dot ? (
              <span
                aria-hidden
                className="h-2 w-2 rounded-full shrink-0"
                style={{ background: dot }}
              />
            ) : Icon ? (
              <span
                aria-hidden
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-module-soft-2 text-module-ink @max-[12rem]:hidden"
              >
                <Icon className="h-4 w-4" />
              </span>
            ) : null}
            {/* A narrow tile gives the icon's room to the words and wraps what
                still doesn't fit: "ORDERS PER D…" named nothing, and a phone
                has no hover to read the rest. */}
            <span className="truncate @max-[12rem]:whitespace-normal" title={label}>
              {label}
              {labelScope && <> · {labelScope}</>}
            </span>
          </div>
          {aside}
          {delta && !empty && !deltaBelow ? (
            <DeltaBadge delta={delta} inverted={deltaInverted} vs={deltaVs} />
          ) : null}
        </div>
        {figure ? (
          <div className={cn(size === "sm" ? "mt-1.5" : "mt-2")} title={valueTitle}>
            {figure}
          </div>
        ) : (
          <div className={cn("flex items-end justify-between gap-3", size === "sm" ? "mt-1.5" : "mt-2 min-h-[2.6rem]")}>
            <div
              className={cn(
                "font-display leading-none tabular-nums text-ink whitespace-nowrap [--trend:0px]",
                // A small figure leaves room for the line much earlier.
                size === "sm" ? "@min-[13rem]:[--trend:7.5rem]" : "@min-[17rem]:[--trend:7.5rem]",
              )}
              style={{
                fontSize: displayValueFontSize(
                  value,
                  size === "sm" ? "1.6rem" : "2.6rem",
                  trend ? "var(--trend)" : undefined,
                ),
              }}
              title={valueTitle}
            >
              {explain ? (
                <Explain k={explain.k} value={value} steps={explain.steps}>
                  {value}
                </Explain>
              ) : (
                value
              )}
            </div>
            {trend && (
              <div
                className={cn(
                  "hidden w-[6.5rem] shrink-0",
                  size === "sm" ? "@min-[13rem]:block" : "@min-[17rem]:block",
                )}
              >
                {trend}
              </div>
            )}
          </div>
        )}
        {deltaBelow && delta && !empty && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <DeltaBadge delta={delta} inverted={deltaInverted} vs={deltaVs} />
            <span className="text-[11px] text-ink-2">{deltaBelow}</span>
          </div>
        )}
        {hasCaption && <p className="mt-1.5 text-xs text-ink-2">{caption}</p>}
        {children}
      </div>

      {/* Breakdown */}
      {hideBreakdown ? null : bars.length === 0 ? (
        <p className="text-xs text-ink-2">{emptyText}</p>
      ) : barLayout === "columns" ? (
        <BreakdownColumns bars={bars} />
      ) : (
        <ul className="space-y-1.5">
          {bars.map((b) => (
            <li key={b.key} className="flex items-center gap-1.5 text-[11px] @max-[9rem]:gap-1">
              <SeriesSwatch seriesKey={b.key} label={b.label} color={b.color} />
              {/* A narrow tile (five abreast at lg, two on a phone) can't
                  hold label + bar + value: the bar goes and the label
                  truncates, so the value stays inside the tile. */}
              <span
                className="truncate text-ink-2 w-[4.5rem] min-w-0 @max-[9rem]:w-auto"
                title={b.label}
              >
                {b.label}
              </span>
              <span className="h-1.5 flex-1 rounded-full bg-surface-3 overflow-hidden @max-[9rem]:hidden">
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: `${Math.max(2, Math.min(100, b.fraction * 100))}%`,
                    background: b.color,
                  }}
                />
              </span>
              <span className="text-ink-2 shrink-0 tabular-nums ml-auto">
                {b.display}
              </span>
            </li>
          ))}
        </ul>
      )}
      {footer && <div className="text-xs text-ink-2">{footer}</div>}
      {door && <DoorLink {...door} className="mt-auto pt-1" />}
    </div>
  );
}

/** The breakdown as small upright bars, scaled to the largest. */
function BreakdownColumns({ bars }: { bars: BreakdownBar[] }) {
  return (
    <ul className="mt-auto flex gap-1">
      {bars.map((b) => (
        <li key={b.key} className="min-w-0 flex-1" title={`${b.label} ${b.display}`}>
          <span aria-hidden className="flex h-[30px] items-end">
            <span
              className="block w-full rounded-t-xs"
              style={{
                height: `${Math.max(10, Math.min(100, b.fraction * 100))}%`,
                background: b.color,
              }}
            />
          </span>
          <span aria-hidden className="mt-1 block text-center text-[10.5px] font-bold leading-none text-ink-2">
            {b.short ?? b.label}
          </span>
          <span className="sr-only">
            {b.label} {b.display}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "Ads overview →": the page a card's figures come from, at its foot. */
export function DoorLink({ href, label, className }: { href: string; label: string; className?: string }) {
  return (
    <div className={cn("flex", className)}>
      <Link
        href={href}
        className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold text-module-ink no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        {label}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </div>
  );
}
