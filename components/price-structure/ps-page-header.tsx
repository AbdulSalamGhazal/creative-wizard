import type { ReactNode } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { TrialStrip } from "./trial-strip";
import { SetupBar } from "./version-bar";

/**
 * The top of the Lab and Plan (Studio, 2026-12-26): the title with the page's
 * one action beside it, then ONE row that says which setup is open, live or a
 * scenario, with the page's own view controls in it, then the changes only
 * this member sees on the live setup. The intro sits behind the ⓘ.
 */
export function PsPageHeader({
  title,
  info,
  action,
  bar,
  tools,
}: {
  title: string;
  info?: ReactNode;
  /** The page's action, right of the title. */
  action?: ReactNode;
  /** Beside the setup menu (the plan's dates). */
  bar?: ReactNode;
  /** The row's right end (what the numbers are shown for). */
  tools?: ReactNode;
}) {
  return (
    <>
      <PageHeader eyebrow="Pricing" title={title} info={info} rightSlot={action} />
      <SetupBar tools={tools}>{bar}</SetupBar>
      <TrialStrip />
    </>
  );
}
