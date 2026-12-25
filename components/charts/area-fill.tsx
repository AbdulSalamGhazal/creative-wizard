import { useId } from "react";

/**
 * The gradient under a curve. Drawn for up to three curves: past that the
 * washes stack into mud, so a busy chart keeps its lines only.
 *
 *   const fillId = useFillId();
 *   {areaFills(fillId, lines.map((l) => l.color))}
 *   <Area fill={areaFill(fillId, i, lines.length)} … />
 */
const MAX_FILLED = 3;

/** An id that is safe inside `url(#…)` (React's own carries colons). */
export function useFillId(): string {
  return `fill${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
}

/** Called as a function, not a component: Recharts passes over child types it
 *  doesn't know, but renders a plain `<defs>`. */
export function areaFills(id: string, colors: readonly string[]) {
  return (
    <defs>
      {colors.map((color, i) => (
        <linearGradient key={i} id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={colors.length === 1 ? 0.28 : 0.16} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      ))}
    </defs>
  );
}

export function areaFill(id: string, i: number, count: number): string {
  return count <= MAX_FILLED ? `url(#${id}-${i})` : "none";
}
