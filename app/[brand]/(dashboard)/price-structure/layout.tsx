import { Suspense } from "react";
import { getActiveAccountId } from "@/lib/tenant";
import {
  requirePriceStructureAccess,
  VIEW_PERM,
  type PriceStructureAccess,
} from "@/lib/price-structure-access";
import { refusable } from "@/lib/auth";
import { AccessRefused } from "@/components/layout/access-refused";
import { getLastVersionId, listTrials, listVersions } from "@/db/queries/price-structure";
import { plannedExtraDays } from "@/db/queries/price-structure-actual";
import { shiftIso, todayIso } from "@/lib/date-presets";
import { VersionProvider } from "@/components/price-structure/version-provider";
import { LabSkeleton } from "@/components/price-structure/lab/lab-skeleton";

export const dynamic = "force-dynamic";

/**
 * The Price Structure module's shell — the ONE nested layout in the app
 * (2026-11). It holds the client `VersionProvider`, so the open setup, the
 * edits not yet saved and the autosave timer survive a switch between the
 * module's pages (sibling navigations never re-render a layout). The brand's
 * setups are read once here — a few KB each — because the setup menu lists
 * them all and Compare reads every one's data.
 *
 * Any of the module's three grants opens it (view · edit · make live); each
 * page re-checks, so the sidebar's derived gate and the pages agree
 * (nav-gates.test.ts). What the member may CHANGE travels to the provider as
 * `access`, which hides or disables the controls — the actions are the gate.
 */
export default async function PriceStructureLayout({ children }: { children: React.ReactNode }) {
  // A member without any of the three grants is told so, in the app shell
  // (R-011) — not thrown into the error boundary.
  const allowed = await refusable(() => requirePriceStructureAccess());
  if (!allowed) return <AccessRefused page="Pricing" perm={VIEW_PERM} />;
  const { user: me, access } = allowed;
  return (
    // The provider reads `?v=` with useSearchParams. The versions read happens
    // INSIDE this boundary (R-076): when the layout awaited it, the nearest
    // boundary was the DASHBOARD's loading.tsx, so entering the module flashed
    // a filter strip and KPI tiles it doesn't have. Now the layout returns at
    // once and the module's own shape (the Lab, its landing page) shows.
    <Suspense
      fallback={
        <LabSkeleton />
      }
    >
      <VersionsLoaded userId={me.id} access={access}>
        {children}
      </VersionsLoaded>
    </Suspense>
  );
}

/** The brand's setups, this member's private trials and their last-opened setup, then the provider. */
async function VersionsLoaded({
  userId,
  access,
  children,
}: {
  userId: string;
  access: PriceStructureAccess;
  children: React.ReactNode;
}) {
  const acct = await getActiveAccountId();
  const today = todayIso();
  const [rows, trials, lastOpenedId, extras] = await Promise.all([
    listVersions(acct),
    access.edit ? listTrials(acct, userId) : [],
    getLastVersionId(userId, acct),
    // A plan's dates change on screen, so every day it could reasonably pick is here.
    plannedExtraDays(acct, shiftIso(today, -365), shiftIso(today, 550)),
  ]);
  return (
    <VersionProvider initialRows={rows} initialTrials={trials} lastOpenedId={lastOpenedId} access={access} extras={extras}>
      {children}
    </VersionProvider>
  );
}
