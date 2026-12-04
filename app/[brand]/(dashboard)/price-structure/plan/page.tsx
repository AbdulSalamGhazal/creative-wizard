import { requirePriceStructureAccess, VIEW_PERM } from "@/lib/price-structure-access";
import { refusable } from "@/lib/auth";
import { AccessRefused } from "@/components/layout/access-refused";
import { versionNameFor } from "@/db/queries/price-structure";
import { PageShell } from "@/components/layout/page-shell";
import { PlanView } from "@/components/price-structure/plan/plan-view";
import { actualFacts, RATE_WINDOW_DAYS } from "@/db/queries/price-structure-actual";
import { resolvePreferredRange } from "@/db/queries/user-prefs";
import { defaultDateRange, shiftIso } from "@/lib/date-presets";
import { actualParamsSchema } from "@/validators/price-structure";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** "Plan · {version}" so two tabs on two versions are told apart (brief §6.0). */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }) {
  const name = await versionNameFor(pick((await searchParams).v));
  return { title: name ? `Pricing · Plan · ${name}` : "Pricing · Plan" };
}

/**
 * Plan: the sales mix and its baked-in ROAS; "vs actual" (2026-12-04) holds
 * it against the store's real orders over a range — the facts are read here
 * (server, account-scoped), the comparison runs in the client against the
 * open version's plan, like Pricing · CML.
 */
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  if (!(await refusable(() => requirePriceStructureAccess()))) {
    return <AccessRefused page="Pricing" perm={VIEW_PERM} />;
  }
  const sp = await searchParams;
  const f = actualParamsSchema.parse({ from: pick(sp.from), to: pick(sp.to) });
  // URL → the user's saved range → last 30 days, as on Pricing · CML.
  const range = await resolvePreferredRange(f.from, f.to, defaultDateRange(30));
  const facts = await actualFacts(range.from, range.to, shiftIso(range.to, -(RATE_WINDOW_DAYS - 1)));
  return (
    <PageShell>
      <PlanView actual={{ facts, from: f.from ?? null, to: f.to ?? null, resolvedRange: range }} />
    </PageShell>
  );
}
