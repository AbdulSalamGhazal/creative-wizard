"use client";

import { useState, type ReactNode } from "react";
import { Check, ChevronDown, CircleCheckBig, Columns3, CopyPlus, Eye, Loader2, Pencil, Plus, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { VersionRow } from "@/db/queries/price-structure";
import { toastActionFailure } from "@/lib/action-toast";
import { monthDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ClashDialog, CompareDialog, DeleteScenarioDialog, MakeLiveDialog, NewScenarioDialog, RenameDialog } from "./setup-dialogs";
import { SetupBarSkeleton } from "./lab/lab-skeleton";
import { useVersion, type SaveState } from "./version-provider";

type Window = "new" | "rename" | "delete" | "live" | "compare";

/**
 * The module's setup row (2026-12-25): which setup is open, live or a
 * scenario, and everything done to one, then the save status. Under the title
 * of the Lab and Plan, which add their own controls to it. There is no
 * Settings button (2026-12-05): VAT is fixed at 15% with prices including it,
 * and the USD → SAR and delivery rates are the brand's, set on Admin → Brands.
 */
export function SetupBar({ children, tools }: { children?: ReactNode; tools?: ReactNode }) {
  const { access, versions, open, stored, live, saveState, switchTo, create, retry } = useVersion();
  const [window, setWindow] = useState<Window | null>(null);
  const scenarios = versions.filter((v) => v.id !== live?.id);
  const isLive = stored !== null && stored.liveSince !== null;
  const mayRename = isLive ? access.live : access.edit;
  const show = (w: Window) => ({ open: window === w, onOpenChange: (on: boolean) => setWindow(on ? w : null) });

  const duplicate = async () => {
    if (!stored) return;
    const res = await create({ name: "", notes: stored.notes, from: { kind: "copy", id: stored.id } });
    if (!res.ok) {
      toastActionFailure(res, "Couldn't save the scenario");
      return;
    }
    toast.success(`Saved “${res.version.name}”`);
    switchTo(res.version.id);
  };

  // The tab is still settling on a setup: no name to show, nothing to say about saving.
  if (!open) return <SetupBarSkeleton />;

  const item = (v: VersionRow) => (
    <DropdownMenuItem key={v.id} onSelect={() => v.id !== open?.id && switchTo(v.id)} className="items-start text-xs">
      <Check className={cn("mt-0.5 size-3.5", v.id !== open?.id && "invisible")} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate" dir="auto" title={v.name}>
          {v.name}
        </span>
        {v.notes && (
          <span className="block truncate text-[11px] text-ink-2" dir="auto" title={v.notes}>
            {v.notes}
          </span>
        )}
      </span>
      {v.id === open?.id && <span className="sr-only">Open</span>}
    </DropdownMenuItem>
  );

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="secondary" className="max-w-full rounded-full pl-2 pr-4 sm:max-w-[22rem]" aria-label={`Setup: ${open?.name ?? ""}${isLive ? ", live" : ""}`}>
            {isLive ? <Chip tone="pos">Live</Chip> : <Chip>Scenario</Chip>}
            <span className="truncate" dir="auto">
              {open?.name ?? "Setup"}
            </span>
            <ChevronDown className="opacity-60" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[min(18rem,calc(100vw-2rem))]">
          {live && (
            <>
              <DropdownMenuLabel className="text-[11px] font-normal text-ink-2">Live</DropdownMenuLabel>
              {item(live)}
            </>
          )}
          {scenarios.length > 0 && (
            <>
              <DropdownMenuLabel className="text-[11px] font-normal text-ink-2">Scenarios</DropdownMenuLabel>
              {scenarios.map(item)}
            </>
          )}
          {(access.edit || versions.length > 1) && <DropdownMenuSeparator />}
          {access.edit && (
            <DropdownMenuItem className="text-xs" onSelect={() => setWindow("new")}>
              <Plus aria-hidden /> New scenario
            </DropdownMenuItem>
          )}
          {versions.length > 1 && (
            <DropdownMenuItem className="text-xs" onSelect={() => setWindow("compare")}>
              <Columns3 aria-hidden /> Compare setups
            </DropdownMenuItem>
          )}
          {stored && (mayRename || access.edit || (access.live && !isLive)) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="truncate text-[11px] font-normal text-ink-2" dir="auto">
                {stored.name}
              </DropdownMenuLabel>
              {!isLive && access.live && (
                <DropdownMenuItem className="text-xs" onSelect={() => setWindow("live")}>
                  <CircleCheckBig aria-hidden /> Make live
                </DropdownMenuItem>
              )}
              {mayRename && (
                <DropdownMenuItem className="text-xs" onSelect={() => setWindow("rename")}>
                  <Pencil aria-hidden /> Name and note
                </DropdownMenuItem>
              )}
              {access.edit && (
                <DropdownMenuItem className="text-xs" onSelect={() => void duplicate()}>
                  <CopyPlus aria-hidden /> Duplicate
                </DropdownMenuItem>
              )}
              {!isLive && access.edit && (
                <DropdownMenuItem variant="destructive" className="text-xs" onSelect={() => setWindow("delete")}>
                  <Trash2 aria-hidden /> Delete
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {children}
      {stored && (isLive || stored.updatedByName) && (
        <span className="hidden text-xs text-ink-2 @3xl/main:inline">
          {isLive && `live since ${monthDay(stored.liveSince!.slice(0, 10))}`}
          {isLive && stored.updatedByName && " · "}
          {stored.updatedByName && (
            <>
              saved by <bdi>{stored.updatedByName}</bdi>
            </>
          )}
        </span>
      )}
      {access.edit || access.live ? (
        <SaveStatus state={saveState} onRetry={retry} />
      ) : (
        <span className="inline-flex items-center gap-1 text-xs text-ink-2" title="You can open every page; editing needs the Edit permission.">
          <Eye className="size-3.5" aria-hidden /> Read-only
        </span>
      )}
      {tools && <div className="ml-auto flex flex-wrap items-center gap-2">{tools}</div>}
      <NewScenarioDialog {...show("new")} />
      <RenameDialog {...show("rename")} />
      <DeleteScenarioDialog {...show("delete")} />
      <MakeLiveDialog {...show("live")} />
      <CompareDialog {...show("compare")} />
      <ClashDialog />
    </div>
  );
}

/** "Compare setups" as the Lab's own button; the setup menu holds it on every page. */
export function CompareSetupsButton() {
  const { versions } = useVersion();
  const [open, setOpen] = useState(false);
  if (versions.length < 2) return null;
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <Columns3 aria-hidden /> Compare setups
      </Button>
      <CompareDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

const STATUS: Record<SaveState, { text: string; icon: React.ReactNode; className: string }> = {
  saved: { text: "Saved", icon: <Check className="size-3" aria-hidden />, className: "text-ink-2" },
  dirty: { text: "Saving…", icon: <Loader2 className="size-3 animate-spin" aria-hidden />, className: "text-ink-2" },
  saving: { text: "Saving…", icon: <Loader2 className="size-3 animate-spin" aria-hidden />, className: "text-ink-2" },
  retrying: {
    text: "Couldn't save, retrying",
    icon: <RefreshCw className="size-3 animate-spin" aria-hidden />,
    className: "text-warn",
  },
  failed: { text: "Couldn't save", icon: <TriangleAlert className="size-3" aria-hidden />, className: "text-neg" },
};

function SaveStatus({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  const meta = STATUS[state];
  const content = (
    <>
      {meta.icon}
      {meta.text}
    </>
  );
  if (state === "failed") {
    return (
      <button
        type="button"
        onClick={onRetry}
        className={cn("inline-flex items-center gap-1 text-xs underline-offset-2 hover:underline", meta.className)}
      >
        {content} · retry
      </button>
    );
  }
  return (
    <span role="status" aria-live="polite" className={cn("inline-flex items-center gap-1 text-xs", meta.className)}>
      {content}
    </span>
  );
}
