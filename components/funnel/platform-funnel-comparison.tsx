"use client";

import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { DataTable, compareSortValues, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { EmptyState } from "@/components/ui/empty-state";
import { TABLE_KEYS } from "@/lib/table-columns";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { PLATFORM_LABEL } from "@/lib/palette";
import { int, plural, ratePct, roas, usd, usd0 } from "@/lib/format";
import { FUNNEL_RATE_LABEL, type FunnelRateKey, type FunnelStageKey } from "@/lib/funnel-drop";
import { stepCounts, type FunnelSum } from "@/lib/funnel-days";
import type { StepPairs } from "@/lib/funnel-totals";
import { ComparedCell } from "@/components/funnel/compared-cell";
import { TotalLabel } from "@/components/ui/total-label";
import { cn } from "@/lib/utils";
import type { PlatformFunnelRow, PlatformCampaignRow } from "@/db/queries/funnel";
import type { BreakdownLevel } from "@/lib/breakdown-level";
import Link from "@/components/nav/link";
import { adSetPath, campaignPath, type AdNetwork } from "@/lib/campaign";
import { withDateRange } from "@/lib/url";

type Metrics = Omit<PlatformFunnelRow, "platform">;
type MetricKey = Exclude<keyof Metrics, keyof StepPairs>;
type Tone = "rate" | "up" | "down" | "flat";

interface Figure {
  key: MetricKey;
  label: string;
  fmt: (v: number | null) => string;
  tone: Tone;
}

/** A rate reads out as the two counts it divides. */
const RATE_PARTS: Record<FunnelRateKey, [out: FunnelStageKey, of: FunnelStageKey]> = {
  ctr: ["clicks", "impressions"],
  voc: ["landingPageViews", "clicks"],
  atcRate: ["addToCart", "landingPageViews"],
  apRate: ["addPayment", "addToCart"],
  purchaseRate: ["conversions", "addPayment"],
  cvr: ["conversions", "landingPageViews"],
};
const rate = (key: FunnelRateKey): Figure => ({
  key,
  label: FUNNEL_RATE_LABEL[key],
  fmt: ratePct,
  tone: "rate",
});

/** Every figure in display order. The counts behind the rates, revenue and
 *  CPC ride the same scan: offered, hidden by default (the catalog rule). */
const FIGURES: Figure[] = [
  { key: "spend", label: METRIC_LABEL.spend, fmt: usd0, tone: "flat" },
  { key: "cpm", label: METRIC_LABEL.cpm, fmt: usd, tone: "down" },
  rate("ctr"),
  rate("voc"),
  rate("atcRate"),
  rate("apRate"),
  rate("purchaseRate"),
  rate("cvr"),
  { key: "conversions", label: METRIC_LABEL.conversions, fmt: int, tone: "up" },
  { key: "cpa", label: METRIC_LABEL.cpa, fmt: usd, tone: "down" },
  { key: "roas", label: METRIC_LABEL.roas, fmt: roas, tone: "up" },
  { key: "conversionValue", label: METRIC_LABEL.revenue, fmt: usd, tone: "up" },
  { key: "cpc", label: METRIC_LABEL.cpc, fmt: usd, tone: "down" },
  { key: "impressions", label: METRIC_LABEL.impressions, fmt: int, tone: "up" },
  { key: "clicks", label: METRIC_LABEL.clicks, fmt: int, tone: "up" },
  { key: "landingPageViews", label: METRIC_LABEL.landingPageViews, fmt: int, tone: "up" },
  { key: "addToCart", label: METRIC_LABEL.addToCart, fmt: int, tone: "up" },
  { key: "addPayment", label: METRIC_LABEL.addPayment, fmt: int, tone: "up" },
];
/** What grows with the number of days; a rate or a cost does not. */
const COUNTS = new Set<MetricKey>([
  "spend", "conversions", "conversionValue", "impressions", "clicks",
  "landingPageViews", "addToCart", "addPayment",
]);
const DEFAULT_HIDDEN = [
  "impressions",
  "clicks",
  "landingPageViews",
  "addToCart",
  "addPayment",
  "conversionValue",
  "cpc",
  "objective",
];
const COLUMN_KEYS = ["objective", ...FIGURES.map((n) => n.key as string)];

const isRate = (k: MetricKey): k is FunnelRateKey => k in RATE_PARTS;
/** "3,201 of 26,735 · was 14.1%" on a rate's cell. */
function rateHint(key: MetricKey, now: Metrics | FunnelSum, before?: Metrics | FunnelSum | null) {
  if (!isRate(key)) return undefined;
  if (now[key] === null) return "Not reported";
  const [out, of] = RATE_PARTS[key];
  const was = before?.[key] ?? null;
  // Only the records that carry both sides, as the rate itself counts them.
  const n = stepCounts(now, of, out);
  return `${int(n.wentOn)} of ${int(n.arrived)}${was === null ? "" : ` · was ${ratePct(was)}`}`;
}

/** One table row: a platform, or (while it is expanded) one of its campaigns. */
type Row =
  | ({
      kind: "platform";
      key: string;
      platform: PlatformFunnelRow["platform"];
      campaigns: number;
      before: Metrics | null;
    } & Metrics)
  | ({
      kind: "campaign";
      key: string;
      platform: PlatformFunnelRow["platform"];
      campaign: string;
      objective: PlatformCampaignRow["objective"];
      objectives?: PlatformCampaignRow["objectives"];
      network?: AdNetwork;
      before: Metrics | null;
    } & Metrics)
  | { kind: "none"; key: string; platform: PlatformFunnelRow["platform"] };

const metricOf = (r: Row, k: MetricKey): number | null =>
  r.kind === "none" ? null : (r[k] as number | null);

const campaignKey = (c: PlatformCampaignRow) => `${c.platform}::${c.campaign}`;

/**
 * Platforms side by side across the funnel, on the shared `DataTable`. Under
 * each figure, its change against the page's compared dates; the step that
 * fell the most is the tinted column. A platform's chevron opens its campaigns
 * in place; the WRAPPER owns the sort (no column carries a `sortValue`) so a
 * platform's campaigns stay under it, sorted the same way.
 *
 * An opened row LINKS to its own page (2026-11) — the campaign's, or the ad
 * set's — carrying the range. And the CSV keeps the two things the first
 * column shows APART: "Platform" is the platform on every line, and the
 * campaign / ad-set name has its own column (blank on a platform's own line).
 */
export function PlatformFunnelComparison({
  heading,
  platforms,
  campaigns,
  before = null,
  total,
  totalBefore,
  fell,
  perDay = 1,
  level = "adset",
  from,
  to,
}: {
  /** The title row inside the table's card. */
  heading?: React.ReactNode;
  platforms: PlatformFunnelRow[];
  campaigns: PlatformCampaignRow[];
  /** The same rows over the compared dates; NULL when nothing is compared. */
  before?: { platforms: PlatformFunnelRow[]; campaigns: PlatformCampaignRow[] } | null;
  /** The page's own totals, so the last line is the funnel above it. */
  total: FunnelSum;
  totalBefore: FunnelSum | null;
  /** The rate of the step that fell the most. */
  fell: FunnelRateKey | null;
  /** Counts from before × this: the two sides hold a different number of days,
   *  so their counts are compared per day. */
  perDay?: number;
  /** What a platform expands into (2026-11): its campaigns, or its ad sets. */
  level?: BreakdownLevel;
  /** The range the table ran — carried into each row's link (R-015). */
  from?: string;
  to?: string;
}) {
  const noun = level === "campaign" ? "campaign" : "ad set";
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.FUNNEL_PLATFORMS,
    hideable: COLUMN_KEYS,
    defaults: COLUMN_KEYS,
    defaultHidden: DEFAULT_HIDDEN,
  });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<string>("spend");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const campaignsByPlatform = useMemo(() => {
    const m = new Map<string, PlatformCampaignRow[]>();
    for (const c of campaigns) {
      const list = m.get(c.platform) ?? [];
      list.push(c);
      m.set(c.platform, list);
    }
    return m;
  }, [campaigns]);

  const earlier = useMemo(
    () => ({
      platforms: new Map(before?.platforms.map((r) => [r.platform, r])),
      campaigns: new Map(before?.campaigns.map((r) => [campaignKey(r), r])),
    }),
    [before],
  );

  const toggle = (platform: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(platform)) next.delete(platform);
      else next.add(platform);
      return next;
    });

  // Sort platforms; each expanded platform's campaigns follow it, sorted alike.
  const rows = useMemo<Row[]>(() => {
    const value = (r: Row) =>
      sortKey === "platform"
        ? r.kind === "campaign"
          ? r.campaign.toLowerCase()
          : PLATFORM_LABEL[r.platform]
        : sortKey === "objective"
          ? r.kind === "campaign"
            ? r.objective
            : null
          : metricOf(r, sortKey as MetricKey);
    const byKey = (a: Row, b: Row) => compareSortValues(value(a), value(b), dir);
    const out: Row[] = [];
    const parents: Row[] = platforms.map((p) => ({
      kind: "platform",
      key: p.platform,
      campaigns: campaignsByPlatform.get(p.platform)?.length ?? 0,
      before: earlier.platforms.get(p.platform) ?? null,
      ...p,
    }));
    for (const parent of [...parents].sort(byKey)) {
      out.push(parent);
      if (!expanded.has(parent.platform)) continue;
      const camps = campaignsByPlatform.get(parent.platform) ?? [];
      if (camps.length === 0) {
        out.push({ kind: "none", key: `${parent.platform}::none`, platform: parent.platform });
        continue;
      }
      const children: Row[] = camps.map((c) => ({
        kind: "campaign",
        key: campaignKey(c),
        before: earlier.campaigns.get(campaignKey(c)) ?? null,
        ...c,
      }));
      out.push(...children.sort(byKey));
    }
    return out;
  }, [platforms, campaignsByPlatform, earlier, expanded, sortKey, dir]);

  const columns = useMemo<DataColumn<Row>[]>(() => {
    const identity: DataColumn<Row> = {
      key: "platform",
      label: "Platform",
      pinned: true,
      sortable: true,
      defaultSortDir: "asc",
      csvColumns: [
        { label: "Platform", value: (r) => (r.kind === "none" ? "" : PLATFORM_LABEL[r.platform]) },
        {
          label: level === "campaign" ? "Campaign" : "Ad set",
          value: (r) => (r.kind === "campaign" ? r.campaign : ""),
        },
      ],
      total: () => <TotalLabel className="text-ink" />,
      render: (r) => {
        if (r.kind === "none")
          return <span className="pl-7 text-[11px] text-ink-3">No {noun}s in this window.</span>;
        if (r.kind === "campaign")
          return (
            // Its own page, on this range: a campaign's address is its
            // network + name, an ad set's its stored name.
            <Link
              prefetch="intent"
              href={withDateRange(
                r.network ? campaignPath(r.network, r.campaign) : adSetPath(r.campaign),
                from,
                to,
              )}
              className="block max-w-[10rem] truncate pl-7 text-xs text-ink-2 no-underline transition-colors hover:text-ink sm:max-w-[22rem]"
              title={r.campaign}
            >
              {r.campaign}
            </Link>
          );
        const isOpen = expanded.has(r.platform);
        return (
          <button
            type="button"
            onClick={() => toggle(r.platform)}
            aria-expanded={isOpen}
            aria-label={`${isOpen ? "Collapse" : "Expand"} ${PLATFORM_LABEL[r.platform]} ${noun}s`}
            className="inline-flex items-center gap-2 whitespace-nowrap text-ink transition-colors hover:text-brand"
          >
            <ChevronRight
              className={cn("h-3.5 w-3.5 text-ink-3 transition-transform", isOpen && "rotate-90")}
            />
            <PlatformLogo platform={r.platform} />
            <span>{PLATFORM_LABEL[r.platform]}</span>
            <span className="text-xs text-ink-2" title={plural(r.campaigns, noun)}>
              {int(r.campaigns)}
            </span>
          </button>
        );
      },
    };
    // A CAMPAIGN's objective; a platform row has none (it spans many).
    const objective: DataColumn<Row> = {
      key: "objective",
      label: "Objective",
      sortable: true,
      defaultSortDir: "asc",
      csv: (r) => (r.kind === "campaign" ? (r.objectives ?? [r.objective]).join(" · ") : null),
      render: (r) =>
        r.kind === "campaign" ? (
          <span className="whitespace-nowrap text-xs text-ink-2">
            {(r.objectives ?? [r.objective]).join(" · ")}
          </span>
        ) : null,
    };
    const compared = before !== null;
    const figures = FIGURES.map((n): DataColumn<Row> => {
      const scale = COUNTS.has(n.key) ? perDay : 1;
      const was = (v: number | null | undefined) => (v == null ? v : v * scale);
      return {
        key: n.key,
        label: n.label,
        align: "right",
        sortable: true,
        marked: n.key === fell,
        csv: (r) => metricOf(r, n.key),
        render: (r) =>
          r.kind === "none" ? null : (
            <ComparedCell
              now={r[n.key]}
              before={was(r.before?.[n.key])}
              compared={compared}
              fmt={n.fmt}
              tone={n.tone}
              marked={n.key === fell}
              hint={rateHint(n.key, r, r.before)}
              className={r.kind === "campaign" ? "text-xs text-ink-2" : "text-ink"}
            />
          ),
        total: () => (
          <ComparedCell
            now={total[n.key]}
            before={was(totalBefore?.[n.key])}
            compared={compared}
            fmt={n.fmt}
            tone={n.tone}
            marked={n.key === fell}
            hint={rateHint(n.key, total, totalBefore)}
          />
        ),
      };
    });
    return [identity, objective, ...figures];
  }, [expanded, before, total, totalBefore, fell, perDay, noun, level, from, to]);

  return (
    <DataTable
      heading={heading}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.key}
      sort={sortKey}
      dir={dir}
      {...cols.tableProps}
      onSort={(key, d) => {
        setSortKey(key);
        setDir(d);
      }}
      rowClassName={(r) => (r.kind === "platform" ? "" : "bg-surface-2/25")}
      showTotals
      csvFileName="funnel-platforms"
      minWidthClass="min-w-[1040px]"
      empty={<EmptyState title="No platform activity in this window." kind="filtered" />}
    />
  );
}
