"use client";

import { PlatformLogo } from "@/components/platform/platform-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MIN_SPEND_DAYS, RATING_VALUES, type Rating } from "@/lib/rating";
import { InfoTip } from "@/components/ui/info-tip";
import Link from "@/components/nav/link";

const COLOR: Record<Rating, string> = {
  // --pos and --warn are both bright enough that white in-segment text washes
  // out, so darken each ~22% just for this chart (the globals are untouched
  // elsewhere). White-on-bare-warn is only ~1.55:1 on the dark themes.
  good: "color-mix(in srgb, var(--pos) 78%, #000 22%)",
  decent: "color-mix(in srgb, var(--warn) 78%, #000 22%)",
  bad: "var(--neg)",
  na: "var(--ink-3)",
};
// In-segment ink follows the fill's lightness, as RATING_META's badges do.
// On the dark themes the pos/warn/neg fills are light, and white read at
// 2.5–2.75:1 even darkened; the background ink reads at 7:1+. Frost/Paper
// fills are dark, so white stays there (`text-on-fill`). N/A's grey takes
// `text-on-fill-muted`, which flips per theme (globals.css).
const ON_LIGHT_FILL =
  "text-on-fill [text-shadow:0_1px_1.5px_rgb(0_0_0/0.4)] dark:[text-shadow:none]";
const INK: Record<Rating, string> = {
  good: ON_LIGHT_FILL,
  decent: ON_LIGHT_FILL,
  bad: ON_LIGHT_FILL,
  na: "text-on-fill-muted",
};
const LABEL: Record<Rating, string> = {
  good: "Good",
  decent: "Decent",
  bad: "Bad",
  na: "N/A",
};

export interface RatingRow {
  rating: Rating;
  key: string;
  spend: number;
}

interface SeriesItem {
  key: string;
  label: string;
  /** The row's own page (a campaign, an ad set) — a platform has none. */
  href?: string;
}

// Only label a segment when it's wide enough to fit "NN%" without clipping;
// smaller slivers stay color-only (the tooltip still has the exact figure).
const LABEL_MIN_FRAC = 0.1;

/**
 * Spend by rating as 100%-stacked bars: a row per platform (or campaign when
 * pinned), each split by Good / Decent / Bad / N/A with the percentage written
 * inside each segment. An emphasized "Overall" row on top shows the blended
 * split. Label sits left of the bar so many rows (campaign view) stay compact.
 */
export function RatingMixBars({
  rows,
  series,
  overallLabel,
  dimension,
  dimensionLabel,
  breakoutNoun = "ad set",
}: {
  /** The range's spend per (Rate, key) — each creative's Rate over the same
   *  dates, once it had its fair test there. */
  rows: RatingRow[];
  series: SeriesItem[];
  overallLabel: string;
  dimension: "platform" | "campaign";
  dimensionLabel?: string;
  /** What the pinned-platform breakout is by: "campaign" or "ad set". */
  breakoutNoun?: string;
}) {

  const present = RATING_VALUES.filter((r) =>
    rows.some((row) => row.rating === r && row.spend > 0),
  );

  const sumByRating = (predicate: (row: RatingRow) => boolean) => {
    const m = new Map<Rating, number>();
    let total = 0;
    for (const row of rows) {
      if (!predicate(row)) continue;
      m.set(row.rating, (m.get(row.rating) ?? 0) + row.spend);
      total += row.spend;
    }
    return { m, total };
  };

  const overall = sumByRating(() => true);
  const rowData = series
    .map((s) => ({ ...s, ...sumByRating((row) => row.key === s.key) }))
    .filter((r) => r.total > 0);

  const bar = (m: Map<Rating, number>, total: number, tall: boolean) => (
    <div
      className={`flex ${tall ? "h-8" : "h-7"} w-full rounded-lg overflow-hidden bg-surface-2`}
    >
      {present.map((r) => {
        const frac = total > 0 ? (m.get(r) ?? 0) / total : 0;
        if (frac <= 0) return null;
        const p = Math.round(frac * 100);
        return (
          <span
            key={r}
            title={`${LABEL[r]}: ${p}%`}
            className={`flex items-center justify-center overflow-hidden text-[11px] font-semibold tabular-nums leading-none ${INK[r]}`}
            style={{
              width: `${frac * 100}%`,
              background: COLOR[r],
            }}
          >
            {frac >= LABEL_MIN_FRAC ? `${p}%` : ""}
          </span>
        );
      })}
    </div>
  );

  const row = (
    label: string,
    m: Map<Rating, number>,
    total: number,
    tall: boolean,
    href?: string,
    platform?: string,
  ) => (
    <div className="flex items-center gap-2.5">
      {href ? (
        <Link
          href={href}
          className="w-24 shrink-0 truncate text-xs text-ink-2 no-underline transition-colors hover:text-ink"
          title={label}
          dir="auto"
        >
          {label}
        </Link>
      ) : (
        <span
          className={`w-24 shrink-0 truncate text-xs ${tall ? "font-semibold text-ink" : "text-ink-2"}`}
          title={label}
        >
          {platform && <PlatformLogo platform={platform} className="mr-1.5" />}
          {label}
        </span>
      )}
      <div className="flex-1">{bar(m, total, tall)}</div>
    </div>
  );

  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
        <div className="flex items-baseline gap-2 min-w-0">
          <CardTitle className="text-sm whitespace-nowrap">Spend by rating</CardTitle>
          {dimension === "campaign" && (
            <span className="text-[11px] text-ink-3 font-normal truncate">
              by {breakoutNoun}{dimensionLabel ? ` · ${dimensionLabel}` : ""}
            </span>
          )}
        </div>
        <InfoTip label="How creatives are rated" className="shrink-0">
          {`Spend in these dates, by each creative's Rate in the same dates. A creative is rated once it spent the minimum there, on at least ${MIN_SPEND_DAYS} days.`}
        </InfoTip>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col gap-3">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {present.map((r) => (
            <span
              key={r}
              className="inline-flex items-center gap-1.5 text-[11px] text-ink-3"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: COLOR[r] }}
              />
              {LABEL[r]}
            </span>
          ))}
        </div>

        {overall.total <= 0 ? (
          <div className="flex-1 flex items-center justify-center text-ink-3 text-sm">
            No spend in this window.
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-center gap-2.5">
            {row(overallLabel, overall.m, overall.total, true)}
            {rowData.map((r) => (
              <div key={r.key}>{row(r.label, r.m, r.total, false, r.href, dimension === "platform" ? r.key : undefined)}</div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
