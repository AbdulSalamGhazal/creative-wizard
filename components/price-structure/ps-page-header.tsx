import type { ReactNode } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { TrialStrip } from "./trial-strip";
import { VersionBar } from "./version-bar";

/**
 * Every Pricing page's header: the eyebrow names the module, the title names
 * the page, the intro sentence sits behind the ⓘ ("show, don't label"), the
 * setup menu and the save status fill the right slot, and the changes only
 * this member sees on the live setup follow under it.
 */
export function PsPageHeader({ title, info, children }: { title: string; info?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <PageHeader eyebrow="Pricing" title={title} info={info} rightSlot={<VersionBar />}>
        {children}
      </PageHeader>
      <TrialStrip />
    </>
  );
}
