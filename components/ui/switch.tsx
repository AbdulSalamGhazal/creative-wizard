"use client";

import * as React from "react";
import { Switch as SwitchPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

/**
 * The shadcn Switch, on the house tokens: an on/off control for a setting
 * that applies the moment it flips (a checkbox is for a form that submits
 * later). Added with the Price Structure module (2026-11); the upload form's
 * upsert mode and the rate rules' per-platform override moved onto it too
 * (R-114) — there is no hand-rolled `role="switch"` left.
 */
const TRACK =
  "inline-flex h-5 w-9 shrink-0 items-center rounded-full border-2 border-transparent transition-colors data-[state=checked]:bg-primary data-[state=unchecked]:bg-line-2";
const THUMB =
  "pointer-events-none block size-4 rounded-full bg-white shadow-xs ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0.5";

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        TRACK,
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className={THUMB} />
    </SwitchPrimitive.Root>
  );
}

/**
 * The switch's LOOK with no control in it, for a row that is itself the
 * control: a menu item that flips a setting (a button cannot sit inside a
 * menu item). The row carries the role and the checked state; this is
 * decoration and hidden from a screen reader.
 */
function SwitchMark({ checked, className }: { checked: boolean; className?: string }) {
  const state = checked ? "checked" : "unchecked";
  return (
    <span aria-hidden data-state={state} className={cn(TRACK, className)}>
      <span data-state={state} className={THUMB} />
    </span>
  );
}

export { Switch, SwitchMark };
