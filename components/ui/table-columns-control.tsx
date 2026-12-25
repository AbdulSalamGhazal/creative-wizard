"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Columns3, GripVertical, Lock } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn, REVEAL_ON_HOVER } from "@/lib/utils";

/**
 * The ONE columns control, living on `DataTable` itself (2026-10).
 *
 * It sits in the table's own corner — floating at the right-hand end of the
 * HEADER ROW itself (`TableCorner` below) — because columns belong to the
 * TABLE, not to a page toolbar, and because a control that costs a whole line
 * of vertical space above every table is a tax every page pays forever. Every
 * table that passes a `columnsKey` gets it, and the toolbar dropdowns pages
 * used to hand-roll are retired as they migrate.
 *
 * THE LIST IS THE COLUMN CONFIG, in current display order: a page never lists
 * its columns twice, so a renamed or added column appears here by itself. The
 * PINNED identity column is shown first with a lock and no controls — it is
 * what every other column is read against, and hiding it would leave rows
 * nobody can identify.
 *
 * REORDERING IS NOT DRAG-ONLY. The grip is there for a mouse, but the up/down
 * buttons (and Alt+↑/↓) are the real interface: touch and keyboard must be able
 * to do everything the mouse can.
 */
export interface ColumnsControlItem {
  key: string;
  label: string;
  /** Drawn before the label — a platform group's logo. Decorative. */
  icon?: ReactNode;
  pinned?: boolean;
  /**
   * A heading this item sits under. The GROUPED tables (Ads, Attribution's
   * By platform) manage two different things — platform column GROUPS and the
   * individual columns inside them — and the control has to say which is
   * which. Items with no section render as one plain list, as every flat table
   * does.
   */
  section?: string;
  /** Default true. A platform group is reordered but not hidden (the platform
   *  FILTER decides whether it exists at all — two controls for one thing is
   *  worse than one). */
  hideable?: boolean;
  /** Default true. */
  reorderable?: boolean;
}

export function TableColumnsControl({
  columnsKey,
  items,
  hidden,
  dirty,
  onToggle,
  onMove,
  onReset,
}: {
  columnsKey: string;
  /** Every column, in current display order, pinned first. */
  items: ColumnsControlItem[];
  hidden: readonly string[];
  /** Anything saved? Drives the dot on the button and enables Reset. */
  dirty: boolean;
  onToggle: (key: string) => void;
  onMove: (key: string, delta: number) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const hiddenSet = new Set(hidden);
  const movable = items.filter((c) => !c.pinned && c.hideable !== false);
  const shown = movable.filter((c) => !hiddenSet.has(c.key)).length;

  /** Arrow keys walk the rows; Space toggles; Alt+↑/↓ moves. */
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, item: ColumnsControlItem) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (e.altKey) {
        if (item.pinned) return;
        e.preventDefault();
        onMove(item.key, e.key === "ArrowDown" ? 1 : -1);
        return;
      }
      e.preventDefault();
      const rows = Array.from(
        listRef.current?.querySelectorAll<HTMLElement>("[data-col-row]") ?? [],
      );
      const i = rows.findIndex((r) => r === e.currentTarget);
      const next = rows[e.key === "ArrowDown" ? i + 1 : i - 1];
      next?.focus();
      return;
    }
    if (e.key === " " || e.key === "Enter") {
      if (item.pinned) return;
      e.preventDefault();
      onToggle(item.key);
    }
  };

  return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            title="Columns"
            aria-label={`Columns (${shown} of ${movable.length} shown)`}
            className={cn(
              "relative inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink",
              open && "bg-surface-2 text-ink",
            )}
          >
            <Columns3 className="h-3.5 w-3.5" />
            {/* A quiet mark that this table is not at its defaults. */}
            {dirty && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-brand" />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-0">
          <div className="border-b border-line px-3 py-2">
            <p className="text-xs font-medium text-ink">Columns</p>
            <p className="text-[11px] text-ink-3">
              {shown} of {movable.length} shown · drag or use ↑↓
            </p>
          </div>

          <div ref={listRef} className="max-h-72 overflow-y-auto py-1">
            {items.map((item, i) => {
              const isHidden = hiddenSet.has(item.key);
              const canHide = item.hideable !== false;
              const canMove = item.reorderable !== false;
              const sectionLabel =
                item.section && item.section !== items[i - 1]?.section ? item.section : null;
              return (
                <div key={`wrap-${item.key}`}>
                {sectionLabel && (
                  <p className="px-2 pb-1 pt-2 text-eyebrow text-ink-3">{sectionLabel}</p>
                )}
                <div
                  key={item.key}
                  data-col-row
                  tabIndex={0}
                  onKeyDown={(e) => onKeyDown(e, item)}
                  className={cn(
                    // The base focus ring, inset inside the scroll box — a
                    // background change alone was invisible (R-031).
                    "group flex items-center gap-2 px-2 py-1.5 text-xs focus-visible:-outline-offset-2",
                    "focus-visible:bg-surface-2 hover:bg-surface-2",
                  )}
                >
                  {item.pinned ? (
                    <>
                      <Lock className="h-3 w-3 shrink-0 text-ink-3" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-ink-2">
                        {item.label}
                      </span>
                      <span className="text-[10px] text-ink-2">pinned</span>
                    </>
                  ) : (
                    <>
                      <span
                        draggable={canMove}
                        // A grip on a row that cannot move is a lie about what
                        // the mouse can do — the slot stays, so rows align.
                        aria-hidden={!canMove}
                        onDragStart={(e) =>
                          e.dataTransfer.setData("text/column", item.key)
                        }
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          const from = e.dataTransfer.getData("text/column");
                          if (!from || from === item.key) return;
                          const order = movable.map((c) => c.key);
                          onMove(from, order.indexOf(item.key) - order.indexOf(from));
                        }}
                        title="Drag to reorder"
                        className={cn(
                          "text-ink-3/50 transition-colors",
                          canMove
                            ? "cursor-grab hover:text-ink active:cursor-grabbing"
                            : "invisible",
                        )}
                      >
                        <GripVertical className="h-3 w-3" />
                      </span>
                      {canHide ? (
                        <input
                          id={`${columnsKey}-col-${item.key}`}
                          type="checkbox"
                          checked={!isHidden}
                          onChange={() => onToggle(item.key)}
                          className="h-3 w-3 shrink-0 accent-brand"
                        />
                      ) : (
                        // Always present: its platform is chosen by the filter.
                        <span className="h-3 w-3 shrink-0" aria-hidden />
                      )}
                      <label
                        htmlFor={`${columnsKey}-col-${item.key}`}
                        className={cn(
                          "inline-flex min-w-0 flex-1 cursor-pointer items-center gap-1.5",
                          isHidden ? "text-ink-3" : "text-ink-2",
                        )}
                      >
                        {item.icon}
                        <span className="truncate">{item.label}</span>
                      </label>
                      {/* Visible on hover/focus, but ALWAYS reachable by tab —
                          hiding an affordance from the keyboard is hiding it. */}
                      <span
                        className={cn(
                          "flex items-center focus-within:opacity-100",
                          // Hover, keyboard focus, and always on touch (R-002).
                          REVEAL_ON_HOVER,
                          !canMove && "hidden",
                        )}
                      >
                        <button
                          type="button"
                          aria-label={`Move ${item.label} up`}
                          disabled={i <= (items[0]?.pinned ? 1 : 0)}
                          onClick={() => onMove(item.key, -1)}
                          className="rounded-sm p-0.5 text-ink-3 hover:bg-surface-3 hover:text-ink disabled:opacity-30"
                        >
                          <ChevronUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${item.label} down`}
                          disabled={i === items.length - 1}
                          onClick={() => onMove(item.key, 1)}
                          className="rounded-sm p-0.5 text-ink-3 hover:bg-surface-3 hover:text-ink disabled:opacity-30"
                        >
                          <ChevronDown className="h-3 w-3" />
                        </button>
                      </span>
                    </>
                  )}
                </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end border-t border-line px-2 py-1.5">
            <button
              type="button"
              onClick={onReset}
              disabled={!dirty}
              className="rounded-md px-2 py-1 text-[11px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent"
            >
              Reset to default
            </button>
          </div>
        </PopoverContent>
      </Popover>
  );
}

/** The house table frame: a card, and the scroller inside it. Every table that
 *  isn't a `DataTable` uses the pair, with the `soft-table` class on its table element. */
export const TABLE_FRAME = "rounded-lg bg-surface px-2 pb-2 pt-1 shadow-1";
export const TABLE_SCROLLER = "relative max-h-[70vh] overflow-auto";
/** The card's title and tools, inside the frame and above the anchor. */
export const TABLE_HEADING = "flex flex-wrap items-center gap-x-3 gap-y-2 px-3 pb-2 pt-3";
/** What `TableCorner` is positioned against: the scroller, stretched back over
 *  the frame's side and top padding. So the control sits in the header row
 *  whether or not a heading is above it. */
export const TABLE_ANCHOR = "relative -mx-2 -mt-1 px-2 pt-1";

/**
 * THE CONTROL'S HOME: the table's own top-right corner, floating INSIDE the
 * header row and costing ZERO vertical pixels (2026-10 — it used to own a slim
 * row of its own above the header, which added a line under every page's title
 * and toolbar; the user called that what it was).
 *
 * Rendered as a sibling of the table's SCROLL CONTAINER inside a `relative`
 * wrapper, so it stays pinned to the right edge of the frame however far the
 * table is scrolled sideways, and stays over the header however far it is
 * scrolled down (the header is sticky). `h-8` is the header row's own height —
 * every `DataTable` header is `px-3 py-2` around a 16px line, and the two
 * grouped-header twins give their first banner row the same `h-8` so the
 * control lands in the FIRST row there too.
 *
 * The backdrop is not decoration: at a scroll position where a column label
 * sits under the button, the two would otherwise read as one smudge.
 *
 * Its z-40 only outranks the table's own sticky header and pinned column
 * because the `relative` wrapper is ALSO `isolate` (its own stacking context).
 * Without that, z-40 is a page-level z-index and the corner — like the pinned
 * cells and the header — paints over the sticky filter bar (and the top bar)
 * as the page scrolls the table under them.
 */
export function TableCorner({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none absolute right-1 top-1 z-40 flex h-10 items-center pr-1.5">
      <div className="pointer-events-auto rounded-md bg-surface/90 backdrop-blur-sm">
        {children}
      </div>
    </div>
  );
}
