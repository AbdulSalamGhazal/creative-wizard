"use client";

import { useState } from "react";
import Link from "@/components/nav/link";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { ListHeading } from "@/components/creative/list-heading";
import { LandingPagesTable } from "@/components/trends/landing-pages-table";
import { LandingPagesChart } from "@/components/trends/landing-pages-chart";
import type {
  LandingPageDailyRow,
  LandingPagePeriodRow,
  LandingPageRollupRow,
} from "@/db/queries/landing-page-performance";
import { ParamSwitch } from "@/components/filters/param-switch";
import { PERIOD_BREAKDOWNS, breakdownOptions, type PeriodBreakdown } from "@/lib/row-breakdown";

type Mode = "page" | "platform";

/**
 * Trends → LPs, the client surface: the row-mode control (a VIEW switch,
 * client state — never a filter), the table in that mode, then the chart.
 * Both rollups arrive with the page so switching is instant and costs no
 * render; the chart always reads per page, whichever mode the table is in.
 */
export function LandingPagesView({
  byPage,
  byPlatform,
  daily,
  from,
  to,
  landingPagesRegistered,
  split,
}: {
  byPage: LandingPageRollupRow[];
  byPlatform: LandingPageRollupRow[];
  daily: LandingPageDailyRow[];
  from: string;
  to: string;
  /** Whether the brand has registered any landing page at all. */
  landingPagesRegistered: boolean;
  /** "Break down by" (2026-12): the split, the open row and its periods. */
  split?: { by: PeriodBreakdown; open: string | null; periods: LandingPagePeriodRow[] };
}) {
  // The open row names its platform when it was opened split by platform,
  // so the table comes back in that mode (a shared link reproduces it).
  const [mode, setMode] = useState<Mode>(() =>
    split?.open && !split.open.endsWith("::all") ? "platform" : "page",
  );
  const rows = mode === "page" ? byPage : byPlatform;

  // First use: nothing can be split by landing page until one is registered
  // and an ad carries its @code. Say so where the pages would be.
  const firstUse = !landingPagesRegistered;

  return (
    <>
      <div className="space-y-2">
        <LandingPagesTable
          heading={
            <ListHeading
              title="Results"
              beside={
                <SegmentedControl
                  ariaLabel="Rows"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: "page", label: "By page" },
                    { value: "platform", label: "By page · platform" },
                  ]}
                />
              }
            >
              <ParamSwitch
                param="by"
                label="Break down by"
                options={breakdownOptions(PERIOD_BREAKDOWNS)}
                value={split?.by ?? "off"}
                defaultValue="off"
                ariaLabel="Break a page down by day, week or month"
              />
            </ListHeading>
          }
          rows={rows}
          split={split}
          empty={
            firstUse ? (
              <EmptyState
                title="No landing pages yet."
                hint="Register a landing page under All pages, then end an ad's name with its @code. Its performance lands here beside the product page."
                action={
                  <Button asChild size="sm" variant="outline">
                    <Link href="/landing-pages?tab=pages">All pages</Link>
                  </Button>
                }
              />
            ) : (
              <EmptyState title="No performance in this window." kind="filtered" />
            )
          }
        />
        {firstUse && rows.length > 0 && (
          <p className="text-xs text-ink-2">
            Only the product page so far —{" "}
            <Link href="/landing-pages?tab=pages" className="font-semibold text-brand hover:underline">
              register a landing page
            </Link>{" "}
            and end an ad&apos;s name with its @code to split it out.
          </p>
        )}
      </div>

      <LandingPagesChart daily={daily} pages={byPage} from={from} to={to} />
    </>
  );
}
