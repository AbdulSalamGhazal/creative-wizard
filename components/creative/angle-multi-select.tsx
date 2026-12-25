"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Plus, Tag as AngleIcon, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/utils";

/**
 * Multi-select angle dropdown: pick from the existing angle library (checkbox
 * list) and/or type a brand-new angle and press Enter / "Add". Selected angles
 * render as removable chips beneath the trigger. Presentational — the parent
 * owns persistence via `onChange`, so "Add" edits the parent's DRAFT and
 * nothing is stored until the parent saves; the copy says so (2026-10-26: it
 * used to say "press Add to create it", and a new brand's team read that as
 * done, left the page, and typed the same angle on every creative).
 */
export function AngleMultiSelect({
  value,
  onChange,
  allAngles,
  disabled,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  allAngles: string[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const selected = useMemo(() => new Set(value), [value]);

  // The full option list: library angles ∪ whatever is currently selected
  // (so a freshly-added angle still shows as a checked row), sorted, filtered
  // by the typed query.
  const options = useMemo(() => {
    const all = Array.from(new Set([...allAngles, ...value])).sort((a, b) =>
      a.localeCompare(b),
    );
    const q = draft.trim().toLowerCase();
    return q ? all.filter((t) => t.toLowerCase().includes(q)) : all;
  }, [allAngles, value, draft]);

  const toggle = (angle: string) => {
    if (selected.has(angle)) onChange(value.filter((t) => t !== angle));
    else onChange([...value, angle]);
  };

  const addDraft = () => {
    const t = draft.trim();
    if (!t) return;
    if (!selected.has(t)) onChange([...value, t]);
    setDraft("");
  };

  const exactExists = options.some(
    (t) => t.toLowerCase() === draft.trim().toLowerCase(),
  );

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            className={cn(
              "inline-flex items-center gap-2 h-8 px-3 rounded-md border text-xs transition-colors disabled:opacity-60",
              "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            <AngleIcon className="w-3.5 h-3.5" />
            <span>
              {value.length === 0
                ? "Add angles"
                : `${value.length} angle${value.length === 1 ? "" : "s"} selected`}
            </span>
            <ChevronDown className="w-3 h-3 text-ink-3" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 p-0">
          <div className="p-2 border-b border-line">
            <div className="flex items-center gap-1.5">
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addDraft();
                  }
                }}
                placeholder="Search or add an angle…"
                className="h-8 flex-1 rounded-md border border-line bg-surface px-2 text-xs text-ink focus:outline-none focus:ring-1 focus:ring-brand"
              />
              {draft.trim() && !exactExists && (
                <button
                  type="button"
                  onClick={addDraft}
                  className="inline-flex items-center gap-1 h-8 px-2 rounded-md bg-primary text-primary-foreground text-[11px] whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Add
                </button>
              )}
            </div>
          </div>
          <div className="max-h-56 overflow-auto p-1">
            {options.length === 0 ? (
              <div className="px-2 py-3 text-center text-xs text-ink-2">
                {draft.trim()
                  ? "No matches — Add puts it on this creative."
                  : "No angles yet. Type one above."}
              </div>
            ) : (
              options.map((angle) => {
                const isSel = selected.has(angle);
                return (
                  <button
                    key={angle}
                    type="button"
                    onClick={() => toggle(angle)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs text-ink-2 hover:bg-surface-2 hover:text-ink"
                  >
                    <span
                      className={cn(
                        "inline-flex items-center justify-center w-4 h-4 rounded-sm border",
                        isSel
                          ? "bg-primary border-primary text-primary-foreground"
                          : "border-line",
                      )}
                    >
                      {isSel && <Check className="w-3 h-3" />}
                    </span>
                    <span className="flex-1 text-left truncate" dir="auto" title={angle}>{angle}</span>
                  </button>
                );
              })
            )}
          </div>
        </PopoverContent>
      </Popover>

      {value.length > 0 && (
        <div className="flex items-center gap-1 flex-wrap">
          {value.map((t) => (
            <Chip key={t} className="max-w-full shrink pr-1">
              <span className="truncate" dir="auto" title={t}>
                {t}
              </span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(value.filter((x) => x !== t))}
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-line hover:text-neg"
                aria-label={`Remove ${t}`}
              >
                <X className="w-3 h-3" />
              </button>
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}
