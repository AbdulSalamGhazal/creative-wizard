import { requirePriceStructureAccess, VIEW_PERM } from "@/lib/price-structure-access";
import { refusable } from "@/lib/auth";
import { AccessRefused } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";
import { PageShell } from "@/components/layout/page-shell";
import Link from "@/components/nav/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ResultsView } from "@/components/price-structure/results/results-view";
import { pricingResults } from "@/db/queries/price-structure-actual";
import { resolvePreferredRange } from "@/db/queries/user-prefs";
import { defaultDateRange } from "@/lib/date-presets";
import { resultsParamsSchema } from "@/validators/price-structure";

export const metadata = { title: "Pricing · Results" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Pricing · Results (2026-12-25; was CML, and Plan · vs actual): the real CML
 * of a range beside its plan. Read and worked out on the server, against each
 * day's own live setup — not against the setup open in the Lab.
 */
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const me = await refusable(() => requirePriceStructureAccess());
  if (!me) return <AccessRefused page="Pricing" perm={VIEW_PERM} />;
  const sp = await searchParams;
  const f = resultsParamsSchema.parse({ from: pick(sp.from), to: pick(sp.to), against: pick(sp.against) });
  // URL → the user's saved range → last 30 days.
  const range = await resolvePreferredRange(f.from, f.to, defaultDateRange(30));
  const results = await pricingResults(range.from, range.to, f.against);
  return (
    <PageShell>
      {results ? (
        <ResultsView model={results.model} from={f.from ?? null} to={f.to ?? null} resolvedRange={range} canEdit={me.access.edit} />
      ) : (
        <>
          <PageHeader eyebrow="Pricing" title="Results" />
          <EmptyState
            size="lg"
            title="No live setup yet"
            hint="Results are read against the live setup's products and prices."
            action={
              <Button asChild size="sm">
                <Link href="/price-structure/lab">Open the Lab</Link>
              </Button>
            }
          />
        </>
      )}
    </PageShell>
  );
}
