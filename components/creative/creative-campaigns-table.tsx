"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/brand-nav";
import { useNavTransition } from "@/lib/nav-progress";
import { withDateRange } from "@/lib/url";
import { adSetPath, campaignPath } from "@/lib/campaign";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { PLATFORM_LABEL } from "@/lib/palette";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { int, pct, roas, usd } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CampaignMixRow, MixPeriod, PlatformMixRow } from "@/db/queries/performance";
import { periodLabel, type PeriodBreakdown } from "@/lib/row-breakdown";
import { funnelTotals, type FunnelTotalsResult } from "@/lib/funnel-totals";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { EmptyState } from "@/components/ui/empty-state";
import { TotalLabel } from "@/components/ui/total-label";

type Mode = "campaign" | "platform";

interface Props {
  /** The section's heading, with the row count beside it. */
  title?: string;
  /** Controls beside the "By ad set / By platform" switch. */
  toolbar?: React.ReactNode;
  /** One row per (platform, campaign) this creative ran in. */
  campaigns: CampaignMixRow[];
  /** One row per platform (same metrics aggregated). */
  platforms: PlatformMixRow[];
  /** What the page is about, for the empty state ("this landing page"). */
  subject?: string;
  /**
   * "Break down by" (2026-12, list 18.17 — the creative page only): the
   * split, the open ad set (`?open=` = its id) and that ad set's periods.
   */
  split?: { by: PeriodBreakdown; open: string | null; periods: MixPeriod[] };
}

type Totals = FunnelTotalsResult;

/** Weighted totals from component sums — never averages the per-row ratios
 *  (CLAUDE.md aggregation rule), through the SHARED helper so the null rule is
 *  the same one the /funnel table uses: a platform that never reported LP
 *  views (google, on the system creative's page) contributes to neither side
 *  of VOC/CvR, and those render "—" rather than a fabricated 0%. Both modes'
 *  rows sum to the same creative total, so one computation drives both footers
 *  → the totals always match. */
function weightedTotals(rows: PlatformMixRow[]): Totals {
  return funnelTotals(
    rows.map((r) => ({
      spend: r.spend,
      impressions: r.impressions,
      clicks: r.clicks,
      conversions: r.conversions ?? 0,
      conversionValue: r.conversionValue,
      landingPageViews: r.landingPageViews,
    })),
  );
}

/** The metric columns, shared by both modes. Generic over the row type so a
 *  CampaignMixRow or a PlatformMixRow both satisfy it.
 *
 *  The last three are the RAW COUNTS the rates are built from — the query has
 *  always returned them, so the table offers them (hidden until asked for),
 *  which is what makes a "—" rate explainable: VOC is blank because nobody
 *  reported LP views, not because it was zero. */
function metricColumns<T extends PlatformMixRow>(totals: Totals): DataColumn<T>[] {
  return [
    {
      key: "spend",
      label: METRIC_LABEL.spend,
      align: "right",
      sortable: true,
      defaultSortDir: "desc",
      render: (r) => <span className="text-ink">{usd(r.spend)}</span>,
      sortValue: (r) => r.spend,
      total: () => <span className="text-ink">{usd(totals.spend)}</span>,
    },
    {
      key: "conversions",
      label: METRIC_LABEL.conversions,
      align: "right",
      sortable: true,
      render: (r) => int(r.conversions),
      sortValue: (r) => r.conversions,
      total: () => int(totals.conversions),
    },
    {
      key: "conversionValue",
      label: METRIC_LABEL.revenue,
      align: "right",
      sortable: true,
      render: (r) => usd(r.conversionValue),
      sortValue: (r) => r.conversionValue,
      total: () => usd(totals.conversionValue),
    },
    {
      key: "cpa",
      label: METRIC_LABEL.cpa,
      align: "right",
      sortable: true,
      render: (r) => usd(r.cpa),
      sortValue: (r) => r.cpa,
      total: () => usd(totals.cpa),
    },
    {
      key: "roas",
      label: METRIC_LABEL.roas,
      align: "right",
      sortable: true,
      render: (r) => <span className="text-ink">{roas(r.roas)}</span>,
      sortValue: (r) => r.roas,
      total: () => <span className="text-ink">{roas(totals.roas)}</span>,
    },
    {
      key: "cpm",
      label: METRIC_LABEL.cpm,
      align: "right",
      sortable: true,
      render: (r) => usd(r.cpm),
      sortValue: (r) => r.cpm,
      total: () => usd(totals.cpm),
    },
    {
      key: "ctr",
      label: METRIC_LABEL.ctr,
      align: "right",
      sortable: true,
      render: (r) => pct(r.ctr),
      sortValue: (r) => r.ctr,
      total: () => pct(totals.ctr),
    },
    {
      key: "voc",
      label: METRIC_LABEL.voc,
      align: "right",
      sortable: true,
      render: (r) => pct(r.voc),
      sortValue: (r) => r.voc,
      total: () => pct(totals.voc),
    },
    {
      key: "cvr",
      label: METRIC_LABEL.cvr,
      align: "right",
      sortable: true,
      render: (r) => pct(r.cvr),
      sortValue: (r) => r.cvr,
      total: () => pct(totals.cvr),
    },
    // ── Offered, hidden by default: the raw counts behind the rates ──
    {
      key: "impressions",
      label: METRIC_LABEL.impressions,
      align: "right",
      sortable: true,
      render: (r) => <span className="text-ink-2">{int(r.impressions)}</span>,
      sortValue: (r) => r.impressions,
      total: () => <span>{int(totals.impressions)}</span>,
    },
    {
      key: "clicks",
      label: "Clicks",
      align: "right",
      sortable: true,
      render: (r) => <span className="text-ink-2">{int(r.clicks)}</span>,
      sortValue: (r) => r.clicks,
      total: () => <span>{int(totals.clicks)}</span>,
    },
    {
      key: "landingPageViews",
      label: "LP views",
      align: "right",
      sortable: true,
      // NULL means "this platform never reported it" — never 0 (the google
      // rule). The dash is the honest answer and sorts last either way.
      render: (r) =>
        r.landingPageViews === null ? (
          <span className="text-ink-3">—</span>
        ) : (
          <span className="text-ink-2">{int(r.landingPageViews)}</span>
        ),
      sortValue: (r) => r.landingPageViews,
      total: () =>
        totals.landingPageViews === null ? (
          <span className="text-ink-3">—</span>
        ) : (
          <span>{int(totals.landingPageViews)}</span>
        ),
    },
  ];
}

/** Hidden until opted in — the catalog grew, the default view did not.
 *  `objective` exists in the By-campaign mode only (a platform row spans
 *  several campaigns, so it has no one objective). */
const DEFAULT_HIDDEN = ["impressions", "clicks", "landingPageViews", "objective"];

/**
 * This creative's performance, one row per campaign it ran in (default) or per
 * platform (toggle) — on the shared DataTable. Campaign rows click through to
 * the campaign detail; totals are weighted from sums and identical in both
 * modes. Sort/mode are local (a detail table, per CLAUDE.md).
 */
export function CreativeCampaignsTable({ campaigns, platforms, subject = "creative", split, title = "Where it runs", toolbar }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startNav] = useNavTransition();
  const [mode, setMode] = useState<Mode>("campaign");
  const [sort, setSort] = useState("spend");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const totals = useMemo(() => weightedTotals(campaigns), [campaigns]);
  // The campaign's page, carrying this page's range. A real link on the
  // identity cell (keyboard, new tab — R-008) and the whole-row click target.
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const campaignHref = useMemo(
    () => (campaign: string) =>
      withDateRange(adSetPath(campaign), from, to),
    [from, to],
  );

  const campaignColumns = useMemo<DataColumn<CampaignMixRow>[]>(
    () => [
      {
        key: "campaign",
        label: "Ad set",
        align: "left",
        pinned: true,
        sortable: true,
        defaultSortDir: "asc",
        sortValue: (r) => r.campaign,
        csv: (r) => r.campaign,
        href: (r) => campaignHref(r.campaign),
        render: (r) => (
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <PlatformLogo platform={r.platform} />
            <span className="shrink-0 text-xs text-ink-2">
              {PLATFORM_LABEL[r.platform]}
            </span>
            <span
              // Phone-only tightening: the cell also carries the dot and the
              // platform eyebrow, and a pinned cell wider than the frame stops
              // pinning. Desktop keeps the full 18rem.
              className="block max-w-[7rem] truncate text-ink sm:max-w-[18rem]"
              title={r.campaign}
            >
              {r.campaign}
            </span>
          </span>
        ),
        total: () => <TotalLabel className="text-ink-3" />,
      },
      // The way UP (2026-11): the campaign this ad set sits under, a link to
      // its page. By-ad-set mode only — a platform row spans several.
      {
        key: "parentCampaign",
        label: "Campaign",
        align: "left",
        sortable: true,
        defaultSortDir: "asc",
        sortValue: (r) => r.parentCampaign,
        csv: (r) => r.parentCampaign,
        href: (r) => withDateRange(campaignPath(r.network, r.parentCampaign), from, to),
        render: (r) => (
          <span
            className="block max-w-[9rem] truncate text-ink-2 sm:max-w-[16rem]"
            title={r.parentCampaign}
            dir="auto"
          >
            {r.parentCampaign}
          </span>
        ),
      },
      // ── Offered, hidden by default: the ad set's own objective, a column
      // of the row the query already groups by. By-ad-set mode only. ──
      {
        key: "objective",
        label: "Objective",
        align: "left",
        sortable: true,
        defaultSortDir: "asc",
        sortValue: (r) => r.objective,
        csv: (r) => r.objective,
        render: (r) => <span className="whitespace-nowrap text-ink-2">{r.objective}</span>,
      },
      ...metricColumns<CampaignMixRow>(totals),
    ],
    [totals, campaignHref, from, to],
  );

  const platformColumns = useMemo<DataColumn<PlatformMixRow>[]>(
    () => [
      {
        key: "platform",
        label: "Platform",
        align: "left",
        pinned: true,
        sortable: true,
        defaultSortDir: "asc",
        sortValue: (r) => PLATFORM_LABEL[r.platform],
        csv: (r) => PLATFORM_LABEL[r.platform],
        render: (r) => (
          <span className="inline-flex items-center gap-2">
            <PlatformLogo platform={r.platform} />
            <span className="whitespace-nowrap text-ink">
              {PLATFORM_LABEL[r.platform]}
            </span>
          </span>
        ),
        total: () => <TotalLabel className="text-ink-3" />,
      },
      ...metricColumns<PlatformMixRow>(totals),
    ],
    [totals],
  );

  // Switching mode: the pinned key of one mode ("campaign"/"platform") doesn't
  // exist in the other — nor does the campaign-only "objective" — so fall back
  // to the default sort when it would dangle.
  const switchMode = (next: Mode) => {
    setMode(next);
    if (
      (next === "platform" && (sort === "campaign" || sort === "objective")) ||
      (next === "campaign" && sort === "platform")
    ) {
      setSort("spend");
      setDir("desc");
    }
  };

  const onSort = (key: string, d: "asc" | "desc") => {
    setSort(key);
    setDir(d);
  };

  /**
   * ONE key for both modes. Only the PINNED identity column differs
   * ("campaign" vs "platform") and a pinned column is never hidden or
   * reordered, so the two modes offer the same metric columns — remembering
   * them twice would mean hiding CPA in one mode and finding it back in the
   * other. The one mode-specific offer, `objective`, is simply absent from the
   * By-platform config, as the pinned "campaign" column is.
   */
  const columnKeys = campaignColumns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.CREATIVE_CAMPAIGNS,
    hideable: columnKeys,
    defaults: columnKeys,
    defaultHidden: DEFAULT_HIDDEN,
  });

  const empty = (
    <EmptyState title={`No ad set activity for this ${subject}.`} kind="range" />
  );

  if (platforms.length === 0) return empty;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h3 className="flex flex-wrap items-baseline gap-x-2 text-base font-bold tracking-tight text-ink">
          {title}
          <span className="text-xs font-normal tabular-nums text-ink-2">
            {mode === "campaign"
              ? `${campaigns.length} ad set${campaigns.length === 1 ? "" : "s"}`
              : `${platforms.length} platform${platforms.length === 1 ? "" : "s"}`}
          </span>
        </h3>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {toolbar}
          <SegmentedControl
            ariaLabel="List by ad set or by platform"
            value={mode}
            onChange={switchMode}
            options={[
              { value: "campaign", label: "By ad set" },
              { value: "platform", label: "By platform" },
            ]}
          />
        </div>
      </div>

      {mode === "campaign" ? (
        <DataTable
          columns={campaignColumns}
          rows={campaigns}
          rowKey={(r) => r.campaignId}
          expansion={
            split
              ? {
                  canOpen: () => true,
                  openKey: split.open,
                  noun: `${split.by}s`,
                  labelOf: (r) => r.campaign,
                  rows: (r) =>
                    r.campaignId === split.open
                      ? split.periods.map((p) => ({
                          ...r,
                          ...p,
                          campaignId: `${r.campaignId}:${p.key}`,
                          campaign: periodLabel(split.by, p.key),
                        }))
                      : undefined,
                }
              : undefined
          }
          sort={sort}
          dir={dir}
          onSort={onSort}
          {...cols.tableProps}
          onRowClick={(r) => startNav(() => router.push(campaignHref(r.campaign)))}
          showTotals
          csvFileName="creative-ad-sets"
          empty={empty}
        />
      ) : (
        <DataTable
          columns={platformColumns}
          rows={platforms}
          rowKey={(r) => r.platform}
          sort={sort}
          dir={dir}
          onSort={onSort}
          {...cols.tableProps}
          showTotals
          csvFileName="creative-platforms"
          empty={empty}
        />
      )}
    </div>
  );
}
