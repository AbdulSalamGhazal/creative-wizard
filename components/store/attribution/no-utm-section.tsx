"use client";

import { useMemo } from "react";
import { Callout } from "@/components/ui/callout";
import { InfoTip } from "@/components/ui/info-tip";
import { MetricCard } from "@/components/overview/metric-card";
import type { RangeBucket } from "@/lib/budget";
import type { DateRangeValue } from "@/lib/date-presets";
import { int, monthDay, pct1, plural, signedPct } from "@/lib/format";
import { seriesColor } from "@/lib/palette";
import { dayCount, prevPeriod } from "@/lib/period";
import {
  APP_DROP,
  APP_DROP_GAP,
  NO_UTM_JUMP,
  appDrops,
  noUtmFigure,
  noUtmJumps,
  noUtmSeries,
  type NoUtmFigure,
} from "@/lib/store-attribution";
import type { UtmBucketDay } from "@/lib/store-utms";
import { CHANNEL_LABEL } from "@/store/channels";
import { TrendLines } from "./trend-lines";

const pct0 = (v: number) => `${Math.round(v * 100)}%`;
const of = (f: NoUtmFigure) => `${int(f.noUtm)} of ${int(f.orders)}`;
const week = (r: { from: string; to: string }) => `${monthDay(r.from)} – ${monthDay(r.to)}`;
/** Two shares apart, in points: "+9 points". */
const pointsApart = (a: number, b: number) => {
  const p = Math.round((a - b) * 1000) / 10;
  const n = Math.abs(p);
  return `${p > 0 ? "+" : p < 0 ? "−" : ""}${n} ${n === 1 ? "point" : "points"}`;
};

const WEBSITE = { key: "website", label: CHANNEL_LABEL.website, color: seriesColor(0) };
const APP = { key: "application", label: CHANNEL_LABEL.application, color: seriesColor(1) };

/**
 * Orders nothing explains (list 3.12, 3.13): their share, where it is going,
 * and the weeks it jumped — a broken link or a lost tag shows up here first.
 */
export function NoUtmSection({
  daily,
  range,
  buckets,
}: {
  /** With the history before the range — the change and the flags read it. */
  daily: readonly UtmBucketDay[];
  range: DateRangeValue;
  buckets: readonly RangeBucket[];
}) {
  const now = useMemo(() => noUtmFigure(daily, range), [daily, range]);
  const beforeRange = useMemo(() => prevPeriod(range.from, range.to), [range]);
  const before = useMemo(() => noUtmFigure(daily, beforeRange), [daily, beforeRange]);
  const jumps = useMemo(() => noUtmJumps(daily, range), [daily, range]);
  const points = useMemo(
    () =>
      noUtmSeries(daily, buckets).map((p) => ({
        key: p.key,
        label: p.label,
        values: { all: p.all.share },
        notes: { all: of(p.all) },
      })),
    [daily, buckets],
  );

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium text-ink">Orders without a UTM</h2>
          <InfoTip label="About orders without a UTM">
            A week is flagged when its share is {NO_UTM_JUMP * 100} points or more above the four weeks
            before it. Only full weeks, Sunday to Saturday, are checked.
          </InfoTip>
        </div>
        <p className="text-xs tabular-nums text-ink-2">
          <span className="text-ink">{pct1(now.share)}</span> · {of(now)}
          {now.share !== null && before.share !== null && (
            <span title={`${week(beforeRange)}: ${pct1(before.share)}`}>
              {" "}
              · {pointsApart(now.share, before.share)} vs the{" "}
              {plural(dayCount(range.from, range.to), "day")} before
            </span>
          )}
        </p>
      </div>
      {jumps.length > 0 && (
        <Callout tone="warn">
          <ul className="space-y-0.5">
            {jumps.map((j) => (
              <li key={j.from}>
                {week(j)}: {pct1(j.share)} without a UTM, against {pct1(j.before)} in the four weeks
                before.
              </li>
            ))}
          </ul>
        </Callout>
      )}
      <TrendLines
        title="Share of orders without a UTM"
        summary="The share of store orders without a UTM over time"
        series={[{ key: "all", label: "Without a UTM", color: "var(--brand)" }]}
        points={points}
        format={pct0}
        flagged={new Set(jumps.map((j) => j.from))}
        emptyText="No orders in this range."
      />
    </section>
  );
}

/**
 * The app beside the website (list 3.14–3.16): the app loses most of its UTMs,
 * so a drop in app orders is also a drop in what the ads can be seen to bring.
 */
export function ChannelSection({
  daily,
  range,
  buckets,
  onMappings,
}: {
  daily: readonly UtmBucketDay[];
  range: DateRangeValue;
  buckets: readonly RangeBucket[];
  /** Opens the Mappings panel; NULL when the viewer can't map. */
  onMappings: (() => void) | null;
}) {
  const app = useMemo(() => noUtmFigure(daily, range, "application"), [daily, range]);
  const website = useMemo(() => noUtmFigure(daily, range, "website"), [daily, range]);
  const drops = useMemo(() => appDrops(daily, range), [daily, range]);
  const series = useMemo(() => noUtmSeries(daily, buckets), [daily, buckets]);
  const all = useMemo(() => noUtmFigure(daily, range), [daily, range]);
  const unplaced = all.orders - app.orders - website.orders;
  const unplacedNote = unplaced > 0 && (
    <Callout tone="info">
      {plural(unplaced, "order")} from a channel not mapped to the app or the website.{" "}
      {onMappings ? (
        <button type="button" onClick={onMappings} className="underline hover:text-ink">
          Map channels
        </button>
      ) : (
        "Ask an admin to map it."
      )}
    </Callout>
  );
  const mapped = app.orders + website.orders > 0;

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-medium text-ink">App and website</h2>
        <InfoTip label="About app and website orders">
          {`A week is flagged when app orders fall ${APP_DROP * 100}% or more below their average of the four weeks before, and at least ${APP_DROP_GAP * 100} points more than website orders did.`}
        </InfoTip>
      </div>
      {unplacedNote}
      {drops.length > 0 && (
        <Callout tone="warn">
          <ul className="space-y-0.5">
            {drops.map((d) => (
              <li key={d.from}>
                {week(d)}: app orders {signedPct(d.app)}, website orders {signedPct(d.website)},
                against the four weeks before.
              </li>
            ))}
          </ul>
        </Callout>
      )}
      {mapped && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <MetricCard
              label="App without a UTM"
              value={pct1(app.share)}
              dot={APP.color}
              hideBreakdown
              caption={`${of(app)} orders`}
            />
            <MetricCard
              label="Website without a UTM"
              value={pct1(website.share)}
              dot={WEBSITE.color}
              hideBreakdown
              caption={`${of(website)} orders`}
            />
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <TrendLines
              title="Orders"
              summary="App and website orders over time"
              series={[WEBSITE, APP]}
              points={series.map((p) => ({
                key: p.key,
                label: p.label,
                values: { website: p.website.orders, application: p.application.orders },
              }))}
              format={int}
              emptyText="No orders in this range."
            />
            <TrendLines
              title="Share without a UTM"
              summary="The share of app and website orders without a UTM over time"
              series={[WEBSITE, APP]}
              points={series.map((p) => ({
                key: p.key,
                label: p.label,
                values: { website: p.website.share, application: p.application.share },
                notes: { website: of(p.website), application: of(p.application) },
              }))}
              format={pct0}
              emptyText="No orders in this range."
            />
          </div>
        </>
      )}
    </section>
  );
}
