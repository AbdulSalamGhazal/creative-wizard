"use client";

import { Button } from "@/components/ui/button";
import { ArrowRight, Film, Image as ImageIcon, Layers, X } from "lucide-react";
import { MetricCard } from "@/components/overview/metric-card";
import { Explain, ExplainSign } from "@/components/explain/explain";
import { PlatformLogo, PlatformName } from "@/components/platform/platform-logo";
import { StatusDot } from "@/components/ui/status-dot";
import { PriorityStars } from "@/components/creative/priority-stars";
import { LaunchedTag } from "@/components/canvas/launched-tag";
import { RATE_COLOR } from "@/lib/palette";
import { STATUS_DOT, STATUS_LABEL } from "@/lib/creative-status";
import { CAMPAIGN_STATUS_DOT, CAMPAIGN_STATUS_LABEL } from "@/lib/campaign-status";
import { RATING_META } from "@/lib/rating";
import { int, longDate, monthDay, pct1, roas, usd, usd0 } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  canvasLevelNoun,
  type CanvasInspection,
  type CanvasLevel,
  type CanvasNode,
} from "@/lib/canvas";
import { isAdNetwork } from "@/lib/campaign";

/**
 * The CLICK INSPECTOR — a read-only panel floating over the canvas (its lower
 * half on a phone). It reads the graph the canvas draws (`inspectFor`): no query, no new
 * number. Non-modal on purpose: the canvas stays clickable, and a click on
 * another node — or on a pairing row here — moves the panel and the focus
 * together. Deliberately NOT importing @xyflow/react (one importer).
 */

const TYPE_ICON = { video: Film, image: ImageIcon, slides: Layers } as const;

function EntityMark({ node }: { node: CanvasNode }) {
  if (node.kind === "campaign") {
    // A campaign runs on a NETWORK (Meta), an ad set on one platform.
    return <PlatformLogo platform={(node.level === "campaign" && node.network) || node.platform} />;
  }
  const Icon = TYPE_ICON[node.type];
  return <Icon className="h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden />;
}

export function CanvasInspector({
  inspection,
  level,
  onInspect,
  onOpen,
  onClose,
  className,
}: {
  inspection: CanvasInspection;
  /** What the campaign side holds on this canvas — names a creative's pairings. */
  level: CanvasLevel;
  /** Inspect another entity (a pairing row) — moves focus + panel. */
  onInspect: (entityId: string) => void;
  /** The entity's own page (the brand-aware router lives in the caller). */
  onOpen: (node: CanvasNode) => void;
  /** Esc's twin: clears the focus and closes the panel. */
  onClose: () => void;
  className?: string;
}) {
  const { node, pairings, hiddenPairings } = inspection;
  const isCampaign = node.kind === "campaign";
  const sideLevel = level;
  const status = isCampaign
    ? { color: CAMPAIGN_STATUS_DOT[node.status], label: CAMPAIGN_STATUS_LABEL[node.status] }
    : { color: STATUS_DOT[node.status], label: STATUS_LABEL[node.status] };

  return (
    <aside
      role="region"
      aria-label={`${node.name} details`}
      className={cn("flex min-h-0 flex-col bg-surface text-xs", className)}
    >
      {/* Header */}
      <div className="flex items-start gap-2 border-b border-line px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-1.5">
            <EntityMark node={node} />
            <span
              className="truncate text-sm font-bold text-ink"
              dir="auto"
              title={node.name}
            >
              {node.name}
            </span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ink-2">
            <StatusDot color={status.color} label={status.label} />
            {isCampaign ? (
              <>
                {node.level === "campaign" && (
                  <span className="tabular-nums" title={node.objective || undefined}>
                    {node.network && isAdNetwork(node.network) && (
                      <>
                        <PlatformName platform={node.network} /> ·{" "}
                      </>
                    )}
                    {int(node.adSets)} ad set{node.adSets === 1 ? "" : "s"}
                  </span>
                )}
                <span className="tabular-nums">
                  <Explain
                    className="whitespace-nowrap"
                    k="ads.canvasLines"
                    value={`${node.liveChildren}/${node.totalChildren} live`}
                    steps={[
                      { label: "Creatives spending here now", value: int(node.liveChildren) },
                      { label: "Creatives that spent here in these dates", value: int(node.totalChildren) },
                    ]}
                  >
                    {node.liveChildren}/{node.totalChildren} live
                  </Explain>
                </span>
              </>
            ) : (
              node.priority !== null && <PriorityStars value={node.priority} />
            )}
            {node.launchedOn && (
              <span className="flex items-center gap-1">
                <LaunchedTag on={node.launchedOn} />
                <span className="tabular-nums">{monthDay(node.launchedOn)}</span>
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          title="Close (Esc)"
          className="-mr-1 rounded-md p-1 text-ink-3 hover:bg-surface-2 hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {/* Range figures — from the node's own sums. */}
        {/* One row of four on a phone (the overlay is the full canvas width,
            and two rows of headline-size figures pushed the pairings below
            the fold); two by two in the 316px desktop card. */}
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-2 sm:gap-2">
          <MetricCard variant="quiet" size="sm" hideBreakdown label="Spend" value={usd(node.spend)} />
          <MetricCard variant="quiet" size="sm" hideBreakdown label="ROAS" value={roas(inspection.roas)} />
          <MetricCard variant="quiet" size="sm" hideBreakdown label="Conversions" value={int(node.conversions)} />
          <MetricCard variant="quiet" size="sm" hideBreakdown label="CPA" value={usd(inspection.cpa)} />
        </div>

        {/* Pairings */}
        <p className="mb-1 mt-4 flex items-center gap-1.5 text-[13px] font-bold text-ink">
          <span>
            {isCampaign ? "Creatives" : sideLevel === "campaign" ? "Campaigns" : "Ad sets"} ·{" "}
            {int(pairings.length)}
          </span>
          {/* Each row's Rate dot is this pairing's own Rate. */}
          <ExplainSign k="ads.pairingRate" />
        </p>
        {pairings.length === 0 ? (
          <p className="py-2 text-ink-2">No spend in this range.</p>
        ) : (
          <ul className="divide-y divide-line">
            {pairings.map(({ other, edge, share }) => (
              <li key={edge.id}>
                <button
                  type="button"
                  onClick={() => onInspect(other.id)}
                  title={`Inspect ${other.name}`}
                  className="flex w-full items-start gap-2 rounded-sm py-2 text-left hover:bg-surface-2 focus-visible:bg-surface-2"
                >
                  <span className="mt-0.5">
                    <EntityMark node={other} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate",
                        edge.live ? "font-semibold text-ink" : "text-ink-2",
                      )}
                    >
                      {other.name}
                    </span>
                    <span className="block text-[11px] text-ink-2">
                      {/* A campaign's network — two may share the name. */}
                      {other.kind === "campaign" &&
                        other.level === "campaign" &&
                        other.network &&
                        isAdNetwork(other.network) && <><PlatformName platform={other.network} /> · </>}
                      {edge.live
                        ? "live"
                        : edge.lastSpendDay
                          ? `paused since ${longDate(edge.lastSpendDay)}`
                          : "paused"}
                      {share !== null && <> · {pct1(share)}</>}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block tabular-nums text-ink">{usd0(edge.spend)}</span>
                    <span
                      className="flex items-center justify-end gap-1 text-[11px] tabular-nums text-ink-2"
                      aria-label={`ROAS ${roas(edge.roas)}, rated ${RATING_META[edge.rate].label}`}
                    >
                      <span
                        className="inline-block h-1.5 w-1.5 rounded-full"
                        style={{ background: RATE_COLOR[edge.rate] }}
                        aria-hidden
                      />
                      {edge.rate === "na" ? "N/A" : roas(edge.roas)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {hiddenPairings !== 0 && (
          <p className="mt-2 text-[11px] text-ink-2">
            {hiddenPairings === "unknown"
              ? "The canvas is showing its top pairings only — this list may be partial."
              : `${int(hiddenPairings)} more hidden by the status filter or the size cap.`}
          </p>
        )}
      </div>

      <div className="border-t border-line px-3 py-2 sm:p-3">
        <Button size="sm" className="w-full" onClick={() => onOpen(node)}>
          Open {isCampaign ? canvasLevelNoun(node.level) : "creative"}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
    </aside>
  );
}
