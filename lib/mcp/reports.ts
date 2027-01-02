import {
  REPORT_BLOCK_LABEL,
  REPORT_COMPARE_LABEL,
  REPORT_FIGURE_META,
  REPORT_TABLE_ROWS_LABEL,
  figureSource,
  periodIsFixed,
  periodLabel,
  type FigureValue,
  type ReportSnapshot,
} from "@/lib/reports";
import type { ReportSummary, ReportVersionSummary } from "@/db/queries/reports";

/**
 * What the MCP says about reports (docs/decisions/reports.md): the list, and
 * one report or saved version with the numbers each block printed, and for
 * every catalogue number the page it came from. Money
 * stays in each number's own unit — the report's currency choice is a display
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

const round = (v: number | null | undefined): number | null => (v == null ? null : Math.round(v * 10000) / 10000);

const NO_NUMBER = {
  setup: "no live pricing setup",
  cost: "something sold has no cost in Store",
  products: "an order lists no products",
  ads: "the ads for these dates are not uploaded yet",
  filter: "this block is cut by platform or product, which only ad numbers follow",
  plan: "Budget has no plan for these dates",
} as const;

/** One catalogue number as a report printed it: what it is, its page and unit, and why it is missing when it is. */
function figurePayload(f: FigureValue): Record<string, unknown> {
  const meta = REPORT_FIGURE_META[f.key];
  const head = { figure: f.key, name: meta.label, from: figureSource(f.key).page };
  if (f.closed) return { ...head, withheld: `${f.closed} is closed to you.` };
  return {
    ...head,
    unit: meta.unit ?? (meta.format === "share" || meta.format === "signed" || meta.format === "pct" ? "share (0.25 = 25%)" : null),
    value: round(f.value),
    before: round(f.previous),
    ...(f.plan !== undefined ? { plan: round(f.plan) } : {}),
    ...(f.note ? { no_number_because: NO_NUMBER[f.note] } : {}),
  };
}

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
    comparison: REPORT_COMPARE_LABEL[doc.compare],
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
            figures: result.figures.map(figurePayload),
          };
        case "statement":
          return { ...head, lines: result.rows.map(figurePayload) };
        case "trend":
          return {
            ...head,
            ...scope,
            metric: result.metric,
            metric_from: figureSource(result.metric).page,
            ...(result.metric2 ? { second_metric: result.metric2, second_metric_from: figureSource(result.metric2).page } : {}),
            one_point_per: block.kind === "trend" ? (block.bucket ?? "day") : "day",
            ...(block.kind === "trend" && block.running ? { running_total: true } : {}),
            ...(result.series
              ? { split_by: block.kind === "trend" ? block.split : null, series: result.series.map((x) => x.label) }
              : {}),
            days: result.points.map((p) => ({
              date: p.date,
              ...(p.to ? { to: p.to } : {}),
              ...(result.series
                ? { by_series: Object.fromEntries(result.series.map((x) => [x.label, round(p.split?.[x.key])])) }
                : { value: round(p.value), before: round(p.previous) }),
              ...(result.metric2 ? { second: round(p.second) } : {}),
              ...(p.plan !== undefined ? { plan: round(p.plan) } : {}),
            })),
          };
        case "table": {
          // Row by row, as the table prints it; each column says the page its number comes from.
          const columns = result.columns.map((c) => {
            const meta = REPORT_FIGURE_META[c.figure];
            return {
              figure: c.figure,
              name: meta.label,
              from: figureSource(c.figure).page,
              ...(c.closed
                ? { withheld: `${c.closed} is closed to you.` }
                : {
                    unit:
                      meta.unit ??
                      (meta.format === "share" || meta.format === "signed" || meta.format === "pct" ? "share (0.25 = 25%)" : null),
                    ...(c.note ? { no_number_because: NO_NUMBER[c.note] } : {}),
                  }),
            };
          });
          const cells = (row: typeof result.rows[number]["cells"]) =>
            Object.fromEntries(
              result.columns.map((c, i) => {
                const cell = row[i];
                return [
                  c.figure,
                  c.closed || !cell
                    ? null
                    : {
                        value: round(cell.value),
                        ...(cell.previous !== undefined ? { before: round(cell.previous) } : {}),
                        ...(cell.plan !== undefined ? { plan: round(cell.plan) } : {}),
                      },
                ];
              }),
            );
          return {
            ...head,
            ...scope,
            one_row_per: block.kind === "table" ? REPORT_TABLE_ROWS_LABEL[block.rows].toLowerCase() : null,
            columns,
            rows: result.rows.map((r) => ({ row: r.label, ...cells(r.cells) })),
            ...(result.total ? { total: cells(result.total) } : {}),
            ...(result.more > 0 ? { rows_not_shown: result.more } : {}),
          };
        }
        case "ranked":
          return {
            ...head,
            ...scope,
            ranked: "dimension" in block ? block.dimension : null,
            by: "metric" in block ? block.metric : null,
            rows: result.rows.map((r) =>
              "dimension" in block && block.dimension === "sold"
                ? {
                    name: r.name,
                    from: "Pricing",
                    orders: r.orders ?? null,
                    net_revenue_sar: round(r.netRevenue),
                    // Absent on a link that hides CML.
                    ...(r.cml !== undefined ? { cml_sar: round(r.cml), cml_share: round(r.cmlPct) } : {}),
                  }
                : {
                    name: r.name,
                    platform: r.platform,
                    spend: round(r.spend),
                    purchases: r.purchases,
                    revenue: round(r.revenue),
                    roas: round(r.roas),
                    cost_per_purchase: round(r.cpa),
                  },
            ),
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
