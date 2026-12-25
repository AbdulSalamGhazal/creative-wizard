"use client";

import { ChevronDown, Eye, EyeOff, GitCompareArrows, Search } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { useExcludedCatchUp } from "@/lib/pref-sync";
import { useRegisterResolvedView } from "@/lib/filter-scope";

/**
 * Shared filter-bar controls so every bar reads the same. The canonical pill
 * anatomy is `[icon] Label Value ⌄` — an icon, a muted label prefix, the current
 * value, and a chevron — active pills tint with the brand-soft background.
 *
 * `fullWidth` switches a control to a stacked, full-width layout; the shell's
 * bar leaves it off.
 */

const pillBase =
  "inline-flex items-center gap-2 h-9 px-3.5 rounded-full border text-[13px] font-medium transition-colors";
const pillActive = "border-transparent bg-module-soft-2 font-semibold text-module-ink";
const pillIdle =
  "border-line text-ink-2 bg-surface hover:bg-surface-2 hover:text-ink";

/**
 * The pill's class recipe, for surfaces that need the LOOK without the
 * dropdown machinery — the two cleanup tools each kept a byte-identical private
 * copy, which is exactly how the look drifts.
 */
export function pillClass(active: boolean, className?: string): string {
  return cn(pillBase, active ? pillActive : pillIdle, className);
}

interface FilterPillProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  /** Drawn before the value (the logo of the one platform picked). */
  valueIcon?: React.ReactNode;
  active: boolean;
  fullWidth?: boolean;
  /** Dropdown content (a `<DropdownMenuContent>`), rendered lazily. */
  children: () => React.ReactNode;
}

/** A dropdown-backed filter pill (Platforms, Products, Type, Angles, Status…). */
export function FilterPill({
  icon: Icon,
  label,
  value,
  valueIcon,
  active,
  fullWidth,
  children,
}: FilterPillProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            pillBase,
            active ? pillActive : pillIdle,
            fullWidth && "w-full justify-between",
          )}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className={cn("shrink-0", !active && "text-ink-2")}>{label}</span>
            {valueIcon}
            <span className={cn("truncate font-semibold", !active && "text-ink")}>{value}</span>
          </span>
          <ChevronDown className="w-3 h-3 shrink-0 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      {children()}
    </DropdownMenu>
  );
}

/** Excluded-from-aggregates toggle — Eye/EyeOff + text, warn-tinted when on. */
export function ExcludedToggle({
  on,
  onToggle,
  fullWidth,
}: {
  on: boolean;
  onToggle: () => void;
  fullWidth?: boolean;
}) {
  // Without an explicit `includeExcluded` the page shows the SAVED choice; a
  // copy restored by Back/Forward from before this tab toggled is re-read once.
  useExcludedCatchUp(on, useSearchParams().has("includeExcluded"));
  // Part of the view a comment captures (lib/effective-view).
  useRegisterResolvedView("includeExcluded", on);
  return (
    <button
      type="button"
      onClick={onToggle}
      title={
        on
          ? "Excluded records included in totals"
          : "Excluded records hidden from totals"
      }
      className={cn(
        pillBase,
        "shrink-0 whitespace-nowrap",
        on
          ? "border-transparent bg-warn/20 text-warn"
          : "border-line bg-surface text-ink-2 hover:text-ink hover:bg-surface-2",
        fullWidth && "w-full justify-center",
      )}
    >
      {on ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
      <span>{on ? "Excluded shown" : "Excluded hidden"}</span>
    </button>
  );
}

/**
 * "Compare with the previous period" — a view switch, not a filter (it never
 * narrows the orders, it adds a second window beside them), so it sits in
 * tier 1 beside the range and Clear never touches it. Brand-tinted when on.
 */
export function CompareToggle({
  on,
  onToggle,
  fullWidth,
}: {
  on: boolean;
  onToggle: () => void;
  fullWidth?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      title="Compare with the previous period of the same length"
      className={cn(
        pillBase,
        "shrink-0 whitespace-nowrap",
        on
          ? "border-transparent bg-module-soft-2 font-semibold text-module-ink"
          : "border-line bg-surface text-ink-2 hover:text-ink hover:bg-surface-2",
        fullWidth && "w-full justify-center",
      )}
    >
      <GitCompareArrows className="w-3.5 h-3.5" />
      <span>{on ? "Comparing" : "Compare"}</span>
    </button>
  );
}

/**
 * Shared search input — one width and focus style across every bar: its own
 * full line on a phone (it can't share a 327px row anyway), 256px from sm up.
 */
export function FilterSearch({
  value,
  onChange,
  placeholder,
  fullWidth,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  fullWidth?: boolean;
}) {
  return (
    <div className={cn("relative", fullWidth ? "w-full" : "w-full sm:w-auto")}>
      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-3 pointer-events-none" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn(
          "h-9 pl-9 pr-4 rounded-full border border-line bg-surface text-[13px] text-ink",
          "placeholder:text-ink-3 outline-none focus:border-brand",
          fullWidth ? "w-full" : "w-full sm:w-64",
        )}
      />
    </div>
  );
}
