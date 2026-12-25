import Link from "@/components/nav/link";
import {
  Building2,
  ChevronDown,
  Clock,
  Coins,
  Palette,
  GitBranch,
  Images,
  Layers3,
  Link2,
  ListFilter,
  LogIn,
  LogOut,
  Package,
  ShieldAlert,
  SlidersHorizontal,
  Tags as AnglesIcon,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import {
  auditLabel,
  type AuditAction,
  type AuditEntityType,
} from "@/lib/audit";
import type { AuditFeedRow } from "@/db/queries/audit";
import { UserAvatar } from "@/components/user/user-avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { int, relativeTime } from "@/lib/format";
import { auditTime, groupAudit } from "@/lib/audit-groups";
import { cn } from "@/lib/utils";
import { metaSummary } from "@/lib/audit-summary";
import { Chip } from "@/components/ui/chip";

/**
 * The audit log's lines (/admin/audit): by day, each with its exact time, and
 * a run of the same thing by the same person in ONE line that opens
 * (`groupAudit`). `meta` is a single muted line (`metaSummary`).
 */

interface Props {
  rows: AuditFeedRow[];
  /** Something narrows the log — the empty state then offers to clear it. */
  filtered?: boolean;
  /** Today in KSA, from the server. */
  today: string;
}

function entityHref(row: AuditFeedRow): string | null {
  switch (row.entityType) {
    case "campaign":
    case "parent_campaign":
      // An ad set / a campaign: its page as it is named TODAY (the query
      // resolves it from the id) — null once it has been deleted.
      return row.livePath;
    case "creative":
      // entityLabel is the creative name we stored at write time.
      return row.entityLabel
        ? `/library/${encodeURIComponent(row.entityLabel)}`
        : null;
    case "upload":
      return "/uploads";
    case "product":
      return "/library?tab=products";
    case "landing_page":
      return "/landing-pages?tab=pages";
    case "angle":
      return "/library?tab=angles";
    case "user":
      return "/admin/users";
    case "mapping":
      return "/ads-settings?tab=columns";
    default:
      return null;
  }
}

function ActionIcon({ action }: { action: AuditAction }) {
  const map: Partial<Record<AuditAction, React.ComponentType<{ className?: string }>>> = {
    "creative.create": Images,
    "creative.update": Images,
    "creative.notes_update": Images,
    "exclusion.exclude": Trash2,
    "exclusion.include": GitBranch,
    "upload.commit": Upload,
    "upload.rollback": GitBranch,
    "product.create": Package,
    "product.archive": Package,
    "product.restore": Package,
    "landing_page.create": Link2,
    "landing_page.update": Link2,
    "landing_page.delete": Link2,
    "user.invite": UserPlus,
    "user.role_change": Users,
    "user.permissions_update": Users,
    "user.password_reset": ShieldAlert,
    "user.deactivate": UserX,
    "user.reactivate": UserCheck,
    "user.remove": UserMinus,
    "user.sessions_end": LogOut,
    "mapping.add": Layers3,
    "mapping.copy": Layers3,
    "mapping.remove": Layers3,
    "angle.create": AnglesIcon,
    "angle.rename": AnglesIcon,
    "angle.delete": AnglesIcon,
    "rating.update": SlidersHorizontal,
    "auth.signin": LogIn,
    "auth.signin_failed": ShieldAlert,
    "auth.signout": LogOut,
    "auth.signout_everywhere": LogOut,
    "auth.password_change": ShieldAlert,
    "account.create": Building2,
    "account.rename": Building2,
    "account.delete": Building2,
    "account.window_update": Clock,
    "account.rate_update": Coins,
    "account.style_update": Palette,
  };
  const Icon = map[action] ?? ListFilter;
  return <Icon className="w-3.5 h-3.5" />;
}

function categoryColor(category: AuditEntityType): string {
  switch (category) {
    case "creative":
      return "border-transparent text-brand bg-brand/15";
    case "upload":
      return "border-transparent text-pos bg-pos/15";
    case "exclusion":
      return "border-transparent text-warn bg-warn/20";
    case "user":
      return "border-line-2 text-ink-2 bg-surface-2";
    case "product":
      return "border-line-2 text-ink-2 bg-surface-2";
    case "mapping":
      return "border-line-2 text-ink-3 bg-surface-2";
    case "auth":
      return "border-line-2 text-ink-3 bg-surface-2";
    case "account":
      return "border-transparent text-brand bg-brand/15";
    default:
      return "border-line-2 text-ink-3 bg-surface-2";
  }
}

export function AuditFeed({ rows, filtered = false, today }: Props) {
  if (rows.length === 0) {
    return filtered ? (
      <EmptyState title="No activity matches." kind="filters" />
    ) : (
      <EmptyState title="No activity yet." />
    );
  }

  return (
    <div className="space-y-5">
      {groupAudit(rows, today).map((day) => (
        <section key={day.runs[0]!.rows[0]!.id} aria-label={day.label}>
          <h2 className="mb-1.5 text-xs font-medium text-ink-2">{day.label}</h2>
          <ol className="space-y-1">
            {day.runs.map(({ rows: run }) => (
              <li key={run[0]!.id}>
                {run.length === 1 ? <Line row={run[0]!} /> : <Fold rows={run} />}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

const LINE =
  "@container flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md border border-line bg-surface px-3 py-2.5 transition-colors hover:bg-surface-2/50";

/** A run of one thing by one person: how many, when, and every line inside. */
function Fold({ rows }: { rows: AuditFeedRow[] }) {
  const newest = rows[0]!;
  const oldest = rows[rows.length - 1]!;
  return (
    <details className="group">
      <summary className={cn(LINE, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
        <Actor row={newest} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 @max-[28rem]:order-last @max-[28rem]:basis-full">
          <ActionChip row={newest} />
          <span className="text-xs font-medium tabular-nums text-ink">{int(rows.length)}×</span>
          <ChevronDown
            className="h-3.5 w-3.5 text-ink-3 transition-transform group-open:rotate-180"
            aria-hidden
          />
        </div>
        <span className="ml-auto shrink-0 text-[11px] tabular-nums text-ink-2">
          {auditTime(oldest.at)} – {auditTime(newest.at)}
        </span>
      </summary>
      <ol className="ml-4 mt-1 space-y-1 border-l border-line pl-3">
        {rows.map((row) => (
          <li key={row.id}>
            <Line row={row} inFold />
          </li>
        ))}
      </ol>
    </details>
  );
}

function Line({ row, inFold = false }: { row: AuditFeedRow; inFold?: boolean }) {
  const href = entityHref(row);
  const summary = metaSummary(row);
  return (
    <div className={LINE}>
      {!inFold && <Actor row={row} />}
      {/* A NARROW row (a phone, a docked comment panel) drops the action line
          under the actor and the time: three columns left it 98px. Inside a
          fold there is no actor, so it stays on the first line. */}
      <div
        className={cn(
          "min-w-0 flex-1",
          !inFold && "@max-[28rem]:order-last @max-[28rem]:basis-full",
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          {!inFold && <ActionChip row={row} />}
          {row.entityLabel ? (
            href ? (
              <Link
                prefetch="intent"
                href={href}
                className="max-w-full truncate font-mono text-xs text-ink transition-colors hover:text-brand"
              >
                {row.entityLabel}
              </Link>
            ) : (
              <span className="max-w-full truncate font-mono text-xs text-ink-2">{row.entityLabel}</span>
            )
          ) : (
            inFold && <ActionChip row={row} />
          )}
        </div>
        {summary && summary !== row.entityLabel && <div className="mt-0.5 break-words text-[11px] text-ink-2">{summary}</div>}
      </div>
      <time
        className="ml-auto shrink-0 text-[11px] tabular-nums text-ink-2"
        dateTime={row.at.toISOString()}
        title={relativeTime(row.at)}
      >
        {auditTime(row.at)}
      </time>
    </div>
  );
}

function ActionChip({ row }: { row: AuditFeedRow }) {
  return (
    // One line, always: in a phone's narrow column the chip shrank and broke
    // "Deleted a / view" out of its border (W3).
    <Chip
      className={`inline-flex shrink-0 whitespace-nowrap ${categoryColor(row.entityType as AuditEntityType)}`}
    >
      <ActionIcon action={row.action} />
      {auditLabel(row.action)}
    </Chip>
  );
}

function Actor({ row }: { row: AuditFeedRow }) {
  if (!row.actor) {
    return (
      <div className="flex shrink-0 items-center gap-2">
        <div
          className="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-line text-[10px] text-ink-2"
          aria-hidden
          title="Nobody signed in"
        >
          ?
        </div>
        <div className="text-xs text-ink-2">System</div>
      </div>
    );
  }
  return (
    <div className="flex shrink-0 items-center gap-2" title={row.actor.email}>
      {/* THE avatar (W3-4): photo, else the house initials + colour. */}
      <UserAvatar name={row.actor.name || row.actor.email} src={row.actor.avatarUrl} size="sm" />
      <div className="text-xs text-ink">{row.actor.name || row.actor.email}</div>
    </div>
  );
}
