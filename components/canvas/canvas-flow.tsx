"use client";

import { PlatformName } from "@/components/platform/platform-logo";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  type Edge,
  type NodeChange,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { CircleHelp, Film, Image as ImageIcon, Layers, RotateCcw, Search, X } from "lucide-react";
import { PriorityStars } from "@/components/creative/priority-stars";
import { PLATFORM_COLOR, RATE_COLOR, onFill } from "@/lib/palette";
import {
  MIN_SPEND_DAYS,
  RATING_META,
  RATING_VALUES,
  type Rating,
  type RatingRules,
} from "@/lib/rating";
import {
  CREATIVE_STATUSES,
  STATUS_DOT,
  STATUS_LABEL,
} from "@/lib/creative-status";
import {
  CAMPAIGN_STATUS_DOT,
  CAMPAIGN_STATUS_LABEL,
} from "@/lib/campaign-status";
import { int, longDate, pct1, roas, usd, usd0, usdCompact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { resetCanvasPositions, saveCanvasPositions } from "@/app/actions/canvas";
import {
  AngleHeaderView,
  ChipNodeView,
  ClusterFrameView,
  type ChipData,
} from "@/components/canvas/cluster-nodes";
import {
  ANGLE_HEADER_HEIGHT,
  ANGLE_HEADER_WIDTH,
  CANVAS_NODE_WIDTH,
  canvasBoxHeight,
  canvasLevelNoun,
  hasNumbersRow,
  withSavedPositions,
  type CanvasBoxField,
  type CanvasPositions,
  canvasNodeSizes,
  isAngleHeaderId,
  clusterBoxes,
  clusterColumnsFor,
  clusterFocus,
  clusterFrameId,
  clusterHeaderId,
  creativeSide,
  edgeWidth,
  focusFor,
  tripartiteBoxes,
  type CanvasBox,
  type CanvasCluster,
  type CanvasLevel,
  type CanvasSide,
  type CanvasViewMode,
  type CanvasLens,
  type CanvasCampaignNode,
  type CanvasCreativeNode,
  type CanvasGraph,
  type CanvasNode,
} from "@/lib/canvas";
import { Chip } from "@/components/ui/chip";
import { LaunchedTag } from "@/components/canvas/launched-tag";
import { isAdNetwork } from "@/lib/campaign";

/**
 * The Network view: campaigns left, creatives right, an edge wherever a
 * creative SPENT inside a campaign in the range. Every tool here is a VIEWING
 * tool — nothing connects and no fact is edited; the network's boxes drag,
 * and a drop saves only that person's own arrangement (8.18/8.19).
 *
 * This module is the ONLY importer of @xyflow/react, and the page loads it
 * with `next/dynamic` — so the library ships on /canvas and nowhere else.
 */

export interface CanvasFocusRequest {
  /**
   * The primary ENTITY ids (campaign / creative node ids) — never occurrence
   * ids. That is what lets one focus mean the same thing in all three views,
   * and survive a switch between them.
   */
  ids: string[];
  /**
   * Where to take the viewport: `"all"` frames everything lit (insight
   * chips), `"first"` pans to the first occurrence (search — in a cluster
   * view an entity can be lit in many places), `"none"` leaves it (a click).
   */
  fit: "none" | "all" | "first";
  /**
   * Open the CLICK INSPECTOR for `ids[0]`: a node click and a search pick set
   * it; an insight chip (a group focus) doesn't.
   */
  inspect?: boolean;
}

type PlatformKey = keyof typeof PLATFORM_COLOR;
const platformColor = (p: string) =>
  PLATFORM_COLOR[p as PlatformKey] ?? "var(--ink-3)";
const TYPE_ICON = { video: Film, image: ImageIcon, slides: Layers } as const;

/** `scale` is the box's size factor (spend); `side` is a creative's flank. */
type FlowNode = Node<{
  node: CanvasNode;
  scale: number;
  side: CanvasSide | null;
  /** The numbers this person's boxes show (8.21). */
  fields: readonly CanvasBoxField[];
}>;
/**
 * Any node on the canvas. `entityId` is the campaign/creative a node STANDS
 * FOR — itself in the network view, the header's or chip's entity in a cluster
 * view, null for a cluster frame. Clicks, hover and double-click all speak in
 * entity ids.
 */
type AnyNode = Node<Record<string, unknown> & { entityId: string | null }>;

// ── Nodes ────────────────────────────────────────────────────────────────────
// Tokens only, so all four themes hold. Handles exist because edges need
// anchors; they are invisible and inert (nothing connects on this page), and
// they sit on the node ROOT — outside the scaled body — so an edge always
// leaves from the true box edge however big the node is drawn.
const HANDLE = "!h-1 !w-1 !min-w-0 !border-0 !bg-transparent !opacity-0";
// STATUS BORDER is the headline signal: 2px in the status color. The status
// WORD rides inside as well — a second color-coded dot would tell a
// colorblind reader nothing the border hadn't already failed to.
const SHELL = "rounded-lg border-2 bg-surface shadow-sm";

/**
 * The node body is laid out ONCE at the base size and scaled as a whole, so
 * size-by-spend grows the box and its type together and reads as one signal.
 * Its base height follows what the box shows (`canvasBoxHeight`).
 */
function Body({
  scale,
  height,
  borderColor,
  className,
  children,
}: {
  scale: number;
  height: number;
  borderColor: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(SHELL, className)}
      style={{
        width: CANVAS_NODE_WIDTH,
        height,
        transform: `scale(${scale})`,
        transformOrigin: "top left",
        borderColor,
      }}
    >
      {children}
    </div>
  );
}

/**
 * The numbers row (8.21): ROAS, CPA, conversions — whichever are ticked —
 * from the node's own range sums, the inspector's arithmetic (no new number).
 */
function NumbersRow({
  fields,
  spend,
  conversions,
  revenue,
}: {
  fields: readonly CanvasBoxField[];
  spend: number;
  conversions: number;
  revenue: number;
}) {
  if (!hasNumbersRow(fields)) return null;
  return (
    <div className="mt-1 flex items-center gap-2.5 text-[10px] tabular-nums text-ink-2">
      {fields.includes("roas") && (
        <span>
          <span className="text-ink-3">ROAS </span>
          {roas(spend > 0 ? revenue / spend : null)}
        </span>
      )}
      {fields.includes("cpa") && (
        <span>
          <span className="text-ink-3">CPA </span>
          {usd(conversions > 0 ? spend / conversions : null)}
        </span>
      )}
      {fields.includes("conversions") && (
        <span>
          <span className="text-ink-3">Conv. </span>
          {int(conversions)}
        </span>
      )}
    </div>
  );
}

/**
 * An AD SET or CAMPAIGN box (8.17): a header band in its platform's colour
 * carries the name — what tells it from a creative's plain, picture-led card
 * at a glance. The border stays the status colour (8.14).
 */
const CampaignNodeView = memo(function CampaignNodeView({
  data,
}: NodeProps<FlowNode>) {
  const n = data.node as CanvasCampaignNode;
  const f = data.fields;
  const height = canvasBoxHeight(f);
  return (
    <>
      {/* Left flank feeds IN; the right flank is fed from OUT. */}
      <Handle id="in" type="target" position={Position.Left} className={HANDLE} isConnectable={false} />
      <Body
        scale={data.scale}
        height={height}
        borderColor={CAMPAIGN_STATUS_DOT[n.status]}
        className="overflow-hidden"
      >
        <div
          className="flex h-[22px] items-center gap-1.5 px-2.5 text-on-fill"
          style={{ background: platformColor(n.platform), color: onFill(platformColor(n.platform)) }}
        >
          <span className="truncate text-xs font-medium" title={n.name}>
            {n.name}
          </span>
          <LaunchedTag on={n.launchedOn} />
        </div>
        <div className="px-2.5 pt-1">
          <div className={cn("flex items-center", n.level === "campaign" ? "gap-1" : "gap-1.5")}>
            {/* An ad set carries ONE objective; a campaign's ad sets may carry
                several, so its chip says WHERE it runs and how many it has —
                the network is also what tells two same-named campaigns apart. */}
            <Chip
              size={n.level === "campaign" ? "sm" : "md"}
              className={cn("min-w-0 shrink", n.level === "campaign" && "px-1 text-[10px] font-medium")}
              // The count is the REGISTRY's (every ad set under the campaign,
              // spending or not); the objectives are theirs.
              title={
                n.level === "campaign"
                  ? `${int(n.adSets)} ad set${n.adSets === 1 ? "" : "s"} registered under this campaign · ${n.objective}`
                  : undefined
              }
            >
              <span className="truncate tabular-nums">
                {n.level === "campaign" ? (
                  <>
                    {/* The network, when it is known. */}
                    {n.network && isAdNetwork(n.network) && (
                      <PlatformName platform={n.network} className="mr-0.5" />
                    )}
                    {int(n.adSets)} ad set{n.adSets === 1 ? "" : "s"}
                  </>
                ) : (
                  n.objective
                )}
              </span>
            </Chip>
            {f.includes("status") && (
              <span className="shrink-0 text-[10px] text-ink-2">
                {CAMPAIGN_STATUS_LABEL[n.status]}
              </span>
            )}
            <span
              className={cn(
                "shrink-0 text-[10px] tabular-nums",
                n.liveChildren === 0 ? "text-warn" : "text-ink-2",
              )}
              title={`${n.liveChildren} of ${n.totalChildren} creatives currently spending here`}
              aria-label={`${n.liveChildren} of ${n.totalChildren} creatives currently spending here`}
            >
              {n.liveChildren}/{n.totalChildren}
            </span>
            {f.includes("spend") && (
              <span className="ml-auto shrink-0 text-xs tabular-nums text-ink">
                {usdCompact(n.spend)}
              </span>
            )}
          </div>
          <NumbersRow fields={f} spend={n.spend} conversions={n.conversions} revenue={n.revenue} />
        </div>
      </Body>
      <Handle id="out" type="source" position={Position.Right} className={HANDLE} isConnectable={false} />
    </>
  );
});

const CreativeNodeView = memo(function CreativeNodeView({
  data,
}: NodeProps<FlowNode>) {
  const n = data.node as CanvasCreativeNode;
  const f = data.fields;
  const TypeIcon = TYPE_ICON[n.type];
  // The one handle faces the center: a LEFT-flank creative is an edge's
  // source (its right side), a RIGHT-flank one its target (its left side).
  const onLeft = data.side === "left";
  return (
    <>
      {!onLeft && (
        <Handle type="target" position={Position.Left} className={HANDLE} isConnectable={false} />
      )}
      <Body
        scale={data.scale}
        height={canvasBoxHeight(f)}
        borderColor={STATUS_DOT[n.status]}
        className="flex items-center gap-2 px-3 py-2"
      >
        {n.thumbnailUrl && (
          // A background, not an <img>: a broken or slow thumbnail can't reflow
          // the node, and the canvas never waits on it.
          <span
            className="h-9 w-9 shrink-0 rounded-sm border border-line bg-surface-2 bg-cover bg-center"
            style={{ backgroundImage: `url("${n.thumbnailUrl}")` }}
            aria-hidden
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <TypeIcon className="h-3 w-3 shrink-0 text-ink-3" aria-hidden />
            <span dir="auto" className="truncate font-mono text-[11px] text-ink" title={n.name}>
              {n.name}
            </span>
            <LaunchedTag on={n.launchedOn} />
          </div>
          <div className="mt-1.5 flex items-center gap-1.5">
            {f.includes("status") && (
              <span className="shrink-0 text-[10px] text-ink-2">{STATUS_LABEL[n.status]}</span>
            )}
            <PriorityStars value={n.priority} className="origin-left scale-90" />
            {/* "idle" is the box's state (8.11), shown whatever is ticked. */}
            {(f.includes("spend") || n.spend === 0) && (
              <span className="ml-auto shrink-0 text-xs tabular-nums text-ink">
                {n.spend > 0 ? usdCompact(n.spend) : "idle"}
              </span>
            )}
          </div>
          <NumbersRow fields={f} spend={n.spend} conversions={n.conversions} revenue={n.revenue} />
        </div>
      </Body>
      {onLeft && (
        <Handle type="source" position={Position.Right} className={HANDLE} isConnectable={false} />
      )}
    </>
  );
});

const NODE_TYPES = {
  campaign: CampaignNodeView,
  creative: CreativeNodeView,
  chip: ChipNodeView,
  frame: ClusterFrameView,
  angle: AngleHeaderView,
} as unknown as NodeTypes;

/** React Flow's chrome, re-pointed at the app's tokens — so the canvas, the
 *  minimap and the controls follow whichever of the four themes is active. */
const FLOW_THEME = {
  "--xy-background-color": "var(--background)",
  "--xy-background-pattern-dots-color": "var(--line)",
  "--xy-edge-stroke": "var(--line-2)",
  "--xy-minimap-background-color": "var(--surface)",
  "--xy-minimap-mask-background-color":
    "color-mix(in srgb, var(--background) 70%, transparent)",
  "--xy-minimap-mask-stroke-color": "var(--line-2)",
  "--xy-minimap-node-stroke-color": "transparent",
  "--xy-controls-button-background-color": "var(--surface)",
  "--xy-controls-button-background-color-hover": "var(--surface-2)",
  "--xy-controls-button-color": "var(--ink-2)",
  "--xy-controls-button-color-hover": "var(--ink)",
  "--xy-controls-button-border-color": "var(--line)",
  "--xy-controls-box-shadow": "none",
  "--xy-attribution-background-color": "transparent",
} as React.CSSProperties;

/**
 * The pairing's performance, in both lenses: its ROAS and its Rate (a swatch
 * in the Rate colour + the word, so the colour is never the only carrier).
 */
/**
 * A pairing that ran on MORE than one platform (a Meta campaign on Instagram
 * and Facebook) names them — its line can only carry one colour. A pairing on
 * one platform says nothing: the colour already did.
 */
function PlatformsLine({ platforms }: { platforms: readonly string[] }) {
  if (platforms.length < 2) return null;
  return (
    <p className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-ink-3">
      {platforms.map((p) => (
        <PlatformName key={p} platform={p} />
      ))}
    </p>
  );
}

function RateLine({ value, rate }: { value: number | null; rate: Rating }) {
  return (
    <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-3">
      ROAS <span className="tabular-nums text-ink">{roas(value)}</span>
      <span aria-hidden>·</span>
      <span
        className="inline-block h-2 w-2 shrink-0 rounded-full"
        style={{ background: RATE_COLOR[rate] }}
        aria-hidden
      />
      <span className="text-ink-2">
        {rate === "na" ? "N/A — no fair test yet" : RATING_META[rate].label}
      </span>
    </p>
  );
}

interface Tip {
  x: number;
  y: number;
  body: React.ReactNode;
}

function Flow({
  graph,
  savedPositions,
  boxFields,
  view,
  lens,
  rateRules,
  clusters,
  focus,
  onFocus,
  onOpen,
  coveredRight = 0,
  coveredBottom = 0,
}: {
  graph: CanvasGraph;
  /** This person's arrangement of the network layout at this level (8.19). */
  savedPositions: CanvasPositions;
  /** The numbers every box shows (8.21). */
  boxFields: readonly CanvasBoxField[];
  view: CanvasViewMode;
  /** What a line (network) or a chip's stripe (clusters) is coloured by. */
  lens: CanvasLens;
  /** The brand's default Rate rules — the legend's thresholds. */
  rateRules: RatingRules;
  /** The cluster model for the two tree views (empty in the network view). */
  clusters: readonly CanvasCluster[];
  focus: CanvasFocusRequest | null;
  onFocus: (req: CanvasFocusRequest | null) => void;
  /** Double-click — the page decides where an entity's detail lives. */
  onOpen: (node: CanvasNode) => void;
  /**
   * Pixels of the pane's right side the floating details panel covers right
   * now (desktop). The map keeps its full width under it, so opening the panel
   * re-flows nothing; the zoom buttons, the small map and keep-in-view stay
   * clear of it.
   */
  coveredRight?: number;
  /**
   * Fraction of the pane's height the inspector OVERLAY covers on a phone
   * (0 when it floats at the side). Keep-in-view centres the node in what's left.
   */
  coveredBottom?: number;
}) {
  const flow = useReactFlow();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [query, setQuery] = useState("");

  const byId = useMemo(() => {
    const m = new Map<string, CanvasNode>();
    for (const n of graph.campaigns) m.set(n.id, n);
    for (const n of graph.creatives) m.set(n.id, n);
    return m;
  }, [graph]);

  // The computed network layout (a box's size follows what it shows)…
  const baseHeight = canvasBoxHeight(boxFields);
  const computed = useMemo(() => tripartiteBoxes(graph, baseHeight), [graph, baseHeight]);
  // …with this person's moves laid over it (8.18/8.19). `moved` starts as the
  // saved map and takes every drag of this visit; a drop saves what moved.
  const [moved, setMoved] = useState<CanvasPositions>(savedPositions);
  const boxes = useMemo(() => withSavedPositions(computed, moved), [computed, moved]);
  const onNodesChange = useCallback((changes: NodeChange[]) => {
    const next: Record<string, readonly [number, number]> = {};
    for (const c of changes) {
      if (c.type === "position" && c.position) next[c.id] = [c.position.x, c.position.y];
    }
    if (Object.keys(next).length > 0) setMoved((prev) => ({ ...prev, ...next }));
  }, []);
  const saveMoved = useCallback(
    (dropped: readonly Node[]) => {
      const positions: Record<string, [number, number]> = {};
      for (const n of dropped) positions[n.id] = [n.position.x, n.position.y];
      if (Object.keys(positions).length === 0) return;
      void safeAction(() => saveCanvasPositions({ level: graph.level, positions })).then((res) => {
        if (!res.ok) toastActionFailure(res, "Couldn't save where that box sits.");
      });
    },
    [graph.level],
  );
  const resetMoved = useCallback(() => {
    setMoved({});
    void safeAction(() => resetCanvasPositions({ level: graph.level })).then((res) => {
      if (!res.ok) toastActionFailure(res, "Couldn't reset the arrangement.");
    });
  }, [graph.level]);
  const hasMoves = Object.keys(moved).length > 0;
  // HOVER PRE-FOCUS: a lighter preview of click-focus. It never fights a real
  // focus — while one is active the hover id is simply ignored.
  const [hoverId, setHoverId] = useState<string | null>(null);
  const maxEdgeSpend = useMemo(
    () => graph.edges.reduce((m, e) => Math.max(m, e.spend), 0),
    [graph],
  );
  // Lit sets are FLOW-node ids. The network reads them off the edges; a
  // cluster view maps the same entity ids onto every occurrence.
  const litFor = useCallback(
    (ids: readonly string[]) => {
      if (view === "network") {
        const f = focusFor(ids, graph.edges);
        return { nodes: f.nodes, edges: f.edges, first: ids[0] ?? null };
      }
      const f = clusterFocus(ids, clusters);
      return { nodes: f.lit, edges: new Set<string>(), first: f.first };
    },
    [view, graph, clusters],
  );
  const lit = useMemo(() => (focus ? litFor(focus.ids) : null), [focus, litFor]);
  const preview = useMemo(
    () => (!focus && hoverId ? litFor([hoverId]) : null),
    [focus, hoverId, litFor],
  );

  // Cluster layout: the column count follows the PANE (one on a phone), and
  // headers are the same spend-scaled size the network draws.
  const paneWidth = useStore((st) => st.width);
  const columns = clusterColumnsFor(paneWidth);
  const clusterLayout = useMemo(
    () => {
      if (view === "network") return null;
      const entitySize = canvasNodeSizes(graph, baseHeight);
      return clusterBoxes(clusters, columns, (id) =>
        isAngleHeaderId(id) ? { width: ANGLE_HEADER_WIDTH, height: ANGLE_HEADER_HEIGHT } : entitySize(id),
      );
    },
    [view, clusters, columns, graph, baseHeight],
  );

  const dim = useCallback(
    (id: string) =>
      // Click-focus dims the rest to 15%; the hover preview only to 70%.
      lit ? (lit.nodes.has(id) ? 1 : 0.15) : preview ? (preview.nodes.has(id) ? 1 : 0.7) : 1,
    [lit, preview],
  );

  const clusterNodes: AnyNode[] = useMemo(() => {
    if (!clusterLayout) return [];
    const out: AnyNode[] = [];
    const sized = (box: { x: number; y: number; width: number; height: number }) => ({
      position: { x: box.x, y: box.y },
      width: box.width,
      height: box.height,
      measured: { width: box.width, height: box.height },
    });
    for (const c of clusters) {
      const frame = clusterLayout.frames.get(c.id);
      if (!frame) continue;
      const frameId = clusterFrameId(c.id);
      out.push({
        id: frameId,
        type: "frame",
        ...sized(frame),
        zIndex: 0,
        data: { entityId: null, kind: c.kind, count: c.chips.length },
        // The frame is scenery: clicks fall through to the pane (so an empty
        // click inside a cluster still clears focus).
        style: { opacity: dim(frameId), transition: "opacity 120ms", pointerEvents: "none" },
      });
      const headerBox = clusterLayout.headers.get(c.id);
      if (headerBox && c.angle) {
        const id = clusterHeaderId(c.id);
        out.push({
          id,
          type: "angle",
          ...sized(headerBox),
          zIndex: 1,
          // entityId = the angle's `a:` id: a click focuses it (lighting the
          // whole cluster), and nothing opens — an angle has no page here.
          data: { entityId: c.angle.id, angle: c.angle },
          style: { opacity: dim(id), transition: "opacity 120ms" },
        });
      }
      const header = c.headerId ? byId.get(c.headerId) : undefined;
      if (headerBox && header) {
        const id = clusterHeaderId(c.id);
        out.push({
          id,
          type: header.kind,
          ...sized(headerBox),
          zIndex: 1,
          data: {
            entityId: header.id,
            node: header,
            scale: headerBox.width / CANVAS_NODE_WIDTH,
            side: null,
            fields: boxFields,
          },
          style: { opacity: dim(id), transition: "opacity 120ms" },
        });
      }
      for (const chip of c.chips) {
        const box = clusterLayout.chips.get(chip.id);
        const entity = byId.get(chip.entityId);
        if (!box || !entity) continue;
        out.push({
          id: chip.id,
          type: "chip",
          ...sized(box),
          zIndex: 1,
          data: { entityId: entity.id, chip, entity, lens } satisfies ChipData & { entityId: string },
          style: { opacity: dim(chip.id), transition: "opacity 120ms" },
        });
      }
    }
    return out;
  }, [clusterLayout, clusters, byId, dim, lens, boxFields]);

  const networkNodes: AnyNode[] = useMemo(
    () =>
      view !== "network"
        ? []
        : [...graph.campaigns, ...graph.creatives].map((n) => {
        const box: CanvasBox = boxes.get(n.id) ?? {
          x: 0,
          y: 0,
          width: CANVAS_NODE_WIDTH,
          height: baseHeight,
        };
        return {
          id: n.id,
          type: n.kind,
          position: { x: box.x, y: box.y },
          // SIZE BY SPEND, and known up front. `measured` is supplied too: this
          // list is rebuilt on every focus change and culled off-screen
          // (`onlyRenderVisibleElements`), so React Flow would otherwise have
          // no measured size for most nodes — and `fitView({ nodes })`
          // silently ignores any node without one.
          width: box.width,
          height: box.height,
          measured: { width: box.width, height: box.height },
          data: {
            entityId: n.id,
            node: n,
            scale: box.width / CANVAS_NODE_WIDTH,
            side: n.kind === "creative" ? creativeSide(n.type) : null,
            fields: boxFields,
          },
          style: { opacity: dim(n.id), transition: "opacity 120ms" },
        };
      }),
    [view, graph, boxes, dim, baseHeight, boxFields],
  );
  const nodes = view === "network" ? networkNodes : clusterNodes;

  const creativeById = useMemo(
    () => new Map(graph.creatives.map((c) => [c.id, c])),
    [graph],
  );

  const edges: Edge[] = useMemo(
    () =>
      // The cluster views have NO lines — the pairing's state rides on the chip.
      (view === "network" ? graph.edges : []).map((e) => {
        // Edges route left → center and center → right, so a LEFT-flank
        // creative is the source and the campaign its target.
        const creative = creativeById.get(e.target);
        const onLeft = creative ? creativeSide(creative.type) === "left" : false;
        // LIVE: solid, full color. PAUSED HERE: dashed and dimmed. The LENS
        // picks the color only — platform, or the pairing's Rate; width, dash
        // and opacity mean the same in both.
        // A live RATE line draws at full strength: at 0.85 the Good / Decent /
        // N/A tokens measured 2.7–3.0:1 on Frost and Paper; at 1 every Rate
        // colour clears 3.4:1 on all four themes (measured in the app).
        const base = e.live ? (lens === "rate" ? 1 : 0.85) : 0.45;
        const strong = e.live ? 1 : 0.65;
        const opacity = lit
          ? lit.edges.has(e.id) ? strong : 0.06
          : preview
            ? preview.edges.has(e.id) ? strong : base * 0.7
            : base;
        return {
          id: e.id,
          ...(onLeft
            ? { source: e.target, target: e.source, targetHandle: "in" }
            : { source: e.source, sourceHandle: "out", target: e.target }),
          // Wide enough to hover without pixel-hunting a 1px line.
          interactionWidth: 14,
          style: {
            stroke: lens === "rate" ? RATE_COLOR[e.rate] : platformColor(e.platform),
            strokeWidth: edgeWidth(e.spend, maxEdgeSpend),
            strokeDasharray: e.live ? undefined : "6 5",
            opacity,
            transition: "opacity 120ms",
          },
        };
      }),
    [view, lens, graph, creativeById, maxEdgeSpend, lit, preview],
  );

  // THE INITIAL FIT, done by hand. React Flow's own `fitView` prop resolves
  // the moment every node has dimensions — and ours are supplied up front
  // (`measured`), so it fired before the pane had been measured (store width
  // 0) and framed the graph against nothing. Fit once the pane has a real
  // size, and again whenever the graph itself changes (a filter round-trip).
  // PER VIEW: the network frames the whole graph; a cluster view frames its
  // TOP TWO ROWS — order is spend desc, so that is the story, and a long board
  // fitted whole would shrink every chip to nothing (pan or the minimap for
  // the rest). Re-runs on a view switch and when the column count changes.
  const paneReady = useStore((st) => st.width > 0 && st.height > 0);
  useEffect(() => {
    if (!paneReady) return;
    if (!clusterLayout) {
      void flow.fitView({ padding: 0.15 });
      return;
    }
    const top = clusterLayout.rows.slice(0, 2).flat();
    if (top.length === 0) return;
    void flow.fitView({
      nodes: top.map((id) => ({ id: clusterFrameId(id) })),
      padding: 0.1,
      maxZoom: 1.1,
    });
  }, [paneReady, graph, clusterLayout, flow]);

  // KEEP THE INSPECTED NODE IN VIEW. The details panel floats over the map's
  // right side (its lower half on a phone), so a node clicked there would
  // vanish behind the panel it just opened. Pan — at the same zoom, and only
  // if the node is actually covered — to bring the first lit occurrence back.
  const paneHeight = useStore((st) => st.height);
  const keepInView = useCallback(
    (id: string) => {
      if (paneWidth === 0) return;
      const n = flow.getInternalNode(id);
      if (!n) return;
      const { x: vx, y: vy, zoom } = flow.getViewport();
      const w = n.measured.width ?? n.width ?? 0;
      const h = n.measured.height ?? n.height ?? 0;
      const left = n.internals.positionAbsolute.x * zoom + vx;
      const top = n.internals.positionAbsolute.y * zoom + vy;
      const visibleHeight = paneHeight * (1 - coveredBottom);
      const visibleWidth = paneWidth - coveredRight;
      const inView =
        left >= 0 && left + w * zoom <= visibleWidth && top >= 0 && top + h * zoom <= visibleHeight;
      if (inView) return;
      // setCenter centres in the WHOLE pane; shift the target by half of
      // what is covered so the node lands in the middle of the visible part.
      void flow.setCenter(
        n.internals.positionAbsolute.x + w / 2 + coveredRight / 2 / zoom,
        n.internals.positionAbsolute.y + h / 2 + (paneHeight * coveredBottom) / 2 / zoom,
        { zoom, duration: 300 },
      );
    },
    [flow, paneWidth, paneHeight, coveredBottom, coveredRight],
  );
  useEffect(() => {
    if (!focus?.inspect || focus.fit !== "none" || !lit?.first) return;
    keepInView(lit.first);
  }, [focus, lit, keepInView]);

  // Take the viewport where the focus request asks: everything lit (insight
  // chips) or just the first occurrence (search, a pairing row, a link). That
  // pan centres in the WHOLE pane — partly under the details panel — so
  // an inspected node gets the keep-in-view step once it lands.
  useEffect(() => {
    if (!focus || focus.fit === "none" || !lit) return;
    const ids = focus.fit === "first" ? (lit.first ? [lit.first] : []) : [...lit.nodes];
    if (ids.length === 0) return;
    const first = lit.first;
    void flow
      .fitView({
        nodes: ids.map((id) => ({ id })),
        padding: focus.fit === "first" ? 1.2 : 0.25,
        duration: 400,
        maxZoom: 1.1,
      })
      .then(() => {
        if (focus.inspect && focus.fit === "first" && first) keepInView(first);
      });
    // keepInView is deliberately NOT a dependency: a pane resize must not
    // re-run this fit — the effect above covers resizes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, lit, flow]);

  // ESC clears focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onFocus(null);
        setQuery("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onFocus]);

  const at = useCallback((e: React.MouseEvent) => {
    const r = wrapRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  }, []);

  const nodeTip = useCallback(
    (e: React.MouseEvent, fn: AnyNode) => {
      if (fn.type === "chip") {
        // A chip is a PAIRING: its tooltip is the edge's, not the entity's.
        const { chip, entity } = fn.data as unknown as ChipData;
        if (chip.whole) {
          // By angle: the WHOLE creative, across every campaign it ran in.
          setTip({
            ...at(e),
            body: (
              <>
                <p className="max-w-[16rem] truncate text-xs font-medium text-ink">{entity.name}</p>
                <p className="mt-0.5 text-[11px] text-ink-2">
                  <span className="text-ink">{chip.live ? "spending now" : "stopped"}</span>
                  {" · "}
                  <span className="tabular-nums text-ink">{usd(chip.spend)}</span> in all{" "}
                  {canvasLevelNoun(graph.level, 2)}
                </p>
                <RateLine value={chip.roas} rate={chip.rate} />
                <p className="mt-1 text-[10px] text-ink-2">Double-click to open</p>
              </>
            ),
          });
          return;
        }
        const edge = chip.edgeId ? graph.edges.find((x) => x.id === chip.edgeId) : undefined;
        const camp = edge ? byId.get(edge.source) : undefined;
        const share = edge && camp && camp.spend > 0 ? edge.spend / camp.spend : null;
        setTip({
          ...at(e),
          body: (
            <>
              <p className="max-w-[16rem] truncate text-xs font-medium text-ink">{entity.name}</p>
              {edge ? (
                <>
                  <p className="mt-0.5 text-[11px] text-ink-2">
                    {edge.live ? (
                      <span className="text-ink">live here</span>
                    ) : (
                      <>
                        <span className="text-ink">paused here</span>
                        {edge.lastSpendDay && <> since {longDate(edge.lastSpendDay)}</>}
                      </>
                    )}
                    {" · "}
                    <span className="tabular-nums text-ink">{usd(edge.spend)}</span>
                  </p>
                  <p className="mt-0.5 max-w-[16rem] text-[11px] text-ink-3">
                    {share === null ? "—" : pct1(share)} of{" "}
                    <span className="text-ink-2">{camp?.name ?? `the ${canvasLevelNoun(graph.level)}`}</span>
                    &rsquo;s spend
                  </p>
                  <PlatformsLine platforms={edge.platforms} />
                  <RateLine value={edge.roas} rate={edge.rate} />
                </>
              ) : (
                <p className="mt-0.5 text-[11px] text-ink-3">
                  Active, but no spend in this range.
                </p>
              )}
              <p className="mt-1 text-[10px] text-ink-2">Double-click to open</p>
            </>
          ),
        });
        return;
      }
      const n = (fn as unknown as FlowNode).data.node;
      if (!n) return;
      setTip({
        ...at(e),
        body: (
          <>
            <p className="max-w-[16rem] truncate text-xs font-medium text-ink">{n.name}</p>
            <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-[11px]">
              <dt className="text-ink-3">Spend</dt>
              <dd className="text-right tabular-nums text-ink">{usd(n.spend)}</dd>
              <dt className="text-ink-3">Conversions</dt>
              <dd className="text-right tabular-nums text-ink">{int(n.conversions)}</dd>
              <dt className="text-ink-3">ROAS</dt>
              <dd className="text-right tabular-nums text-ink">
                {roas(n.spend > 0 ? n.revenue / n.spend : null)}
              </dd>
            </dl>
            <p className="mt-1 text-[10px] text-ink-2">Double-click to open</p>
          </>
        ),
      });
    },
    [at, graph, byId],
  );

  const edgeTip = useCallback(
    (e: React.MouseEvent, fe: Edge) => {
      const edge = graph.edges.find((x) => x.id === fe.id);
      if (!edge) return;
      const camp = byId.get(edge.source);
      const share = camp && camp.spend > 0 ? edge.spend / camp.spend : null;
      setTip({
        ...at(e),
        body: (
          <>
            <p className="text-[11px] text-ink-2">
              {edge.live ? (
                <span className="text-ink">live</span>
              ) : (
                <>
                  <span className="text-ink">paused here</span>
                  {edge.lastSpendDay && <> since {longDate(edge.lastSpendDay)}</>}
                </>
              )}
              {" · "}
              <span className="tabular-nums text-ink">{usd(edge.spend)}</span>
            </p>
            <p className="mt-0.5 max-w-[16rem] text-[11px] text-ink-3">
              {share === null ? "—" : pct1(share)} of{" "}
              <span className="text-ink-2">{camp?.name ?? `the ${canvasLevelNoun(graph.level)}`}</span>
              &rsquo;s spend
            </p>
            <PlatformsLine platforms={edge.platforms} />
            <RateLine value={edge.roas} rate={edge.rate} />
          </>
        ),
      });
    },
    [graph, byId, at],
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const out: CanvasNode[] = [];
    for (const n of byId.values()) {
      if (n.name.toLowerCase().includes(q)) out.push(n);
      if (out.length >= 8) break;
    }
    return out;
  }, [query, byId]);

  const jumpTo = (n: CanvasNode) => {
    setQuery("");
    // In a cluster view this lights EVERY occurrence and pans to the first.
    onFocus({ ids: [n.id], fit: "first", inspect: true });
  };

  return (
    <div ref={wrapRef} className="relative h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        style={FLOW_THEME}
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.05}
        maxZoom={2}
        // The FACTS stay read-only — nothing connects or selects. The network's
        // boxes move (8.18): a person's own arrangement, saved on drop. The
        // grouped layouts arrange themselves (their columns follow the pane).
        nodesDraggable={view === "network"}
        onNodesChange={view === "network" ? onNodesChange : undefined}
        onNodeDragStop={(_, __, dropped) => saveMoved(dropped)}
        // A click that wobbles a pixel is still a click, not a move.
        nodeDragThreshold={4}
        nodesConnectable={false}
        elementsSelectable={false}
        edgesFocusable={false}
        zoomOnDoubleClick={false}
        onlyRenderVisibleElements
        onNodeClick={(_, n) => {
          const id = (n as AnyNode).data.entityId;
          // An angle header lights its creatives; it has no details panel.
          if (id) onFocus({ ids: [id], fit: "none", inspect: !isAngleHeaderId(id) });
        }}
        onNodeDoubleClick={(_, n) => {
          const entity = byId.get((n as AnyNode).data.entityId ?? "");
          if (entity) onOpen(entity);
        }}
        onPaneClick={() => onFocus(null)}
        onNodeMouseEnter={(e, n) => {
          setHoverId((n as AnyNode).data.entityId);
          nodeTip(e, n as AnyNode);
        }}
        onNodeMouseMove={(e, n) => nodeTip(e, n as AnyNode)}
        onNodeMouseLeave={() => {
          setHoverId(null);
          setTip(null);
        }}
        onEdgeMouseEnter={edgeTip}
        onEdgeMouseMove={edgeTip}
        onEdgeMouseLeave={() => setTip(null)}
        onMoveStart={() => setTip(null)}
      >
        <Background gap={24} size={1} />
        {/* Four corners, one job each: search · zoom · legend · minimap. The
            legend takes bottom-left, so the zoom controls moved up; nothing
            sits over React Flow's attribution (bottom-right, under the map). */}
        <Controls
          showInteractive={false}
          position="top-right"
          style={coveredRight > 0 ? { right: coveredRight } : undefined}
        />
        <Panel position="bottom-left">
          <Legend view={view} lens={lens} level={graph.level} rateRules={rateRules} />
        </Panel>
        <MiniMap
          pannable
          zoomable
          position="bottom-right"
          className={cn(
            "!hidden rounded-lg border border-line",
            // Beside an open panel the small map needs room of its own.
            (coveredRight === 0 || paneWidth - coveredRight >= 480) && "sm:!block",
          )}
          style={coveredRight > 0 ? { right: coveredRight } : undefined}
          nodeColor={(n) => {
            if (n.type === "frame") return "transparent";
            const d = (n as AnyNode).data as { node?: CanvasNode; entity?: CanvasNode };
            const node = d.node ?? d.entity;
            return node?.kind === "campaign" ? platformColor(node.platform) : "var(--ink-3)";
          }}
          nodeBorderRadius={4}
        />

        <Panel
          position="top-left"
          // Clear of the zoom controls: on a phone, Reset wraps under the search.
          className="flex max-w-[calc(100%-4.5rem)] flex-wrap items-start gap-2"
        >
          <div className="relative w-56 max-w-[60vw]">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) jumpTo(matches[0]);
              }}
              placeholder={
                graph.level === "campaign" ? "Find a campaign or creative…" : "Find an ad set or creative…"
              }
              aria-label="Find a node"
              className="h-8 w-full rounded-md border border-line bg-surface pl-7 pr-2 text-xs text-ink placeholder:text-ink-3 focus:border-brand focus:outline-none"
            />
            {matches.length > 0 && (
              <ul className="absolute left-0 right-0 top-9 z-10 overflow-hidden rounded-md border border-line bg-popover shadow-lg">
                {matches.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => jumpTo(n)}
                      className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs text-ink-2 hover:bg-surface-2 hover:text-ink"
                    >
                      <span className="text-eyebrow shrink-0 text-ink-3">
                        {n.kind === "campaign" ? (n.level === "campaign" ? "Campaign" : "Ad set") : "Creative"}
                      </span>
                      <span className="truncate">{n.name}</span>
                      {/* Two campaigns may share a name across networks. */}
                      {n.kind === "campaign" && n.level === "campaign" && n.network && isAdNetwork(n.network) && (
                        <span className="ml-auto shrink-0 text-[11px] text-ink-3">
                          <PlatformName platform={n.network} />
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {/* Beside the search, so the open details panel never
              covers it. Only once something moved — nothing to reset before. */}
          {view === "network" && hasMoves && (
            <button
              type="button"
              onClick={resetMoved}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs text-ink-2 shadow-sm hover:bg-surface-2 hover:text-ink"
              title="Put every box back where the canvas places it"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              <span className="sm:hidden">Reset</span>
              <span className="hidden sm:inline">Reset arrangement</span>
            </button>
          )}
        </Panel>
      </ReactFlow>

      {tip && (
        <div
          className="pointer-events-none absolute z-20 rounded-md border border-line bg-popover px-2.5 py-2 shadow-lg"
          style={{
            left: tip.x + 14,
            top: tip.y + 14,
          }}
        >
          {tip.body}
        </div>
      )}
    </div>
  );
}

const LEGEND_KEY = "cw-canvas-legend";

/** A Rate threshold as the admin typed it — "4×", "2.5×", never "4.00×". */
const threshold = (x: number) => `${Number(x.toFixed(2))}×`;

/**
 * The legend — every encoding on the canvas, in one place. Collapsed to a "?"
 * chip by default (the canvas is the point; the key is for the first visit
 * and the occasional doubt) and remembered per browser. Tokens only.
 */
function Legend({
  view,
  lens,
  level,
  rateRules,
}: {
  view: CanvasViewMode;
  lens: CanvasLens;
  level: CanvasLevel;
  rateRules: RatingRules;
}) {
  const nouns = canvasLevelNoun(level, 2);
  const [open, setOpen] = useState(false);
  const paneHeight = useStore((st) => st.height);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(LEGEND_KEY) === "open");
    } catch {
      /* storage unavailable — stay collapsed */
    }
  }, []);
  const toggle = (next: boolean) => {
    setOpen(next);
    try {
      if (next) localStorage.setItem(LEGEND_KEY, "open");
      else localStorage.removeItem(LEGEND_KEY);
    } catch {
      /* ignore */
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => toggle(true)}
        aria-label="Show the legend"
        title="Legend"
        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink"
      >
        <CircleHelp className="h-3.5 w-3.5" />
      </button>
    );
  }

  const swatch = "h-3 w-5 shrink-0 rounded-sm border-2 bg-surface";
  return (
    // Capped to the pane (minus the search box above it) so a tall legend —
    // the Rate lens adds a block — scrolls instead of sliding under search.
    <div
      className="w-56 overflow-y-auto overflow-x-hidden rounded-lg bg-surface shadow-1 p-3 text-[11px] text-ink-2 shadow-lg"
      style={{ maxHeight: paneHeight > 0 ? Math.max(160, paneHeight - 72) : undefined }}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-label text-ink-3">Legend</span>
        <button
          type="button"
          onClick={() => toggle(false)}
          aria-label="Hide the legend"
          className="text-ink-3 hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="mb-1 text-ink-3">Border — status</p>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
        {CREATIVE_STATUSES.map((st) => (
          <li key={st} className="flex items-center gap-1.5">
            <span className={swatch} style={{ borderColor: STATUS_DOT[st] }} />
            {STATUS_LABEL[st]}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[10px] text-ink-2">
        {level === "campaign" ? "Campaigns" : "Ad sets"}: {CAMPAIGN_STATUS_LABEL.active} /{" "}
        {CAMPAIGN_STATUS_LABEL.inactive}, same colors. “3/5” = creatives currently spending
        there.
        {level === "campaign" && " A campaign is active when any of its ad sets is."}
      </p>

      {view !== "network" && (
        // The one extra line the cluster views need: there are no lines to
        // dash, so the pairing's state moves ONTO the duplicated chip.
        <>
          <p className="mb-1 mt-2.5 text-ink-3">
            {view === "angle"
              ? `Chip — the whole creative, across its ${nouns}`
              : `Chip — a pairing, not the whole ${view === "campaign" ? "creative" : canvasLevelNoun(level)}`}
          </p>
          <ul className="space-y-1">
            <li className="flex items-center gap-1.5">
              <span className="h-3 w-5 shrink-0 rounded-sm border-2 bg-surface" style={{ borderColor: "var(--ink-2)" }} />
              {view === "angle" ? "Solid — spending now" : "Solid — live here"}
            </li>
            <li className="flex items-center gap-1.5">
              <span className="h-3 w-5 shrink-0 rounded-sm border-2 border-dashed bg-transparent" style={{ borderColor: "var(--ink-2)" }} />
              {view === "angle"
                ? "Dashed + dimmed — stopped everywhere"
                : <>Dashed + dimmed — paused here (the network&rsquo;s dashed line)</>}
            </li>
          </ul>
        </>
      )}

      {view === "network" && (
      <>
      <p className="mb-1 mt-2.5 text-ink-3">Line — is it spending here now?</p>
      <ul className="space-y-1">
        <li className="flex items-center gap-1.5">
          <svg width="20" height="6" aria-hidden className="shrink-0">
            <line x1="0" y1="3" x2="20" y2="3" stroke="var(--ink-2)" strokeWidth="2" />
          </svg>
          Live — spent inside the status window
        </li>
        <li className="flex items-center gap-1.5">
          <svg width="20" height="6" aria-hidden className="shrink-0">
            <line x1="0" y1="3" x2="20" y2="3" stroke="var(--ink-2)" strokeWidth="2" strokeDasharray="5 4" opacity="0.6" />
          </svg>
          Paused here — in the range, not the window
        </li>
      </ul>
      </>
      )}

      {lens === "rate" && (
        // The Rate lens: the same verdict, thresholds and min spend as the
        // Summary's Rate column. The brand DEFAULT is printed; a platform may
        // override it, so the footnote says where the rules live.
        <>
          <p className="mb-1 mt-2.5 text-ink-3">
            {view === "network" ? "Line color" : "Stripe"} — Rate of the pairing
          </p>
          <ul className="grid grid-cols-2 gap-x-2 gap-y-1">
            {RATING_VALUES.map((r) => (
              <li key={r} className="flex items-center gap-1.5">
                {view === "network" ? (
                  <svg width="20" height="6" aria-hidden className="shrink-0">
                    <line x1="0" y1="3" x2="20" y2="3" stroke={RATE_COLOR[r]} strokeWidth="3" />
                  </svg>
                ) : (
                  <span
                    className="h-3 w-1 shrink-0 rounded-full"
                    style={{ background: RATE_COLOR[r] }}
                    aria-hidden
                  />
                )}
                {RATING_META[r].label}
                <span className="tabular-nums text-ink-3">
                  {r === "good"
                    ? `≥${threshold(rateRules.goodRoas)}`
                    : r === "decent"
                      ? `≥${threshold(rateRules.decentRoas)}`
                      : r === "bad"
                        ? `<${threshold(rateRules.decentRoas)}`
                        : `<${usd0(rateRules.minSpend)}`}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[10px] text-ink-2">
            ROAS of the pairing in these dates; N/A = under the min spend, or
            spend on fewer than {MIN_SPEND_DAYS} days. Brand defaults — a platform
            can override them (Ads settings › Rate rules).
          </p>
        </>
      )}

      <p className="mt-2.5 text-ink-3">
        {view === "network"
          ? lens === "rate"
            ? "Size and line weight — spend in the range."
            : level === "campaign"
              ? "Size and line weight — spend in the range. Line color — platform; a campaign on two takes the one that spent most."
              : "Size and line weight — spend in the range. Line color — platform."
          : view === "angle"
            ? "A creative repeats once per angle it carries, so angle totals overlap."
            : "Header size — spend in the range. A name repeats once per pairing."}
      </p>
    </div>
  );
}

/** Default export so `next/dynamic` can load it as the page's only RF chunk. */
export default function CanvasFlow(props: Parameters<typeof Flow>[0]) {
  return (
    <ReactFlowProvider>
      <Flow {...props} />
    </ReactFlowProvider>
  );
}
