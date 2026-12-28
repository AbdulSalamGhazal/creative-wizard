"use client";

import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Manual PRIORITY control — three `Star` icons (3 = highest), the team's own
 * judgment of importance, independent of performance (never conflate with the
 * computed "Rate"). Click an icon to set that priority; click the currently-set
 * one again to clear back to NULL (unrated — all three empty). A `radiogroup`;
 * on the creative page the value joins the card's draft and is written on Save
 * (2026-12-28); on the add form it rides the create (2026-12, list 2.22). Read-only viewers see the icons statically (disabled, no
 * hover/pointer).
 */
export function PriorityControl({
  value,
  onChange,
  disabled,
  readOnly,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  /** Disabled while a save is in flight OR for read-only viewers. */
  disabled: boolean;
  /** True when the user lacks creative.edit — static, no hover/pointer. */
  readOnly: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="Priority" className="flex items-center gap-1">
      {[1, 2, 3].map((n) => {
        const filled = value != null && n <= value;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`Priority ${n} of 3`}
            disabled={disabled}
            onClick={() => onChange(value === n ? null : n)}
            className={cn(
              "rounded-sm p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand",
              readOnly ? "cursor-default" : "cursor-pointer hover:opacity-80",
            )}
          >
            <Star
              className={cn(
                "w-4 h-4",
                filled ? "text-warn fill-current" : "text-ink-3",
              )}
            />
          </button>
        );
      })}
      {/* Announce the current value (and the cleared "Unrated" state) to SRs. */}
      <span className="sr-only" aria-live="polite">
        {value == null ? "Unrated" : `Priority ${value} of 3`}
      </span>
    </div>
  );
}
