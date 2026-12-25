import Link from "@/components/nav/link";
import { Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
/**
 * The Library's page header. `links` are Products and Angles — quiet buttons
 * beside the two actions (Studio, 2026-12-25; small links under the title
 * before that, tabs before 2.36): the creatives are the page, the vocabulary
 * is one step aside.
 */
export function LibraryHeader({
  canCreate,
  links = [],
}: {
  canCreate: boolean;
  links?: Array<{ href: string; label: string }>;
}) {
  return (
    <PageHeader
      title="Library"
      rightSlot={
        canCreate || links.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {links.map((l) => (
              <Button key={l.href} asChild variant="ghost" className="order-last sm:order-none">
                <Link href={l.href}>{l.label}</Link>
              </Button>
            ))}
            {canCreate && (
              <>
                <Button asChild variant="outline">
                  <Link href="/library/bulk">
                    <Upload className="w-4 h-4" />
                    Bulk import
                  </Link>
                </Button>
                <Button asChild>
                  <Link href="/library/new">
                    <Plus className="w-4 h-4" />
                    New creative
                  </Link>
                </Button>
              </>
            )}
          </div>
        ) : undefined
      }
    />
  );
}
