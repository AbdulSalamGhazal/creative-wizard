import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CommentAnchor } from "@/components/comments/comment-anchor-context";
import { refusePage } from "@/components/layout/access-refused";
import { PageShell } from "@/components/layout/page-shell";
import { ReportEditor, type OpenVersion } from "@/components/reports/report-editor";
import { listProducts } from "@/db/queries/products";
import {
  computeReport,
  getReport,
  getReportVersion,
  listReportLinks,
  listReportVersions,
  withholdFor,
} from "@/db/queries/reports";
import { can, requireAuth } from "@/lib/auth";
import { todayIso } from "@/lib/date-presets";
import type { Permission } from "@/lib/permissions";
import { getActiveAccount } from "@/lib/tenant";
import { pickFirst } from "@/lib/url";
import { reportIdSchema, reportPageParamsSchema } from "@/validators/reports";

export const dynamic = "force-dynamic";

/** Tab title: "Reports · <name>". `getReport` is cache()-wrapped, so the page shares this fetch. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const parsed = reportIdSchema.safeParse(await params);
  if (!parsed.success) return { title: "Reports" };
  const brand = await getActiveAccount();
  const report = await getReport(brand.id, parsed.data.id);
  return { title: report ? `Reports · ${report.name}` : "Reports" };
}

/**
 * One report. Live, it refills on every open and (with the grant) is edited
 * in place; `?v=` opens a saved version, frozen whole. Either way a block
 * whose own page is closed to the viewer is withheld here — only a public
 * link shows a whole version. Comments and Activity follow the report.
 */
export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const refused = await refusePage("/reports", "Reports");
  if (refused) return refused;

  const parsedId = reportIdSchema.safeParse(await params);
  if (!parsedId.success) notFound();
  const sp = await searchParams;
  const { v } = reportPageParamsSchema.parse({ v: pickFirst(sp.v) });

  const [user, brand] = await Promise.all([requireAuth(), getActiveAccount()]);
  const report = await getReport(brand.id, parsedId.data.id);
  if (!report) notFound();
  const see = (perm: Permission) => can(user, perm);

  const version = v ? await getReportVersion(brand.id, report.id, v) : null;
  const open: OpenVersion | null = version
    ? {
        id: version.id,
        number: version.number,
        label: version.label,
        createdAt: version.createdAt,
        snapshot: withholdFor(version.snapshot, see),
      }
    : null;

  // One after another: the pool is a single connection in production.
  const versions = await listReportVersions(brand.id, report.id);
  const links = await listReportLinks(brand.id, report.id);
  const canEdit = see("reports.edit");
  const products = canEdit && !open ? await listProducts() : [];
  // A saved version brings its own numbers; the live ones are not worked out behind it.
  const results = open ? null : await computeReport(report.data, { brand: brand.id, today: todayIso(), see });

  return (
    <PageShell>
      <CommentAnchor type="report" id={report.id} />
      <ReportEditor
        key={open ? open.id : "live"}
        brand={{ name: brand.name, logoUrl: brand.logoUrl }}
        report={report}
        results={results}
        versions={versions}
        // A link's address IS the access: without the grant the rows arrive
        // with no token, enough to name them in a delete confirmation.
        links={see("reports.share") ? links : links.map((l) => ({ ...l, token: "" }))}
        products={products}
        open={open}
      />
    </PageShell>
  );
}
