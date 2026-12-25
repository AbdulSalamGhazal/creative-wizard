"use client";

import { useState } from "react";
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
import { cn } from "@/lib/utils";
import { ClashDialog, CompareDialog, DeleteScenarioDialog, MakeLiveDialog, NewScenarioDialog, RenameDialog } from "./setup-dialogs";
import { useVersion, type SaveState } from "./version-provider";

type Window = "new" | "rename" | "delete" | "live" | "compare";

/**
 * The module's header control (2026-12-25): which setup is open, live or a
 * scenario, and everything done to one. Sits in every page header's right
 * slot beside the save status. There is no Settings button (2026-12-05): VAT
 * is fixed at 15% with prices including it, and the USD → SAR and delivery
 * rates are the brand's, set on Configuration → Brands.
 */
export function VersionBar() {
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
    <div className="flex flex-wrap items-center justify-end gap-2">
      {access.edit || access.live ? (
        <SaveStatus state={saveState} onRetry={retry} />
      ) : (
        <span className="inline-flex items-center gap-1 text-[11px] text-ink-3" title="You can open every page; editing needs the Edit permission.">
          <Eye className="size-3" aria-hidden /> Read-only
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="sm" variant="outline" className="h-8 max-w-[18rem] text-xs" aria-label={`Setup: ${open?.name ?? ""}${isLive ? ", live" : ""}`}>
            {isLive ? <Chip tone="pos">Live</Chip> : <Chip>Scenario</Chip>}
            <span className="truncate" dir="auto">
              {open?.name ?? "Setup"}
            </span>
            <ChevronDown className="text-ink-3" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[min(18rem,calc(100vw-2rem))]">
          {live && (
            <>
              <DropdownMenuLabel className="text-[11px] font-normal text-ink-3">Live</DropdownMenuLabel>
              {item(live)}
            </>
          )}
          {scenarios.length > 0 && (
            <>
              <DropdownMenuLabel className="text-[11px] font-normal text-ink-3">Scenarios</DropdownMenuLabel>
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
              <DropdownMenuLabel className="truncate text-[11px] font-normal text-ink-3" dir="auto">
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
      <NewScenarioDialog {...show("new")} />
      <RenameDialog {...show("rename")} />
      <DeleteScenarioDialog {...show("delete")} />
      <MakeLiveDialog {...show("live")} />
      <CompareDialog {...show("compare")} />
      <ClashDialog />
    </div>
  );
}

const STATUS: Record<SaveState, { text: string; icon: React.ReactNode; className: string }> = {
  saved: { text: "Saved", icon: <Check className="size-3" aria-hidden />, className: "text-ink-3" },
  dirty: { text: "Saving…", icon: <Loader2 className="size-3 animate-spin" aria-hidden />, className: "text-ink-3" },
  saving: { text: "Saving…", icon: <Loader2 className="size-3 animate-spin" aria-hidden />, className: "text-ink-3" },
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
        className={cn("inline-flex items-center gap-1 text-[11px] underline-offset-2 hover:underline", meta.className)}
      >
        {content} · retry
      </button>
    );
  }
  return (
    <span role="status" aria-live="polite" className={cn("inline-flex items-center gap-1 text-[11px]", meta.className)}>
      {content}
    </span>
  );
}
