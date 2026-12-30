import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { refusePage } from "@/components/layout/access-refused";
import { ReportsList } from "@/components/reports/reports-list";
import { listReports } from "@/db/queries/reports";
import { getActiveAccountId } from "@/lib/tenant";
import { pickFirst } from "@/lib/url";
import { reportsListParamsSchema } from "@/validators/reports";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports" };

/**
 * Reports: the brand's reports, each a document of blocks that reads numbers
 * the other pages already work out. Everyone who can open this page sees every
 * report of the brand (docs/decisions/reports.md).
 */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const refused = await refusePage("/reports", "Reports");
  if (refused) return refused;

  const sp = await searchParams;
  const params = reportsListParamsSchema.parse({ new: pickFirst(sp.new) });
  const reports = await listReports(await getActiveAccountId());

  return (
    <PageShell>
      <PageHeader title="Reports" />
      <ReportsList reports={reports} startOpen={params.new === "1"} />
    </PageShell>
  );
}
