"use client";

import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import { segmentedOptionClass, segmentedTrayClass } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

/**
 * `SegmentedControl` INSIDE a dropdown menu. A menu owns the keyboard: it
 * swallows Tab and moves with the arrows, so the plain control could never be
 * reached there. These options are the menu's own radio items wearing the same
 * look: ↑/↓ walk through them like any row, ←/→ move along the control, Enter
 * or Space chooses. Choosing keeps the menu open, so the result is seen.
 */
export function DropdownMenuSegmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  /** Undefined while the value isn't known yet: nothing is marked. */
  value: T | undefined;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    const at = all.indexOf(e.target as HTMLElement);
    if (at >= 0) all[(at + step + all.length) % all.length]?.focus();
  };
  return (
    <DropdownMenuPrimitive.RadioGroup
      aria-label={ariaLabel}
      value={value ?? ""}
      onValueChange={(next) => {
        const chosen = options.find((o) => o.value === next);
        if (chosen) onChange(chosen.value);
      }}
      onKeyDown={onKeyDown}
      className={cn(segmentedTrayClass, className)}
    >
      {options.map((o) => (
        <DropdownMenuPrimitive.RadioItem
          key={o.value}
          value={o.value}
          onSelect={(e) => e.preventDefault()}
          className={cn(segmentedOptionClass(value === o.value), "cursor-pointer select-none")}
        >
          {o.label}
        </DropdownMenuPrimitive.RadioItem>
      ))}
    </DropdownMenuPrimitive.RadioGroup>
  );
}
