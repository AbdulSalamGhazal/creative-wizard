import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * The house TAG (UI audit R-005, 2026-11): one small labelled pill —
 * a stage, a rate, a status, an error code, "You", "Excluded". Before it the
 * same idea was drawn in six shapes (4/6px or pill corners, 16/20px or auto
 * height, 9–11px text). `Badge` (the pill) is kept only for SENTENCE-length
 * header chips that wrap.
 *
 * - `size`: `md` (24px, 12px text) everywhere; `sm` (20px, 11px) only where the chip
 *   rides a KPI tile header (DeltaBadge).
 * - `tone`: a tinted tone, or `solid` — the caller supplies a status fill and
 *   its text colour (`bg-pos/15 text-pos`, see RATING_META), so text
 *   on a fill follows the fill's lightness in every theme (R-006).
 *
 * Casing is the content's own: chips render sentence case ("Active"), an
 * error code is already upper case. Never add `uppercase` here.
 */
const chipVariants = cva(
  "inline-flex w-fit shrink-0 items-center gap-1 rounded-full border border-transparent font-semibold leading-none whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:shrink-0",
  {
    variants: {
      size: {
        sm: "h-5 px-1.5 text-[11px] [&>svg]:size-2.5",
        md: "h-6 px-2 text-xs [&>svg]:size-3",
      },
      tone: {
        neutral: "bg-surface-3 text-ink-2",
        outline: "border-line-2 text-ink-2",
        brand: "bg-module-soft-2 text-module-ink",
        pos: "bg-pos/15 text-pos",
        neg: "bg-neg/15 text-neg",
        warn: "bg-warn/20 text-warn",
        // Blue for "in motion" (an order on its way) — the theme's own blue.
        info: "bg-ahead/15 text-ahead",
        solid: "",
      },
    },
    defaultVariants: { size: "md", tone: "neutral" },
  },
);

export type ChipTone = NonNullable<VariantProps<typeof chipVariants>["tone"]>;

function Chip({
  className,
  size,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof chipVariants>) {
  return <span data-slot="chip" className={cn(chipVariants({ size, tone }), className)} {...props} />;
}

export { Chip, chipVariants };
