"use client";

import { CirclePause, CirclePlay, CircleX, Sparkles, type LucideIcon } from "lucide-react";
import Link from "@/components/nav/link";
import { useSearchParams } from "next/navigation";
import { usePathname } from "@/lib/brand-nav";
import {
  CREATIVE_STATUSES,
  STATUS_DOT,
  STATUS_LABEL,
  type CreativeStatus,
  type CreativeStatusBreakdown,
} from "@/lib/creative-status";
import { cn } from "@/lib/utils";
import { panelClass } from "@/components/ui/panel";

const csv = (v: string | null): string[] =>
  v ? v.split(",").filter(Boolean) : [];

const STATUS_ICON: Record<CreativeStatus, LucideIcon> = {
  new: Sparkles,
  active: CirclePlay,
  pause: CirclePause,
  terminated: CircleX,
};

/**
 * The Library's four status tiles (Studio, 2026-12-25): a count per status,
 * each a click-to-toggle filter, beside the coverage card. They describe the
 * list under them and move when the filters move.
 *
 * The counts are a FACET: they come from the listing's own rows with every
 * filter applied EXCEPT the status filter, so the tiles stay toggleable
 * (selecting "Active" doesn't zero the other three) and can never disagree
 * with the rows below them.
 *
 * The per-platform row was REMOVED in 2026-09 (user decision) — the platform
 * filter in the bar does that job, and the grid of 20 counts was noise.
 */
export function CreativeStatusSummary({
  breakdown,
  alone = false,
}: {
  breakdown: CreativeStatusBreakdown;
  /** No coverage card beside it (an empty list): one row, not a square. */
  alone?: boolean;
}) {
  const { general } = breakdown;
  const pathname = usePathname();
  const sp = useSearchParams();
  const curStatuses = csv(sp.get("statuses"));

  const hrefFor = (statuses: string[]): string => {
    const next = new URLSearchParams(sp.toString());
    if (statuses.length) next.set("statuses", statuses.join(","));
    else next.delete("statuses");
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  return (
    <div className={cn("grid grid-cols-2 gap-3", alone && "@2xl/main:grid-cols-4")}>
      {CREATIVE_STATUSES.map((s) => {
        const active = curStatuses.length === 1 && curStatuses[0] === s;
        const Icon = STATUS_ICON[s];
        return (
          <Link
            key={s}
            href={active ? hrefFor([]) : hrefFor([s])}
            scroll={false}
            aria-pressed={active}
            className={cn(
              panelClass({ padding: "none" }),
              "flex items-center gap-3 p-4 transition-shadow hover:shadow-2",
              active && "ring-2 ring-brand",
            )}
          >
            <span
              aria-hidden
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md"
              style={{
                color: STATUS_DOT[s],
                background: `color-mix(in srgb, ${STATUS_DOT[s]} 14%, transparent)`,
              }}
            >
              <Icon className="h-[18px] w-[18px]" />
            </span>
            <span className="min-w-0">
              <span className="block text-2xl font-bold leading-tight tracking-tight tabular-nums text-ink">
                {general[s]}
              </span>
              <span className="block truncate text-xs text-ink-2">{STATUS_LABEL[s]}</span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}
