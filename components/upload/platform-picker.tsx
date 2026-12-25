"use client";

import { Check } from "lucide-react";
import { ALL_PLATFORMS, PLATFORM_LABEL } from "@/lib/palette";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { cn } from "@/lib/utils";

/** Derived from the canonical platform list — a new platform shows up here. */
export const PLATFORMS = ALL_PLATFORMS.map((value) => ({
  value,
  label: PLATFORM_LABEL[value],
}));

export type Platform = (typeof ALL_PLATFORMS)[number];

interface Props {
  value: Platform | null;
  onChange: (v: Platform) => void;
  disabled?: boolean;
}

/**
 * Platform selector, one button per canonical platform. No default — the team
 * picks explicitly so "wrong platform" mistakes can't ride through silently.
 */
export function PlatformPicker({ value, onChange, disabled }: Props) {
  return (
    <div
      role="radiogroup"
      aria-label="Platform"
      className="flex flex-wrap gap-2"
    >
      {PLATFORMS.map((p) => {
        const selected = value === p.value;
        return (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(p.value)}
            className={cn(
              "min-h-9 rounded-full border px-3 text-left transition-colors",
              "disabled:opacity-50 disabled:cursor-not-allowed",
              selected
                ? "border-transparent bg-brand-soft"
                : "border-line-2 bg-surface hover:bg-surface-2",
            )}
          >
            <div className="flex items-center gap-2">
              <PlatformLogo platform={p.value} />
              <span
                className={cn(
                  "text-sm",
                  selected ? "font-semibold text-ink" : "text-ink-2",
                )}
              >
                {p.label}
              </span>
              {selected && (
                <Check className="w-4 h-4 text-brand" />
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
