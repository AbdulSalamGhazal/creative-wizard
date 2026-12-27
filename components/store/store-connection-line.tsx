"use client";

import { ArrowRight } from "lucide-react";
import Link from "@/components/nav/link";
import { InfoTip } from "@/components/ui/info-tip";
import { panelClass } from "@/components/ui/panel";
import { StatusDot } from "@/components/ui/status-dot";
import { dateTimeLabel, int, relativeTime } from "@/lib/format";
import { useNow } from "@/components/layout/server-render";
import { cn } from "@/lib/utils";
import type { StoreConnectionStatus } from "@/db/queries/store-connector";

/** No order event for this long reads as "delayed". */
export const CONNECTION_QUIET_MS = 6 * 60 * 60 * 1000;

export type ConnectionState = "waiting" | "live" | "delayed";

/** Pure, so the three states are testable without a clock. */
export function connectionState(
  s: Pick<StoreConnectionStatus, "lastEventAt" | "lastPullError">,
  nowMs: number,
): ConnectionState {
  if (s.lastPullError) return "delayed";
  if (!s.lastEventAt) return "waiting";
  return nowMs - new Date(s.lastEventAt).getTime() > CONNECTION_QUIET_MS ? "delayed" : "live";
}

const DOT: Record<ConnectionState, string> = {
  waiting: "var(--ink-3)",
  live: "var(--pos)",
  delayed: "var(--warn)",
};

const STATE_WORD: Record<ConnectionState, string> = {
  waiting: "Connected, no orders received yet",
  live: "Receiving orders",
  delayed: "Delayed",
};

/**
 * The Salla feed's strip under the Orders title: a dot (the state), when
 * the last order arrived, how many came today. Rendered only for a brand
 * linked to a store — an unlinked brand's page is exactly as it was.
 */
export function StoreConnectionLine({
  status,
  settingsHref,
}: {
  status: StoreConnectionStatus;
  /** The order fields, for people who may open them; else no link. */
  settingsHref?: string;
}) {
  const now = useNow();
  const state = connectionState(status, now);
  const parts = [
    status.lastEventAt ? `last order ${relativeTime(status.lastEventAt, now)}` : "waiting for the first order",
  ];
  if (status.ordersToday > 0) parts.push(`${int(status.ordersToday)} today`);
  if (status.lastPullError) parts.push("catch-up failed");

  return (
    <div
      className={cn(
        panelClass({ padding: "none" }),
        "flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5 text-xs tabular-nums text-ink-2",
      )}
    >
      <StatusDot color={DOT[state]} label={STATE_WORD[state]} dotOnly />
      <span className="sr-only">{STATE_WORD[state]}.</span>
      <span className="font-bold text-ink">
        {/* A failed catch-up is said on its own beside orders still arriving. */}
        {state === "delayed" && !status.lastPullError ? "Salla is delayed" : "Salla is connected"}
      </span>
      <span className={state === "delayed" ? "text-warn" : undefined}>{parts.join(" · ")}</span>
      <InfoTip label="About the Salla connection">
        {`Orders arrive from Salla within a few minutes, and a catch-up runs every night${
          status.lastPullAt ? ` (last ${dateTimeLabel(status.lastPullAt)})` : ""
        }. Uploads still work: on an order Salla already sent they only add the columns Salla doesn't.`}
      </InfoTip>
      {settingsHref && (
        <Link
          href={settingsHref}
          className="ml-auto inline-flex items-center gap-1.5 rounded-sm font-semibold text-module-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          Feed settings
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      )}
    </div>
  );
}
