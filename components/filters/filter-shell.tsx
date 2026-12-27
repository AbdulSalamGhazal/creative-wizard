"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Chip } from "@/components/ui/chip";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { setPersistedKeys } from "@/lib/filter-prefs";
import { anyFilterIcon, filterIcon } from "@/components/filters/filter-icons";
import { useRegisterFilterScope } from "@/lib/filter-scope";
import {
  activeFilterCount,
  clearFilters,
  filterChips,
  filterDepth,
  filterSummary,
  filterValueIcon,
  isFilterActive,
  needsOptionSearch,
  panelLayout,
  persistedFilterKeys,
  toggleValue,
  type FilterChip,
  type FilterDef,
  type FilterOption,
} from "@/components/filters/filter-model";

/**
 * The SIDE PANEL presentation (Library, 2026-12-27): the SAME defs drawn open
 * in a card left of the list, once the page is wide enough. Nothing about the
 * filters changes — one `FilterDef` each, the same chips, badge and Clear.
 */
export interface FilterSidePanel {
  label: string;
  /** The section above the filters: the page's saved views. */
  top?: React.ReactNode;
  /** After the filters: a tier-1 control the panel has room for (Platforms). */
  bottom?: React.ReactNode;
  /** Chips for `bottom`'s control while the panel holds it. Never cleared. */
  chips?: readonly FilterChip[];
  /** What the panel sits beside. */
  children: React.ReactNode;
}

/**
 * THE filter surface. One primitive owns the whole thing — bar, dialog and
 * chips — the way `DataTable` owns a table: a page declares WHAT it filters by
 * and the shell decides how every part of it looks, so no two pages can drift
 * again. NEVER hand-roll a filter bar.
 *
 * THREE TIERS:
 *  1. the page's 2–4 always-visible controls (`tier1`), in the sticky bar;
 *  2. everything else — a declarative `FilterDef[]`, opened as a MASTER-DETAIL
 *     DIALOG (below), plus the count badge;
 *  3. the chips row, which appears under the bar only while tier-2 filters are
 *     on, with one "Clear filters".
 *
 * PRESENTATION (2026-09, replacing the F1/F2 popover panel + mobile Sheet):
 * the Filters button opens ONE centered Dialog — full-screen on a phone — that
 * lists the filters as settings-style rows (label · current selection ·
 * chevron). Opening a row goes one of two ways, decided automatically by
 * `filterDepth`: a SHORT option list drops a compact droplist anchored to the
 * row, and a long list or a custom def DRILLS the dialog to level 2 (a
 * check-list with a search box past `SEARCH_MIN_OPTIONS`, or the def's own
 * component). Selections apply IMMEDIATELY — "Done" only closes.
 *
 * The shell owns NO filter state — only what is open. Values come in on the
 * defs and go back out through their `onChange`, which the page maps to its
 * URL params through `useFilterParams` exactly as before.
 *
 * `toolbar` is for TABLE controls (Columns, CSV) and the Excluded toggle — a
 * data-scope switch that stays visible house-wide and is deliberately NOT a
 * filter, so Clear never touches it.
 */
export function FilterShell({
  filters,
  tier1,
  toolbar,
  notes,
  persistKeys,
  panelTitle = "Filters",
  side,
}: {
  filters: readonly FilterDef[];
  /**
   * Tier 1, rendered inline in the bar (it wraps on a phone; secondary view
   * controls fold into ⋯ there through `PhoneOverflow`, R-004).
   * `fullWidth` is kept for the controls that take it and is always false now
   * that there is no stacked sheet.
   */
  tier1?: (ctx: {
    fullWidth: boolean;
    /** Wrap a control the side panel also carries: gone from the bar while
     *  the panel shows it, back when the panel is closed or has no room. */
    inPanelClass: string;
  }) => React.ReactNode;
  /** The right-hand cluster: table controls + the Excluded toggle. */
  toolbar?: (ctx: { fullWidth: boolean }) => React.ReactNode;
  /** A full-width muted line under the controls — e.g. why a metric is locked. */
  notes?: React.ReactNode;
  /**
   * Extra URL params this page REMEMBERS (0049) although they aren't defs —
   * a page-owned control that is a filtering choice in everything but
   * placement, like Insights' "Analyze by" (`?by=`). `platforms` is the
   * built-in instance of the same idea; everything else must be declared,
   * because the writer sees every param a bar touches and a view control must
   * never be mistaken for a filter.
   */
  persistKeys?: readonly string[];
  panelTitle?: string;
  /** Draw the filters open beside the list on a wide page (see the type). */
  side?: FilterSidePanel;
}) {
  // The side panel is open until its button closes it — a view choice of this
  // visit, not a filter: never in the URL, never remembered.
  const [panelOpen, setPanelOpen] = useState(true);
  const panelId = useId();
  const count = activeFilterCount(filters);
  const chips = filterChips(filters);
  const clear = () => clearFilters(filters);
  // An empty state's "Clear filters" calls THIS Clear (D24, lib/filter-scope).
  useRegisterFilterScope(clear, count > 0);

  // Which of THIS page's params are remembered: every standard def (a custom
  // def, or one a page opts out of, is excluded) plus `platforms` — the tier-1
  // control every page shares, and the reason a zero-def page like Pacing
  // remembers anything at all. Declared with the filters, obeyed by the one
  // writer. See lib/filter-prefs.
  setPersistedKeys([
    "platforms",
    ...persistedFilterKeys(filters),
    ...(persistKeys ?? []),
  ]);

  const chip = (c: FilterChip, className?: string) => (
    <span
      key={c.key}
      className={cn(
        "inline-flex h-7 max-w-[16rem] shrink-0 items-center gap-1 rounded-full bg-module-soft-2 pl-3 pr-1 text-xs font-medium text-module-ink",
        className,
      )}
    >
      <span className="truncate" title={c.label}>
        {c.lead ? (
          <>
            {c.lead.prefix}
            <span className="inline-flex items-center gap-1">
              {c.lead.icon}
              {c.lead.value}
            </span>
          </>
        ) : (
          c.label
        )}
      </span>
      <button
        type="button"
        onClick={c.onRemove}
        aria-label={`Remove filter ${c.label}`}
        // A 16px ×: on touch an invisible ::after makes it a 32px target (R-036).
        className="relative shrink-0 rounded-full p-1 transition-colors hover:bg-module/20 pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
  const chipList = (
    <>
      {/* The panel's own control (Platforms) — first, so Clear sits right
          after the chips it clears. */}
      {panelOpen && side?.chips?.map((c) => chip(c, "hidden @5xl/main:inline-flex"))}
      {chips.map((c) => chip(c))}
      {chips.length > 0 && (
        <button
          type="button"
          onClick={clear}
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink"
        >
          <X className="h-3 w-3" />
          Clear filters
        </button>
      )}
    </>
  );

  const bar = (
    // PHONE (below sm, user-approved 2026-11-07, audit R-004): the bar is NOT
    // sticky — wrapped to three or four rows it covered a third of an 812px
    // screen — and the chips row is one sideways-scrolling line. Secondary
    // view/table controls fold into a ⋯ menu (`PhoneOverflow`). From sm up the
    // bar is unchanged. Full-bleed through the page gutter token (R-037).
    <div className="relative z-10 mx-[calc(var(--gutter)*-1)] space-y-2 bg-background/45 px-[var(--gutter)] py-3 backdrop-blur-xl sm:sticky sm:top-[var(--header)]">
      <div className="flex flex-wrap items-center gap-2">
        {tier1?.({
          fullWidth: false,
          inPanelClass: side && panelOpen ? "contents @5xl/main:hidden" : "contents",
        })}
        {/* ZERO-DEF PAGES (Attribution): the same bar
            with no Filters button and no chips row — consistency without a
            dead control. */}
        {filters.length > 0 && (
          <div className={side ? "contents @5xl/main:hidden" : "contents"}>
            <FilterDialog filters={filters} count={count} title={panelTitle} onClear={clear} />
          </div>
        )}
        {side && filters.length > 0 && (
          <button
            type="button"
            onClick={() => setPanelOpen((o) => !o)}
            aria-expanded={panelOpen}
            aria-controls={panelId}
            aria-label={count > 0 ? `${panelTitle}, ${count} active` : panelTitle}
            title={panelOpen ? "Hide the side panel" : "Show the side panel"}
            className={cn(filtersButtonClass(count > 0), "hidden @5xl/main:inline-flex")}
          >
            <FiltersButtonFace title={panelTitle} count={count} />
          </button>
        )}
        {/* Beside a side panel the chips share the bar's row (sm up). */}
        {side && (
          <div className="relative order-last flex w-full items-center gap-1.5 overflow-x-auto empty:hidden sm:order-none sm:contents">
            {chipList}
          </div>
        )}
        {toolbar && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {toolbar({ fullWidth: false })}
          </div>
        )}
      </div>

      {notes}

      {!side && chips.length > 0 && (
        // Phone: one sideways-scrolling line (`relative` keeps it a scroll box).
        <div className="relative mx-[calc(var(--gutter)*-1)] flex flex-nowrap items-center gap-1.5 overflow-x-auto px-[var(--gutter)] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {chipList}
        </div>
      )}
    </div>
  );

  if (!side) return bar;
  return (
    <>
      {bar}
      <div
        className={cn(
          "grid grid-cols-1 items-start gap-5",
          panelOpen && "@5xl/main:grid-cols-[19.75rem_minmax(0,1fr)]",
        )}
      >
        <aside
          id={panelId}
          aria-label={side.label}
          className={cn(
            panelClass({ padding: "none" }),
            "hidden divide-y divide-line",
            panelOpen && "@5xl/main:block",
          )}
        >
          {side.top && <section className="p-4">{side.top}</section>}
          <section className="space-y-4 p-4">
            <div className="flex h-6 items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-bold text-ink">
                <SlidersHorizontal aria-hidden className="h-3.5 w-3.5 text-ink-2" />
                {panelTitle}
              </h2>
              {count > 0 && (
                <button
                  type="button"
                  onClick={clear}
                  className="text-xs font-semibold text-module-ink hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
            {filters.map((def) => (
              <PanelFilter key={def.key} def={def} />
            ))}
            {side.bottom}
          </section>
        </aside>
        <div className="min-w-0">{side.children}</div>
      </div>
    </>
  );
}

/** One field of a side panel: its name, how many are picked, the choices. */
export function PanelField({
  label,
  count,
  tip,
  children,
}: {
  label: string;
  count: number;
  tip?: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id}>
      <div className="mb-2 flex items-center gap-1.5">
        <h3 id={id} className="text-xs font-semibold text-ink-2">
          {label}
        </h3>
        {count > 0 && (
          <Chip size="sm" tone="brand" className="tabular-nums">
            {count}
          </Chip>
        )}
        {tip}
      </div>
      {children}
    </div>
  );
}

/** A choice of a side panel, as a toggling pill. */
export function PanelPill({
  on,
  onToggle,
  label,
  disabled,
  icon,
  children,
}: {
  on: boolean;
  onToggle: () => void;
  /** The accessible name; also what is drawn unless `children` draws it. */
  label: string;
  disabled?: boolean;
  icon?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={children ? label : undefined}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "inline-flex h-[30px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        on
          ? "border-transparent bg-module-soft-2 font-semibold text-module-ink"
          : "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
      )}
    >
      {on && !icon && <Check aria-hidden className="h-3 w-3" />}
      {icon}
      {children ?? label}
    </button>
  );
}

/** A def, drawn open: pills for a short choice, a searchable list for a long one. */
function PanelFilter({ def }: { def: FilterDef }) {
  const [query, setQuery] = useState("");
  if (def.type === "custom") {
    return (
      <PanelField label={def.label} count={def.chips.length}>
        {def.render({ fullWidth: true })}
      </PanelField>
    );
  }
  const values = def.type === "multi" ? def.values : def.value === null ? [] : [def.value];
  const toggle = (value: string) => {
    if (def.type === "multi") def.onChange(toggleValue(def.values, value));
    else def.onChange(def.value === value ? null : value);
  };
  if (panelLayout(def) === "pills") {
    return (
      <PanelField label={def.label} count={values.length}>
        <div className="flex flex-wrap gap-1.5">
          {def.options.map((o) => (
            <PanelPill
              key={o.value}
              on={values.includes(o.value)}
              onToggle={() => toggle(o.value)}
              label={o.label}
              disabled={o.disabled}
              icon={o.icon}
            >
              {o.pill}
            </PanelPill>
          ))}
        </div>
      </PanelField>
    );
  }
  return (
    <PanelField label={def.label} count={values.length}>
      {def.options.length > 0 && (
        <div className="relative mb-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${def.label.toLowerCase()}`}
            aria-label={`Search ${def.label.toLowerCase()}`}
            className="h-[34px] w-full rounded-full border border-line bg-surface pl-8 pr-3 text-xs text-ink outline-none placeholder:text-ink-3 focus:border-brand"
          />
        </div>
      )}
      <div className="relative -mx-2 max-h-44 overflow-y-auto">
        <OptionList def={def} query={query} />
      </div>
    </PanelField>
  );
}

function filtersButtonClass(on: boolean): string {
  return cn(
    "inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors",
    on
      ? "border-transparent bg-module-soft-2 font-semibold text-module-ink"
      : "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
  );
}

function FiltersButtonFace({ title, count }: { title: string; count: number }) {
  return (
    <>
      <SlidersHorizontal className="h-3.5 w-3.5" />
      <span>{title}</span>
      {count > 0 && (
        <span className="inline-flex h-[1.1rem] min-w-[1.1rem] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold tabular-nums text-primary-foreground">
          {count}
        </span>
      )}
    </>
  );
}

/** The Filters button and its master-detail dialog. */
function FilterDialog({
  filters,
  count,
  title,
  onClear,
}: {
  filters: readonly FilterDef[];
  count: number;
  title: string;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  /** null = level 1; a def key = drilled into that filter. */
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const showIcons = anyFilterIcon(filters);
  const rowRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const detail = filters.find((d) => d.key === detailKey) ?? null;

  /** Back to level 1, with focus on the row we came from. */
  const closeDetail = useCallback(() => {
    const key = detailKey;
    setDetailKey(null);
    if (key) requestAnimationFrame(() => rowRefs.current.get(key)?.focus());
  }, [detailKey]);

  // Every opening starts at level 1.
  useEffect(() => {
    if (!open) setDetailKey(null);
  }, [open]);

  /** Arrow keys walk the rows; the dialog's trap handles the rest. */
  const onListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = filters
      .map((d) => rowRefs.current.get(d.key))
      .filter((el): el is HTMLButtonElement => !!el);
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (i === -1) return;
    e.preventDefault();
    const next = e.key === "ArrowDown" ? (i + 1) % rows.length : (i - 1 + rows.length) % rows.length;
    rows[next]!.focus();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* A real DialogTrigger, so closing returns focus to it — the last step
          of "focus returns to what you came from" at every depth. */}
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={count > 0 ? `${title}, ${count} active` : title}
          className={filtersButtonClass(count > 0)}
        >
          <FiltersButtonFace title={title} count={count} />
        </button>
      </DialogTrigger>

        <DialogContent
          showCloseButton={false}
          // Full-screen on a phone; a centered card from `sm` up.
          className={cn(
            "gap-0 overflow-hidden p-0 sm:max-w-md",
            "max-sm:inset-0 max-sm:h-[100dvh] max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none",
          )}
          // ESC has DEPTH: at level 2 it goes back, and only closes from level 1.
          onEscapeKeyDown={(e) => {
            if (detail) {
              e.preventDefault();
              closeDetail();
            }
          }}
        >
          {/* ONE flex column inside the dialog. DialogContent is a grid, and
              at full height its rows would distribute — leaving the header
              floating mid-screen on a phone. */}
          <div className="flex min-h-0 flex-col max-sm:h-full">
          {detail ? (
            <FilterDetail def={detail} onBack={closeDetail} />
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <DialogTitle className="text-sm font-medium text-ink">{title}</DialogTitle>
                <DialogDescription className="sr-only">
                  Choose filters. Changes apply immediately.
                </DialogDescription>
                <span className="text-[11px] text-ink-3">
                  {count === 0 ? "None applied" : `${count} applied`}
                </span>
              </div>

              <div
                className="relative min-h-0 flex-1 overflow-y-auto sm:max-h-[min(60vh,32rem)]"
                onKeyDown={onListKeyDown}
              >
                {filters.map((def) => (
                  <FilterListRow
                    key={def.key}
                    def={def}
                    // All rows reserve the icon slot or none do, so the labels
                    // line up whether or not every key has a mapping.
                    reserveIcon={showIcons}
                    ref={(el) => {
                      rowRefs.current.set(def.key, el);
                    }}
                    onDrill={() => setDetailKey(def.key)}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between border-t border-line px-4 py-3">
                <button
                  type="button"
                  onClick={onClear}
                  disabled={count === 0}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  <X className="h-3 w-3" />
                  Clear filters
                </button>
                {/* "Done" only CLOSES — every change applied the moment it was made. */}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition hover:brightness-95"
                >
                  Done
                </button>
              </div>
            </>
          )}
          </div>
        </DialogContent>
    </Dialog>
  );
}

/**
 * A level-1 row: the whole width is the target. A short option list opens its
 * droplist right here (the row is the popover's anchor); everything else
 * drills.
 */
const FilterListRow = function FilterListRow({
  def,
  onDrill,
  reserveIcon,
  ref,
}: {
  def: FilterDef;
  onDrill: () => void;
  /** Keep the leading slot even when THIS def has no icon (alignment). */
  reserveIcon: boolean;
  ref: (el: HTMLButtonElement | null) => void;
}) {
  const [openPopover, setOpenPopover] = useState(false);
  const drills = filterDepth(def) === "drill";
  const active = isFilterActive(def);
  const Icon = filterIcon(def);
  const valueIcon = filterValueIcon(def);

  const row = (
    <button
      type="button"
      ref={ref}
      onClick={drills ? onDrill : undefined}
      aria-haspopup={drills ? "dialog" : "listbox"}
      className="flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:-outline-offset-2"
    >
      {reserveIcon && (
        // Muted and fixed-width: the icon is a landmark for the row, not a
        // second signal — the summary on the right is what carries state.
        <span className="flex w-4 shrink-0 justify-center" aria-hidden>
          {Icon && <Icon className="h-3.5 w-3.5 text-ink-3" />}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-xs text-ink">{def.label}</span>
      <span
        className={cn("max-w-[10rem] truncate text-xs", active ? "text-ink-2" : "text-ink-3")}
        title={filterSummary(def)}
      >
        {valueIcon && <span className="mr-1.5">{valueIcon}</span>}
        {filterSummary(def)}
      </span>
      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden />
    </button>
  );

  // A custom def always drills, so past here the def has options.
  if (drills || def.type === "custom") return row;

  return (
    <Popover open={openPopover} onOpenChange={setOpenPopover}>
      <PopoverTrigger asChild>{row}</PopoverTrigger>
      {/* Anchored to the row, over the dialog. A multi keeps it open per
          toggle; outside-click and ESC dismiss the popover ALONE. */}
      <PopoverContent align="end" side="bottom" className="w-56 p-1">
        <OptionList def={def} />
      </PopoverContent>
    </Popover>
  );
};

/** Level 2: one filter, the whole dialog. */
function FilterDetail({ def, onBack }: { def: FilterDef; onBack: () => void }) {
  const [query, setQuery] = useState("");
  const backRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const withSearch = needsOptionSearch(def);

  useEffect(() => {
    // The search box takes focus when there is one; otherwise Back does, so
    // the level always opens somewhere sensible.
    if (withSearch) searchRef.current?.focus();
    else backRef.current?.focus();
  }, [withSearch]);

  return (
    <div className="flex min-h-0 flex-col motion-safe:animate-in motion-safe:slide-in-from-right-2 motion-safe:duration-150 max-sm:h-full">
      <div className="flex items-center gap-2 border-b border-line px-2 py-2">
        <button
          type="button"
          ref={backRef}
          onClick={onBack}
          aria-label="Back to filters"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
          {def.label}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {def.label} options. Changes apply immediately; Escape goes back.
        </DialogDescription>
        {isFilterActive(def) && (
          <button
            type="button"
            onClick={() => {
              if (def.type === "multi") def.onChange([]);
              else if (def.type === "single") def.onChange(null);
              else def.onClear();
            }}
            className="rounded-md px-2 py-1 text-[11px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
          >
            Clear
          </button>
        )}
      </div>

      {def.type === "custom" ? (
        <div className="relative min-h-0 flex-1 overflow-y-auto p-4">{def.render({ fullWidth: true })}</div>
      ) : (
        <>
          {withSearch && (
            <div className="relative border-b border-line px-3 py-2">
              <Search
                className="pointer-events-none absolute left-5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
                aria-hidden
              />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${def.label.toLowerCase()}…`}
                aria-label={`Search ${def.label}`}
                className="h-9 w-full rounded-md border border-line bg-surface-2 pl-8 pr-3 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-brand"
              />
            </div>
          )}
          <div className="relative min-h-0 flex-1 overflow-y-auto p-1 max-sm:max-h-none sm:max-h-[min(50vh,24rem)]">
            <OptionList def={def} query={query} />
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The option check-list — the SAME renderer for a droplist and a drilled
 * level, so a filter reads identically at either depth.
 */
function OptionList({
  def,
  query = "",
}: {
  def: Exclude<FilterDef, { type: "custom" }>;
  query?: string;
}) {
  const values = def.type === "multi" ? def.values : def.value === null ? [] : [def.value];
  const toggle = (value: string) => {
    if (def.type === "multi") def.onChange(toggleValue(def.values, value));
    else def.onChange(def.value === value ? null : value);
  };
  const q = query.trim().toLowerCase();
  const shown: readonly FilterOption[] = q
    ? def.options.filter((o) => o.label.toLowerCase().includes(q))
    : def.options;

  if (def.options.length === 0) {
    return (
      <p className="px-3 py-2 text-[11px] text-ink-3">
        {(def.type === "multi" ? def.emptyHint : undefined) ?? "Nothing to choose yet"}
      </p>
    );
  }
  if (shown.length === 0) {
    return <p className="px-3 py-2 text-[11px] text-ink-3">Nothing matches that.</p>;
  }

  return (
    <>
      {def.type === "multi" && def.header && <div className="px-2 pb-2 pt-1">{def.header}</div>}
      {shown.map((o) => {
        const checked = values.includes(o.value);
        return (
          <label
            key={o.value}
            className={cn(
              "flex cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] transition-colors",
              o.disabled ? "cursor-not-allowed opacity-50" : "hover:bg-surface-2",
            )}
          >
            <Checkbox
              checked={checked}
              disabled={o.disabled}
              onCheckedChange={() => toggle(o.value)}
              className="size-4"
            />
            {o.dot && (
              <span
                aria-hidden
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: o.dot }}
              />
            )}
            {o.icon}
            <span className="min-w-0 flex-1 truncate text-ink-2">{o.label}</span>
            {o.hint && <span className="shrink-0 text-[10px] text-ink-2">{o.hint}</span>}
          </label>
        );
      })}
      {def.type === "multi" && def.note && (
        <p className="px-2 py-1 text-[10px] text-ink-2">{def.note}</p>
      )}
    </>
  );
}
