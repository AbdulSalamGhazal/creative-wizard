import Link from "@/components/nav/link";
import { int } from "@/lib/format";
import { todayIso } from "@/lib/date-presets";
import { parseAuditBefore, parseAuditFilters } from "@/validators/audit";
import { Button } from "@/components/ui/button";
import { refusable, requirePermission } from "@/lib/auth";
import { AccessRefused } from "@/components/layout/access-refused";
import { AUDIT_GATE } from "@/lib/page-gates";
import { auditActors, auditCategoryCounts, listAuditEvents } from "@/db/queries/audit";
import type { AuditEntityType } from "@/lib/audit";
import { AuditFeed } from "@/components/audit/audit-feed";
import { AuditCategories } from "@/components/audit/audit-categories";
import { AuditFilterBar } from "@/components/audit/audit-filter-bar";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";

export const dynamic = "force-dynamic";

/**
 * One label per audit entity type. Typed as a FULL Record, so adding a new
 * entity type to `AuditEntityType` fails compilation until it's labelled here —
 * the old hand-kept array had silently fallen three categories behind
 * (campaign, store, budget were unreachable in the filter).
 */
const CATEGORY_LABELS: Record<AuditEntityType, string> = {
  creative: "Creatives",
  campaign: "Ad sets",
  parent_campaign: "Campaigns",
  product: "Products",
  landing_page: "Landing pages",
  angle: "Angles",
  // Legacy: rows written before the 2026-09 tag → angle rename.
  tag: "Tags (legacy)",
  upload: "Ad uploads",
  store: "Store",
  budget: "Budget",
  audience: "Funnel audience",
  notification: "Notifications",
  comment: "Comments",
  price_structure: "Pricing",
  exclusion: "Exclusions",
  user: "Team",
  mapping: "Column names",
  auth: "Sign-ins",
  view: "Views",
  rating: "Rate rules",
  account: "Brands",
};

const CATEGORY_OPTIONS = (Object.entries(CATEGORY_LABELS) as Array<[AuditEntityType, string]>).map(
  ([value, label]) => ({ value, label }),
);

interface Props {
  searchParams: Promise<{
    category?: string;
    actor?: string;
    from?: string;
    to?: string;
    q?: string;
    before?: string;
  }>;
}

export const metadata = { title: "Audit log" };

const PAGE_SIZE = 200;

/**
 * Everything done in this brand, newest first, by day. It opens without the
 * plain sign-ins and sign-outs (they are under "Sign-ins"); a failed sign-in
 * always shows. `?actor=` is where a member's "What they did" lands.
 */
export default async function AuditPage({ searchParams }: Props) {
  if (!(await refusable(() => requirePermission(AUDIT_GATE)))) {
    return <AccessRefused page="Audit log" perm={AUDIT_GATE} />;
  }
  const raw = await searchParams;
  // "Load older" pages by cursor (R-117): events strictly before this id.
  const before = parseAuditBefore(raw.before);
  const { actor, range, q } = parseAuditFilters(raw);
  const scope = { actorUserId: actor, range, q };

  const category = CATEGORY_OPTIONS.find((c) => c.value === raw.category)?.value;
  const [rows, counts, people] = await Promise.all([
    listAuditEvents({ ...scope, category, beforeId: before, limit: PAGE_SIZE }),
    auditCategoryCounts(scope),
    auditActors(),
  ]);
  const countByCat = new Map(counts.map((c) => [c.category, c.count]));
  const total = category
    ? (countByCat.get(category) ?? 0)
    : counts.reduce((s, c) => s + c.count - c.routine, 0);

  const pageHref = (cursor: number | undefined): string => {
    const params = new URLSearchParams();
    const keep = { category, actor, from: range?.from, to: range?.to, q };
    for (const [key, value] of Object.entries(keep)) if (value) params.set(key, value);
    if (cursor !== undefined) params.set("before", String(cursor));
    const qs = params.toString();
    return qs ? `/admin/audit?${qs}` : "/admin/audit";
  };

  const categories = CATEGORY_OPTIONS.map((o) => ({ ...o, count: countByCat.get(o.value) ?? 0 }))
    .filter((c) => c.count > 0 || c.value === category)
    .sort((a, b) => b.count - a.count);
  const more = rows.length === PAGE_SIZE;

  return (
    <PageShell>
      <PageHeader
        eyebrow="Admin"
        title="Audit log"
        subtitle={`${int(total)} event${total === 1 ? "" : "s"}`}
        info="Riyadh time. The log keeps every action, including by people who left; nothing here can be edited or deleted. Ordinary sign-ins are under Sign-ins; a failed one always shows."
      />

      <AuditFilterBar
        category={category ?? null}
        options={CATEGORY_OPTIONS.map((o) => ({ ...o, hint: int(countByCat.get(o.value) ?? 0) }))}
        actor={actor ?? null}
        today={todayIso()}
        people={people.map((p) => ({ value: p.id, label: p.name || p.email }))}
      />

      {categories.length > 0 && (
        <AuditCategories view="pills" categories={categories} active={category ?? null} />
      )}

      <div
        className={cn(
          "grid gap-4",
          categories.length > 0 && "@5xl/main:grid-cols-[minmax(0,1fr)_17rem]",
        )}
      >
        <div className={cn("min-w-0 self-start", rows.length > 0 && panelClass())}>
          <AuditFeed
            rows={rows}
            filtered={!!(category || actor || range || q)}
            today={todayIso()}
            labels={CATEGORY_LABELS}
            cutTop={before !== undefined}
            cutEnd={more}
          />
          {(more || before !== undefined) && (
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              {before !== undefined && (
                <Button asChild variant="outline" size="sm">
                  <Link href={pageHref(undefined)}>Newest</Link>
                </Button>
              )}
              {more && (
                <Button asChild variant="outline" size="sm">
                  <Link href={pageHref(rows[rows.length - 1]!.id)}>Load older</Link>
                </Button>
              )}
            </div>
          )}
        </div>
        {categories.length > 0 && (
          <AuditCategories view="bars" categories={categories} active={category ?? null} />
        )}
      </div>
    </PageShell>
  );
}
