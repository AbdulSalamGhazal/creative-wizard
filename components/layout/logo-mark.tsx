import { cn } from "@/lib/utils";

/** Seven bars of data whose tops draw a W: heights on a 48-unit tile, and the
 *  run of colour from analytics blue to creative orange. */
const BARS = [
  [28, "#2F7BF6"],
  [18, "#4C63FA"],
  [9, "#6D4AFF"],
  [17, "#A54AE0"],
  [9, "#E5488F"],
  [18, "#EC5F5C"],
  [28, "#F2762E"],
] as const;

/**
 * The Wizard mark (logo 18, approved 2026-12-25; drawn in
 * `redesign/approach-c/logos.html`). The bars are artwork and keep their
 * colours in both themes; the tile behind them follows the theme.
 * `app/icon.png` is this same drawing on a white tile, 256 px. Decorative:
 * the wordmark or the link around it carries the name. Size it with `h-* w-*`.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden className={cn("shrink-0", className)}>
      <rect
        x="0.75"
        y="0.75"
        width="46.5"
        height="46.5"
        rx="14.5"
        strokeWidth="1.5"
        className="fill-surface stroke-line-2 dark:fill-surface-3"
      />
      {BARS.map(([height, fill], i) => (
        <rect key={fill} x={5.5 + i * 5.5} y={38 - height} width="4" height={height} rx="2" fill={fill} />
      ))}
    </svg>
  );
}
