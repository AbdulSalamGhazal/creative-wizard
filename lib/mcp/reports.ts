import { REPORT_BLOCK_LABEL, periodIsFixed, periodLabel, type ReportSnapshot } from "@/lib/reports";
import type { ReportSummary, ReportVersionSummary } from "@/db/queries/reports";

/**
 * What the MCP says about reports (docs/decisions/reports.md): the list, and
 * one report or saved version with the numbers each block printed. Money
 * stays in each block's own unit — the report's currency choice is a display
 * setting, stated beside the rate, never applied here.
 */

export function reportListPayload(reports: readonly ReportSummary[]): Record<string, unknown> {
  return {
    reports: reports.map((r) => ({
      id: r.id,
      name: r.name,
      period: periodLabel(r.period),
      refills: !periodIsFixed(r.period),
      blocks: r.blocks,
      saved_versions: r.versions,
      latest_version: r.latestVersion
        ? { number: r.latestVersion.number, label: r.latestVersion.label, saved_at: r.latestVersion.createdAt }
        : null,
      live_public_links: r.liveLinks,
      changed_at: r.updatedAt,
      changed_by: r.updatedByName,
    })),
  };
}

const round = (v: number | null): number | null => (v === null ? null : Math.round(v * 10000) / 10000);

export function reportPayload(
  snapshot: ReportSnapshot,
  version: { number: number; label: string; saved_at: string } | null,
  versions: readonly ReportVersionSummary[],
): Record<string, unknown> {
  const { doc, results } = snapshot;
  return {
    name: snapshot.name,
    reading: version ? { saved_version: version } : "live",
    compared_with: results.prev,
    counts_excluded_records: doc.includeExcluded,
    shown_in: doc.currency === "page" ? "each block's own currency" : doc.currency,
    usd_to_sar_rate: results.rate,
    saved_versions: versions.map((v) => ({ number: v.number, label: v.label, saved_at: v.createdAt, dates: v.range })),
    blocks: doc.blocks.map((block) => {
      const head = { kind: block.kind, what: REPORT_BLOCK_LABEL[block.kind], heading: block.title || null };
      const scope =
        "platforms" in block
          ? { platforms: block.platforms.length ? block.platforms : "all", products: block.productIds.length || "all" }
          : {};
      const result = results.blocks[block.id];
      if (result?.kind === "withheld") return { ...head, withheld: `${result.page} is closed to you.` };
      if (result?.kind === "hidden") return { ...head, withheld: "Hidden." };
      if (block.kind === "text" || block.kind === "insight") return { ...head, text: block.body };
      if (!result) return { ...head, missing: true };
      switch (result.kind) {
        case "figures":
          return {
            ...head,
            ...scope,
            figures: result.figures.map((f) => ({ figure: f.key, value: round(f.value), before: round(f.previous) })),
          };
        case "trend":
          return {
            ...head,
            ...scope,
            metric: result.metric,
            days: result.points.map((p) => ({ date: p.date, value: round(p.value), before: round(p.previous) })),
          };
        case "ranked":
          return {
            ...head,
            ...scope,
            ranked: "dimension" in block ? block.dimension : null,
            by: "metric" in block ? block.metric : null,
            rows: result.rows.map((r) => ({
              name: r.name,
              platform: r.platform,
              spend: round(r.spend),
              purchases: r.purchases,
              revenue: round(r.revenue),
              roas: round(r.roas),
              cost_per_purchase: round(r.cpa),
            })),
          };
        case "pace":
          return {
            ...head,
            month: result.month,
            planned: result.planned,
            spend_usd: result.spend,
            revenue_sar: result.revenue,
            roas: round(result.roas),
          };
        case "cml":
          return {
            ...head,
            live_pricing_setup: result.setup,
            withheld_because: result.withheld,
            cml_share: round(result.pct),
            planned_share: round(result.planPct),
            share_before: round(result.prevPct),
            cml_sar: round(result.sar),
            net_revenue_sar: round(result.netRevenueSar),
          };
        default:
          return head;
      }
    }),
  };
}
