import Link from "@/components/nav/link";
import { int } from "@/lib/format";
import { isWholeLog } from "@/lib/audit-range";
import { todayIso, type DateRangeValue } from "@/lib/date-presets";
import { parseAuditBefore, parseAuditFilters } from "@/validators/audit";
import { Button } from "@/components/ui/button";
import { refusable, requirePermission } from "@/lib/auth";
import { AccessRefused } from "@/components/layout/access-refused";
import { AUDIT_GATE } from "@/lib/page-gates";
import {
  auditActors,
  auditCategoryCounts,
  auditPersonCounts,
  auditTotals,
  listAuditEvents,
} from "@/db/queries/audit";
import { AUDIT_CATEGORY_LABEL, AUDIT_CATEGORY_OPTIONS, auditCategory } from "@/lib/audit-categories";
import { AuditFeed } from "@/components/audit/audit-feed";
import { AuditCategories } from "@/components/audit/audit-categories";
import { AuditExport } from "@/components/audit/audit-export";
import { AuditSide } from "@/components/audit/audit-side";
import { AuditFilterBar } from "@/components/audit/audit-filter-bar";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";

export const dynamic = "force-dynamic";

/** What the totals card is about: the days picked, or everything. */
function daysTitle(range: DateRangeValue): string {
  if (isWholeLog(range)) return "The whole log";
  const days = Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1;
  return days === 1 ? "This day" : `These ${int(days)} days`;
}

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
 * Everything done in this brand, newest first, by day. It opens on the last 7 days
 * (today included), without the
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
  const { actor, range, daysPicked, q } = parseAuditFilters(raw);
  const scope = { actorUserId: actor, range, q };

  const category = auditCategory(raw.category);
  const [rows, counts, people, totals, byPerson] = await Promise.all([
    listAuditEvents({ ...scope, category, beforeId: before, limit: PAGE_SIZE }),
    auditCategoryCounts(scope),
    auditActors(),
    auditTotals(scope),
    auditPersonCounts({ range, q, category }),
  ]);
  const countByCat = new Map(counts.map((c) => [c.category, c.count]));
  const everything = counts.reduce((s, c) => s + c.count - c.routine, 0);
  const total = category ? (countByCat.get(category) ?? 0) : everything;

  const pageHref = (cursor: number | undefined): string => {
    const params = new URLSearchParams();
    const keep = { category, actor, q, ...(daysPicked ? range : {}) };
    for (const [key, value] of Object.entries(keep)) if (value) params.set(key, value);
    if (cursor !== undefined) params.set("before", String(cursor));
    const qs = params.toString();
    return qs ? `/admin/audit?${qs}` : "/admin/audit";
  };

  const categories = AUDIT_CATEGORY_OPTIONS.map((o) => ({ ...o, count: countByCat.get(o.value) ?? 0 }))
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
        rightSlot={<AuditExport disabled={rows.length === 0} />}
      />

      <AuditFilterBar
        category={category ?? null}
        options={AUDIT_CATEGORY_OPTIONS.map((o) => ({ ...o, hint: int(countByCat.get(o.value) ?? 0) }))}
        actor={actor ?? null}
        today={todayIso()}
        range={range}
        people={people.map((p) => ({ value: p.id, label: p.name || p.email }))}
      />

      {categories.length > 0 && (
        <AuditCategories categories={categories} total={everything} active={category ?? null} />
      )}

      <div
        className="grid gap-4 @5xl/main:grid-cols-[minmax(0,1fr)_17rem]"
      >
        <div className={cn("min-w-0 self-start", rows.length > 0 && panelClass())}>
          <AuditFeed
            rows={rows}
            filtered={!!(category || actor || q) || !isWholeLog(range)}
            today={todayIso()}
            labels={AUDIT_CATEGORY_LABEL}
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
        <AuditSide
          title={daysTitle(range)}
          // A failed sign-in is nobody's action: it is counted in its own card.
          total={everything - totals.failed}
          peopleCount={totals.people}
          categories={categories}
          category={category ?? null}
          people={byPerson.map((p) => ({ id: p.id, name: p.name || p.email, avatarUrl: p.avatarUrl, count: p.count }))}
          actor={actor ?? null}
          signIns={{ ok: totals.signedIn, failed: totals.failed }}
        />
      </div>
    </PageShell>
  );
}
