"use client";

import type { ReactNode } from "react";
import { EXPLANATIONS, type ExplainKey, type ExplainStep } from "@/lib/explain/catalog";
import { useExplainMode } from "@/components/explain/explain-mode";
import { cn } from "@/lib/utils";

/**
 * A number that can explain itself (explanation mode, 2026-12-28).
 *
 * Mode OFF: renders `children` and nothing else, so the page is exactly what
 * it was. Mode ON: the same content becomes a highlighted button that opens
 * the explanation panel with the words for `k` (lib/explain/catalog.ts), the
 * number as shown (`value`) and, when the page already holds them, the parts
 * it was worked out from (`steps`).
 *
 * Wrap the NUMBER (text or inline content), not a card: a button may only hold
 * inline content. Do not wrap a number that sits inside a link or another
 * button.
 */
export function Explain({
  k,
  value,
  steps,
  children,
  className,
}: {
  k: ExplainKey;
  value?: string;
  steps?: readonly ExplainStep[];
  children: ReactNode;
  className?: string;
}) {
  const { on, explain } = useExplainMode();
  if (!on) return <>{children}</>;
  return (
    <button
      type="button"
      // Its own press: on a tile that is itself pressable (Overview's tiles
      // plot their metric), the number explains and the rest of the tile
      // still does what it did.
      onClick={(e) => {
        e.stopPropagation();
        explain({ k, value, steps });
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
      }}
      aria-haspopup="dialog"
      title="How this is worked out"
      className={cn(
        // The button takes the look of what it wraps; only the tint is its own.
        "-mx-1 inline-flex max-w-full cursor-help items-baseline rounded-sm bg-module-soft px-1 text-left [font:inherit] text-inherit underline decoration-module decoration-dotted decoration-1 underline-offset-4 transition-colors hover:bg-module-soft-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
        className,
      )}
    >
      {children}
      <span className="sr-only">. How {EXPLANATIONS[k].title} is worked out</span>
    </button>
  );
}

/**
 * The door for a place with no single number to press: a table column whose
 * value repeats down every row, or a chart. A small "?" after the heading,
 * drawn ONLY while explanation mode is on. It opens the same panel.
 */
export function ExplainSign({ k, className }: { k: ExplainKey; className?: string }) {
  const { on, explain } = useExplainMode();
  if (!on) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        // A heading can sit in a row that sorts or drags: the sign is its own press.
        e.stopPropagation();
        explain({ k });
      }}
      aria-haspopup="dialog"
      aria-label={`How ${EXPLANATIONS[k].title} is worked out`}
      title="How this is worked out"
      className={cn(
        "inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full bg-module-soft-2 text-module-ink transition-colors hover:bg-module hover:text-on-module focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
        className,
      )}
    >
      <span className="text-[10px] font-bold leading-none" aria-hidden>
        ?
      </span>
    </button>
  );
}
