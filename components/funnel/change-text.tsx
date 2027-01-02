import { signedPct } from "@/lib/format";
import { RATE_NOISE } from "@/lib/funnel-drop";
import { cn } from "@/lib/utils";

/**
 * A change in words' size, for a second line under a figure (the Funnel's
 * tables): "−14.8%". `DeltaBadge` is the chip for a figure that stands alone.
 *
 * `tone`: `rate` — more is better, and under 3% of itself it has not moved;
 * `up` — more is better; `down` — less is better (a cost); `flat` —
 * neither (spend); `fell` — the step the page marks, in its amber.
 */
export function ChangeText({
  now,
  before,
  tone = "up",
  className,
}: {
  now: number | null | undefined;
  before: number | null | undefined;
  tone?: "rate" | "up" | "down" | "flat" | "fell";
  className?: string;
}) {
  const change = now == null || !before ? null : now / before - 1;
  const still = change === null || Math.abs(change) < (tone === "rate" || tone === "fell" ? RATE_NOISE : 0.0005);
  const good = !still && (tone === "down" ? change < 0 : change > 0);
  return (
    <span
      className={cn(
        "block text-xs font-medium tabular-nums",
        still || tone === "flat"
          ? "text-ink-2"
          : tone === "fell" && change < 0
            ? "font-semibold text-behind"
            : good
              ? "text-pos"
              : "text-neg",
        className,
      )}
    >
      {signedPct(change)}
    </span>
  );
}
