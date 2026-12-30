import type { Metadata } from "next";
import { LinkIcon } from "lucide-react";
import { ReportDocument, VersionChip } from "@/components/reports/report-view";
import { forPublicLink, publicReportByToken } from "@/db/queries/reports";
import { reportTokenSchema } from "@/validators/reports";

export const dynamic = "force-dynamic";

async function load(raw: string) {
  const token = reportTokenSchema.safeParse(raw);
  return token.success ? publicReportByToken(token.data) : null;
}

/** Never indexed, whatever the link holds; the name only when the link is live. */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const report = await load((await params).token);
  return {
    title: report ? report.snapshot.name : "Report",
    robots: { index: false, follow: false, nocache: true },
    referrer: "no-referrer",
  };
}

/**
 * A public link (docs/decisions/reports.md): ONE saved version, for anyone
 * who holds the address, with no session and no active brand. It shows the
 * whole version (less CML when the link hides it), the brand's name and logo,
 * and no way into the app. An unknown, switched-off or ended link all get
 * the same answer.
 */
export default async function PublicReportPage({ params }: { params: Promise<{ token: string }> }) {
  const report = await load((await params).token);

  if (!report) {
    return (
      <main data-module="reports" className="flex min-h-dvh items-center justify-center px-[var(--gutter)]">
        <div className="max-w-sm rounded-lg bg-surface px-6 py-10 text-center shadow-1">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-lg bg-module-soft-2 text-module-ink">
            <LinkIcon className="h-6 w-6" aria-hidden />
          </div>
          <h1 className="text-base font-bold tracking-tight text-ink">This link isn&apos;t available</h1>
          <p className="mt-1 text-sm leading-relaxed text-ink-2">
            It may have ended or been switched off. Ask whoever sent it for a new one.
          </p>
        </div>
      </main>
    );
  }

  const snapshot = forPublicLink(report.snapshot, report.hideCml);
  return (
    <main data-module="reports" className="min-h-dvh px-[var(--gutter)] py-6 sm:py-10">
      <div className="mx-auto max-w-4xl">
        <ReportDocument
          brand={{ name: report.brand.name, logoUrl: report.brand.logoUrl }}
          name={snapshot.name}
          doc={snapshot.doc}
          results={snapshot.results}
          chip={<VersionChip number={report.versionNumber} label={report.versionLabel} savedAt={report.savedAt} />}
        />
        <p className="mt-4 text-center text-xs text-ink-2">Made with Wizard</p>
      </div>
    </main>
  );
}
