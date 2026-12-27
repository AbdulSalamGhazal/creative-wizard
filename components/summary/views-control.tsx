"use client";

import { pillClass } from "@/components/filters/filter-pill";
import { useCallback, useRef, useState } from "react";
import { useNavTransition } from "@/lib/nav-progress";
import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/lib/brand-nav";
import { toast } from "sonner";
import { Bookmark, Check, Plus, Star, Trash2, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn, REVEAL_ON_HOVER } from "@/lib/utils";
import {
  createSummaryView,
  deleteSummaryView,
  setDefaultView,
} from "@/app/actions/summary-view";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { SummaryViewRow } from "@/db/queries/summary-views";
import { FILTERS_EXPLICIT_PARAM, VIEW_MARKER_PARAM } from "@/lib/filter-keys";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";

interface Props {
  views: SummaryViewRow[];
  currentUserId: string;
  isAdmin: boolean;
  /** View namespace — views are saved/listed per (user, page). */
  page?: string;
  /** Label for the "clear / ignore default" escape (noun varies per page). */
  clearLabel?: string;
}

/** Non-filter params that shouldn't be saved into or compared against a view. */
// `open` (the row showing its split) is never part of a view — the same list
// as `TRANSIENT_VIEW_PARAMS`.
const TRANSIENT_PARAMS = new Set(["view", VIEW_MARKER_PARAM, FILTERS_EXPLICIT_PARAM, "open"]);

/** Order-independent comparison of two query strings, ignoring transient params. */
function sameQuery(a: string, b: string): boolean {
  const norm = (s: string) => {
    const p = new URLSearchParams(s);
    const entries = [...p.entries()]
      .filter(([k]) => !TRANSIENT_PARAMS.has(k))
      .sort(([ak, av], [bk, bv]) =>
        ak === bk ? av.localeCompare(bv) : ak.localeCompare(bk),
      );
    return entries.map(([k, v]) => `${k}=${v}`).join("&");
  };
  return norm(a) === norm(b);
}

/** Strip transient params (e.g. the `view=none` escape) from a query string. */
function cleanQuery(s: string): string {
  const p = new URLSearchParams(s);
  for (const k of TRANSIENT_PARAMS) p.delete(k);
  return p.toString();
}

/** How long a deleted view can be brought back — the comment delete's window. */
const VIEW_UNDO_MS = 8_000;

/**
 * Saved views: YOUR views of this page (they are private), applied on click,
 * with save, default and delete. Stored config is the raw query string, so
 * whatever filters/columns/sort exist now or later are captured automatically.
 *
 * One body, two places: the bar's View pill opens it in a popover
 * (`ViewsControl`); a page with a side panel draws it open (`ViewsPanel`).
 */
export function ViewsControl(props: Props) {
  const [open, setOpen] = useState(false);
  const currentQuery = useSearchParams().toString();
  const activeView = props.views.find((v) => sameQuery(v.query, currentQuery));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={pillClass(!!activeView)}
        >
          <Bookmark className="w-3.5 h-3.5" />
          <span>View</span>
          <span className={cn("max-w-[140px] truncate font-semibold", !activeView && "text-ink")}>
            {activeView ? activeView.name : "Unsaved"}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        <ViewsBody {...props} onNavigate={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** The same views, drawn open as a side panel's first section. */
export function ViewsPanel(props: Props) {
  return <ViewsBody {...props} inPanel />;
}

function ViewsBody({
  views,
  currentUserId,
  isAdmin,
  page = "summary",
  clearLabel = "Show all creatives (ignore default)",
  inPanel = false,
  onNavigate,
}: Props & {
  /** Drawn open in a side panel: actions always visible, save behind a button. */
  inPanel?: boolean;
  /** A view was picked — the popover closes. */
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // The panel asks for a name only once "Save current view" is pressed.
  const [naming, setNaming] = useState(!inPanel);
  const [name, setName] = useState("");
  const [isPending, startTransition] = useNavTransition();

  const currentQuery = searchParams.toString();
  const savableQuery = cleanQuery(currentQuery);
  const activeView = views.find((v) => sameQuery(v.query, currentQuery));
  const inNoViewMode = searchParams.get("view") === "none";
  const hasDefault = views.some((v) => v.isDefault);

  const applyView = useCallback(
    (query: string, viewId: string) => {
      onNavigate?.();
      const clean = cleanQuery(query);
      if (clean === "") {
        // An "all creatives" view (no filters/columns/sort) resolves to a bare
        // /summary. When a default exists the server redirects a bare /summary
        // straight back to that default — so the view would appear to "bounce
        // back" and never apply. ALWAYS route through ?view=none (the same
        // escape "Show all" uses): the param is stripped by cleanQuery/sameQuery
        // so it's harmless when no default exists, and routing through it
        // unconditionally removes the dependency on a possibly-stale `hasDefault`
        // (a flakiness source right after toggling a default).
        startTransition(() =>
          router.push(`${pathname}?view=none&${VIEW_MARKER_PARAM}=${viewId}`, { scroll: false }),
        );
        return;
      }
      // The marker rides along so the server skips remembered filters: an
      // applied view owns the whole filter state, including what it leaves out.
      startTransition(() =>
        router.push(`${pathname}?${clean}&${VIEW_MARKER_PARAM}=${viewId}`, { scroll: false }),
      );
    },
    [onNavigate, pathname, router, startTransition],
  );

  const saving = useRef(false);
  const save = () => {
    const trimmed = name.trim();
    // An in-flight guard (W1-13): the Enter key bypassed the disabled button,
    // so a second Enter before the first answer saved twice ("Saved view" then
    // "already have a view with that name").
    if (!trimmed || saving.current) return;
    saving.current = true;
    startTransition(async () => {
      try {
        const res = await safeAction(() =>
          createSummaryView({
            name: trimmed,
            query: savableQuery,
            page,
          }),
        );
        if (!res.ok) {
          // The typed name stays in the box.
          toastActionFailure(res, "Couldn't save view");
          return;
        }
        // The action revalidated: the list arrived with the new view in it.
        toast.success(`Saved view “${trimmed}”`);
        setName("");
        if (inPanel) setNaming(false);
      } finally {
        saving.current = false;
      }
    });
  };

  /**
   * A view is RECOVERABLE — it is a name and a query string, and this control
   * holds both — so deleting one is an Undo toast, not a confirm (D23,
   * ux-standards "Economy"). Undo re-creates it from the client's copy (a new
   * id; the same name, query and page) and restores it as the default if it
   * was one. No schema change: nothing soft-deletes.
   */
  const remove = (view: SummaryViewRow) => {
    startTransition(async () => {
      const res = await safeAction(() => deleteSummaryView(view.id));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't delete view");
        return;
      }
      toast.success(`Deleted “${view.name}”`, {
        duration: VIEW_UNDO_MS,
        action: { label: "Undo", onClick: () => restore(view) },
      });
    });
  };

  const restore = (view: SummaryViewRow) => {
    startTransition(async () => {
      const res = await safeAction(() =>
        createSummaryView({ name: view.name, query: view.query, page }),
      );
      if (!res.ok) {
        toastActionFailure(res, "Couldn't restore view");
        return;
      }
      if (view.isDefault && res.id) {
        const id = res.id;
        const def = await safeAction(() => setDefaultView(id));
        if (!def.ok) toastActionFailure(def, "Restored, but couldn't make it the default");
      }
      toast.success(`Restored “${view.name}”`);
    });
  };

  const toggleDefault = (id: string, viewName: string, currentlyDefault: boolean) => {
    startTransition(async () => {
      const res = await safeAction(() => setDefaultView(id));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't change default");
        return;
      }
      toast.success(
        currentlyDefault
          ? `“${viewName}” is no longer the default`
          : `“${viewName}” is now the default view`,
      );
    });
  };

  return (
    <div className="space-y-2">
        {inPanel ? (
          <div className="flex h-6 items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-2 text-sm font-bold text-ink">
              <Bookmark aria-hidden className="h-3.5 w-3.5 text-ink-2" />
              Saved views
            </h2>
            <span className="text-xs text-ink-2">Private to you</span>
          </div>
        ) : (
          <div className="px-1 text-label text-ink-3">
            Saved views
          </div>
        )}

        {views.length === 0 ? (
          <p className={cn(inPanel ? "text-xs text-ink-2" : "px-1 text-[11px] text-ink-3")}>
            No saved views yet. Configure filters and columns, then save this
            setup.
          </p>
        ) : (
          <div className="max-h-64 overflow-y-auto space-y-0.5">
            {views.map((v) => {
              const isActive = activeView?.id === v.id;
              const canDelete = v.ownerUserId === currentUserId || isAdmin;
              return (
                <div
                  key={v.id}
                  className={cn(
                    "group flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors",
                    inPanel && "text-[13px]",
                    isActive
                      ? inPanel
                        ? "bg-module-soft font-semibold text-ink"
                        : "bg-brand-soft text-ink"
                      : "hover:bg-surface-2 text-ink-2",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => applyView(v.query, v.id)}
                    aria-current={isActive ? "true" : undefined}
                    className="flex items-center gap-2 flex-1 min-w-0 text-left"
                  >
                    {/* The panel's tinted row already says which one is on. */}
                    {inPanel ? null : isActive ? (
                      <Check className="w-3.5 h-3.5 text-brand shrink-0" />
                    ) : (
                      <Bookmark className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                    )}
                    <span className="flex flex-col min-w-0">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate text-ink">{v.name}</span>
                        {v.isDefault && !inPanel && (
                          <Chip size="sm" tone="brand">
                            Default
                          </Chip>
                        )}
                      </span>
                      {v.ownerName && !inPanel && (
                        <span className="truncate text-[10px] text-ink-2">
                          {v.ownerName}
                        </span>
                      )}
                    </span>
                  </button>
                  {/* Make / unset default — star toggle */}
                  <button
                    type="button"
                    onClick={() => toggleDefault(v.id, v.name, v.isDefault)}
                    disabled={isPending}
                    className={cn(
                      "shrink-0 transition-colors",
                      v.isDefault
                        ? inPanel ? "text-warn" : "text-brand"
                        : ["text-ink-3 hover:text-ink", !inPanel && REVEAL_ON_HOVER],
                    )}
                    title={
                      v.isDefault
                        ? "Default view — click to unset"
                        : "Set as default view"
                    }
                    aria-label={
                      v.isDefault ? `Unset ${v.name} as default` : `Set ${v.name} as default`
                    }
                  >
                    <Star
                      className="w-3.5 h-3.5"
                      fill={v.isDefault ? "currentColor" : "none"}
                    />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => remove(v)}
                      disabled={isPending}
                      className={cn("shrink-0 text-ink-3 hover:text-neg", !inPanel && REVEAL_ON_HOVER)}
                      aria-label={`Delete ${v.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Save current configuration */}
        <div className={cn("space-y-1.5", !inPanel && "border-t border-line pt-2")}>
          {!inPanel && (
            <div className="px-1 text-[10px] text-ink-2">
              Save the current filters, columns, and sort as a new view.
            </div>
          )}
          {!naming && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="w-full"
              title="Save the current filters, columns, and sort as a new view"
              onClick={() => setNaming(true)}
            >
              <Plus className="h-3.5 w-3.5" /> Save current view
            </Button>
          )}
          {naming && <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  save();
                } else if (e.key === "Escape" && inPanel) {
                  setNaming(false);
                }
              }}
              autoFocus={inPanel}
              aria-label="View name"
              placeholder="View name…"
              maxLength={120}
              className="h-8 flex-1 min-w-0 rounded-md border border-line bg-surface px-2.5 text-xs text-ink placeholder:text-ink-3 outline-none focus:border-brand"
            />
            <button
              type="button"
              onClick={save}
              disabled={isPending || name.trim() === ""}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-md bg-module-soft-2 text-xs font-semibold text-module-ink hover:bg-module-soft transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5" />
              Save
            </button>
          </div>}
          {currentQuery.length > 0 && !(inNoViewMode && savableQuery === "") && (
            <button
              type="button"
              onClick={() => {
                onNavigate?.();
                // Always route through ?view=none: a bare /summary would
                // redirect back to a default if one exists, and the param is
                // harmless (stripped by cleanQuery/sameQuery) when none does.
                startTransition(() => router.push(`${pathname}?view=none`, { scroll: false }));
              }}
              className="inline-flex items-center gap-1 text-[11px] text-ink-3 hover:text-ink transition-colors px-1"
            >
              <X className="w-3 h-3" />
              {hasDefault ? clearLabel : "Clear view"}
            </button>
          )}
        </div>
    </div>
  );
}
