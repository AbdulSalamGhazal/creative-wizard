"use client";

import { useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { usePathname, useRouter } from "@/lib/brand-nav";
import { useNavTransition } from "@/lib/nav-progress";
import { cn } from "@/lib/utils";

/** The arrow itself: a row that opens in place, whoever holds the open state. */
export function RowToggle({
  open,
  noun,
  onToggle,
}: {
  open: boolean;
  /** What the row opens to ("days", "SKUs"). */
  noun: string;
  onToggle: () => void;
}) {
  const label = `${open ? "Close" : "Open"} ${noun}`;
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className="-ml-1 inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-ink-3 hover:bg-surface-3 hover:text-ink"
    >
      <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
    </button>
  );
}

/**
 * "Break down by" (2026-12): a row's open/close arrow. Opening is a server
 * render — the page reads the split for that ONE row (`?open=<id>`), so this
 * is a real navigation (a history entry: Back closes it), unlike the tables'
 * shallow sort and column writes.
 */
export function RowSplitToggle({ id, noun }: { id: string; noun: string }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [, startNav] = useNavTransition();
  const open = searchParams.get("open") === id;
  return (
    <RowToggle
      open={open}
      noun={noun}
      onToggle={() => {
        const next = new URLSearchParams(searchParams.toString());
        if (open) next.delete("open");
        else next.set("open", id);
        startNav(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }));
      }}
    />
  );
}
