"use client";

import { TrendLines, type TrendSeries } from "@/components/store/attribution/trend-lines";
import { intCompact, monthDay, sar0, usd0 } from "@/lib/format";
import type { HomeDay } from "@/lib/home";
import { seriesColor } from "@/lib/palette";

/**
 * Ad spend and store revenue, day by day (list 6.8). ONE axis, in SAR, so the
 * two lines can be read against each other; the tooltip keeps the dollars. A
 * day that isn't in yet breaks the line, never a zero.
 */
export function HomeChart({
  days,
  rate,
  spend,
  revenue,
  today,
}: {
  days: HomeDay[];
  rate: number;
  spend: boolean;
  revenue: boolean;
  today: string;
}) {
  const inSar = revenue;
  const fmt = inSar ? sar0 : usd0;
  const series: TrendSeries[] = [
    ...(spend ? [{ key: "spend", label: "Ad spend", color: seriesColor(0) }] : []),
    ...(revenue ? [{ key: "revenue", label: "Store revenue", color: seriesColor(2) }] : []),
  ];
  const title = series.map((s, i) => (i === 0 ? s.label : s.label.toLowerCase())).join(" and ");
  return (
    <TrendLines
      title={inSar ? `${title} (SAR)` : title}
      summary={`${title}, day by day${inSar ? ", in SAR" : ""}.`}
      series={series}
      points={days.map((d) => ({
        key: d.day,
        label: monthDay(d.day),
        values: {
          spend: d.spendUsd === null ? null : inSar ? d.spendUsd * rate : d.spendUsd,
          revenue: d.revenueSar,
        },
        notes: {
          spend: [
            inSar && d.spendUsd !== null ? usd0(d.spendUsd) : null,
            d.uploaded < d.running ? (d.uploaded === 0 ? "not uploaded" : `${d.uploaded} of ${d.running} platforms`) : null,
          ]
            .filter(Boolean)
            .join(" · "),
          revenue: d.day === today && d.revenueSar !== null ? "so far" : "",
        },
      }))}
      format={fmt}
      axisFormat={intCompact}
      emptyText="Nothing in these dates yet"
    />
  );
}
