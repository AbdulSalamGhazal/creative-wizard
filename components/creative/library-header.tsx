import Link from "@/components/nav/link";
import { Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
/**
 * The Library's page header. The status strip used to live here; it moved
 * DIRECTLY ABOVE the list (2026-09) so it sits with what it describes and
 * visibly follows the filters. `links` are Products and Angles — the small
 * links under the title that replaced their tabs (2.36, 2026-12): the
 * creatives are the page, the vocabulary is one step aside.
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
      subtitle={
        links.length > 0 ? (
          <span className="inline-flex items-center gap-2">
            {links.map((l, i) => (
              <span key={l.href} className="inline-flex items-center gap-2">
                {i > 0 && <span aria-hidden className="text-ink-3">·</span>}
                <Link href={l.href} className="text-ink-2 hover:text-ink underline-offset-2 hover:underline">
                  {l.label}
                </Link>
              </span>
            ))}
          </span>
        ) : undefined
      }
      rightSlot={
        canCreate ? (
          <div className="flex items-center gap-2">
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
          </div>
        ) : undefined
      }
    />
  );
}
