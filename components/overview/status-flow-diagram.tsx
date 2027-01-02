"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  CREATIVE_STATUSES,
  STATUS_DOT,
  STATUS_LABEL,
  type CreativeStatus,
} from "@/lib/creative-status";
import type { CreativeStatusTransitions } from "@/db/queries/creative-status";

// SVG coordinate space. Up to `MAX_SCALE` the drawing scales with its cell, so
// the 10-unit labels render at 10px only when a cell is ~234px wide. The grid's
// columns follow the CARD's width (container query), never the viewport: one
// column until two cells fit at ≥234px (@lg, 32rem) — a 2-up row on a phone drew
// the labels at ~6px (R-014, 2026-11). Past it the drawing gets WIDER, not
// bigger: on an ultra-wide screen the labels had grown to 50px (2027-01-02).
const MIN_W = 234;
const MAX_SCALE = 1.6;
const H = 140;
const PAD = 12;
const LABEL_W = 70;
const NODE_W = 11;
const GAP = 10;
const LEFT_X = LABEL_W;

interface NodeBox {
  status: CreativeStatus;
  y: number;
  h: number;
}

/** One Sankey: status at the start of the window → status now, for a single
 *  scope (a platform, or a campaign). Identical shape to the old single flow. */
export function StatusFlowDiagram({ data }: { data: CreativeStatusTransitions }) {
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(MIN_W);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (width: number) => setW(Math.max(MIN_W, Math.round(width / MAX_SCALE)));
    const ro = new ResizeObserver(([entry]) => entry && measure(entry.contentRect.width));
    ro.observe(el);
    measure(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);
  const RIGHT_X = W - LABEL_W - NODE_W;
  const { transitions, startCounts, endCounts, total } = data;
  const startStatuses = CREATIVE_STATUSES.filter((s) => startCounts[s] > 0);
  const endStatuses = CREATIVE_STATUSES.filter((s) => endCounts[s] > 0);
  const maxNodes = Math.max(startStatuses.length, endStatuses.length, 1);
  const avail = H - 2 * PAD - (maxNodes - 1) * GAP;
  const unit = total > 0 ? avail / total : 0;

  const layout = (
    statuses: CreativeStatus[],
    counts: Record<CreativeStatus, number>,
  ) => {
    const map = new Map<CreativeStatus, NodeBox>();
    let y = PAD;
    for (const s of statuses) {
      const h = Math.max(2, counts[s] * unit);
      map.set(s, { status: s, y, h });
      y += h + GAP;
    }
    return map;
  };

  const leftNodes = layout(startStatuses, startCounts);
  const rightNodes = layout(endStatuses, endCounts);

  const outOff = new Map<CreativeStatus, number>();
  const inOff = new Map<CreativeStatus, number>();
  for (const s of startStatuses) outOff.set(s, leftNodes.get(s)!.y);
  for (const s of endStatuses) inOff.set(s, rightNodes.get(s)!.y);

  const ribbons: { path: string; color: string; title: string }[] = [];
  for (const f of startStatuses) {
    for (const t of endStatuses) {
      const tr = transitions.find((x) => x.from === f && x.to === t);
      if (!tr || tr.count <= 0) continue;
      const th = tr.count * unit;
      const sy = outOff.get(f)!;
      const ty = inOff.get(t)!;
      const x0 = LEFT_X + NODE_W;
      const x1 = RIGHT_X;
      const xc = (x0 + x1) / 2;
      const path = `M ${x0} ${sy} C ${xc} ${sy}, ${xc} ${ty}, ${x1} ${ty} L ${x1} ${ty + th} C ${xc} ${ty + th}, ${xc} ${sy + th}, ${x0} ${sy + th} Z`;
      ribbons.push({
        path,
        color: STATUS_DOT[f],
        title: `${STATUS_LABEL[f]} → ${STATUS_LABEL[t]}: ${tr.count}`,
      });
      outOff.set(f, sy + th);
      inOff.set(t, ty + th);
    }
  }

  if (total === 0) {
    return (
      <div className="h-[140px] flex items-center justify-center text-ink-2 text-[11px] border border-dashed border-line rounded-md">
        No status changes here
      </div>
    );
  }

  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        className="max-h-56 overflow-visible"
        role="img"
      >
        {ribbons.map((r, i) => (
          <path key={i} d={r.path} fill={r.color} fillOpacity={0.3}>
            <title>{r.title}</title>
          </path>
        ))}
        {[...leftNodes.values()].map((n) => (
          <g key={`l-${n.status}`}>
            <rect x={LEFT_X} y={n.y} width={NODE_W} height={n.h} rx={2} fill={STATUS_DOT[n.status]} />
            <text x={LEFT_X - 6} y={n.y + n.h / 2} textAnchor="end" dominantBaseline="middle" fontSize={10} fill="var(--ink-2)">
              {STATUS_LABEL[n.status]} {startCounts[n.status]}
            </text>
          </g>
        ))}
        {[...rightNodes.values()].map((n) => (
          <g key={`r-${n.status}`}>
            <rect x={RIGHT_X} y={n.y} width={NODE_W} height={n.h} rx={2} fill={STATUS_DOT[n.status]} />
            <text x={RIGHT_X + NODE_W + 6} y={n.y + n.h / 2} textAnchor="start" dominantBaseline="middle" fontSize={10} fill="var(--ink-2)">
              {STATUS_LABEL[n.status]} {endCounts[n.status]}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
