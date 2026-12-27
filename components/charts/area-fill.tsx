import { useId } from "react";

/**
 * The gradient under EVERY curve, however many (2026-12-27, as the approved
 * mockups draw it). The washes stack where areas overlap, so each one gets
 * fainter as the lines get more: the total never hides a line or the grid.
 *
 *   const fillId = useFillId();
 *   {areaFills(fillId, lines.map((l) => l.color))}
 *   <Area fill={areaFill(fillId, i)} … />
 */
function washOpacity(count: number): number {
  if (count === 1) return 0.28;
  return count <= 4 ? 0.16 : Math.max(0.06, 0.64 / count);
}

/** An id that is safe inside `url(#…)` (React's own carries colons). */
export function useFillId(): string {
  return `fill${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
}

/** Called as a function, not a component: Recharts passes over child types it
 *  doesn't know, but renders a plain `<defs>`. */
export function areaFills(id: string, colors: readonly string[]) {
  const opacity = washOpacity(colors.length);
  return (
    <defs>
      {colors.map((color, i) => (
        <linearGradient key={i} id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={opacity} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      ))}
    </defs>
  );
}

export function areaFill(id: string, i: number): string {
  return `url(#${id}-${i})`;
}
