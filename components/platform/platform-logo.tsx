import { PLATFORM_MARK } from "@/components/platform/platform-marks";
import { AD_NETWORK_LABEL, type AdNetwork } from "@/lib/campaign";
import { PLATFORM_COLOR, PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";
import { cn } from "@/lib/utils";

type MarkKey = PlatformKey | AdNetwork;

const isMarkKey = (key: string): key is MarkKey => Object.hasOwn(PLATFORM_MARK, key);

const LABEL: Record<MarkKey, string> = { ...AD_NETWORK_LABEL, ...PLATFORM_LABEL };

/** Meta has no colour of its own in the palette; it wears Facebook's blue. */
const TILE: Record<MarkKey, string> = { ...PLATFORM_COLOR, meta: PLATFORM_COLOR.facebook };

/**
 * The mark's colour on its tile. White on every tile, except where the tile is
 * pale: Snapchat's yellow always takes a dark ghost, and TikTok's grey flips
 * with the theme, so its note is cut out in the surface colour.
 */
const markColor = (key: MarkKey): string =>
  key === "snapchat" ? "#101014" : key === "tiktok" ? "var(--surface)" : "#ffffff";

/** Is this chart series a platform? Series are keyed by platform AND named by
 *  it; an ad set that happens to be called "google" is not one. */
export function isPlatformSeries(key: string, label: string): boolean {
  return Object.hasOwn(PLATFORM_LABEL, key) && PLATFORM_LABEL[key as PlatformKey] === label;
}

/**
 * A platform's official mark on its palette colour: the tile that goes before
 * EVERY platform name outside a sentence. It is still the chart key, because
 * the tile is the platform's series colour.
 *
 * Sized in `em`, so it follows the text beside it. Decorative (`aria-hidden`):
 * the name stays as text next to it. Prefer `PlatformName`; use this alone
 * where the name is already laid out (a truncating cell, a chip).
 *
 * Accepts any string: Budget may name a platform that has since been retired,
 * and an unknown key gets a neutral dot, never another brand's mark.
 */
export function PlatformLogo({
  platform,
  className,
}: {
  platform: MarkKey | (string & {});
  className?: string;
}) {
  if (!isMarkKey(platform)) {
    return (
      <span className={cn("inline-block h-2 w-2 shrink-0 rounded-full bg-ink-3", className)} aria-hidden />
    );
  }
  return (
    <span
      className={cn("inline-grid h-[1.4em] w-[1.4em] shrink-0 place-items-center align-[-0.125em]", className)}
      // The corner scales with the tile, so it can't come from the fixed radius steps.
      style={{ background: TILE[platform], color: markColor(platform), borderRadius: "30%" }}
      aria-hidden
    >
      {/* `size-` and `text-` in the class opt out of the menus' own icon rule,
          which would grey the mark and stretch it to 16px. */}
      <svg viewBox="0 0 24 24" className="size-[68%] text-inherit" fill="currentColor" focusable="false">
        <path d={PLATFORM_MARK[platform]} />
      </svg>
    </span>
  );
}

/**
 * A chart series' key in a legend, a tooltip or a bar: the platform's logo when
 * the series IS a platform, else the plain colour dot.
 */
export function SeriesSwatch({
  seriesKey,
  label,
  color,
}: {
  seriesKey: string;
  label: string;
  color: string;
}) {
  if (isPlatformSeries(seriesKey, label)) return <PlatformLogo platform={seriesKey} />;
  return (
    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
  );
}

/**
 * A Recharts category tick that is a platform: its logo, then its name, both
 * centred under the band. Drawn as SVG because an axis can't hold HTML.
 */
export function PlatformTick({
  x = 0,
  y = 0,
  payload,
}: {
  x?: number;
  y?: number;
  payload?: { value: string };
}) {
  const key = payload?.value ?? "";
  if (!isMarkKey(key)) {
    return <text x={x} y={y} dy="0.71em" textAnchor="middle" fontSize={11} fill="var(--ink-2)">{key}</text>;
  }
  const name = LABEL[key];
  const size = 16;
  // SVG text has no layout: ~5.8px a character at 11px centres the pair.
  const left = x - (size + 5 + name.length * 5.8) / 2;
  return (
    <g>
      <rect x={left} y={y - 3} width={size} height={size} rx={size * 0.3} fill={TILE[key]} />
      <svg x={left + 2.5} y={y - 0.5} width={11} height={11} viewBox="0 0 24 24" aria-hidden>
        <path d={PLATFORM_MARK[key]} fill={markColor(key)} />
      </svg>
      <text x={left + size + 5} y={y + 5} dominantBaseline="central" fontSize={11} fill="var(--ink-2)">
        {name}
      </text>
    </g>
  );
}

/**
 * A platform (or ad network) name with its mark before it. Plain inline text,
 * not a flex box: a flex box would take its baseline from the tile, and words
 * after the name ("Meta · 2 ad sets") would sit off its line.
 */
export function PlatformName({
  platform,
  className,
}: {
  platform: MarkKey | (string & {});
  className?: string;
}) {
  return (
    <span className={cn("whitespace-nowrap", className)}>
      <PlatformLogo platform={platform} className="mr-[0.45em]" />
      {isMarkKey(platform) ? LABEL[platform] : platform}
    </span>
  );
}
