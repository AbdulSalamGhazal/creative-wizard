import Link from "@/components/nav/link";
import { ArrowRight, ChevronDown, Lock, Zap } from "lucide-react";
import { auditLabel, type AuditEntityType } from "@/lib/audit";
import type { AuditFeedRow } from "@/db/queries/audit";
import { UserAvatar } from "@/components/user/user-avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { int, relativeTime } from "@/lib/format";
import { auditTime, groupAudit } from "@/lib/audit-groups";
import { cn } from "@/lib/utils";
import { metaSummary } from "@/lib/audit-summary";
import { Chip, type ChipTone } from "@/components/ui/chip";
import { DayHeading } from "@/components/activity/day-heading";

/**
 * The audit log's lines (/admin/audit), inside the page's one card: by day,
 * each line its exact time, who, what they did to which thing, and its
 * category. A run of the same thing by the same person is ONE line that opens
 * (`groupAudit`). `meta` is a single muted line (`metaSummary`). A failed
 * sign-in is tinted: it is the one line nobody should read past.
 */

interface Props {
  rows: AuditFeedRow[];
  /** Something narrows the log — the empty state then offers to clear it. */
  filtered?: boolean;
  /** Today in KSA, from the server. */
  today: string;
  /** What each category is called on the page. */
  labels: Record<AuditEntityType, string>;
  /** The first / last day may go on past this page, so its count isn't shown. */
  cutTop: boolean;
  cutEnd: boolean;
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

const CATEGORY_TONE: Partial<Record<AuditEntityType, ChipTone>> = {
  creative: "pos",
  upload: "brand",
  budget: "info",
  store: "warn",
  exclusion: "warn",
};

const failedSignIn = (row: AuditFeedRow) => row.action === "auth.signin_failed";

/** "Edited a budget" → "edited a budget", after the person's name. */
const midSentence = (label: string) =>
  /^[A-Z][a-z]/.test(label) ? label[0]!.toLowerCase() + label.slice(1) : label;

export function AuditFeed({ rows, filtered = false, today, labels, cutTop, cutEnd }: Props) {
  if (rows.length === 0) {
    return filtered ? (
      <EmptyState title="No activity matches." kind="filtered" />
    ) : (
      <EmptyState title="No activity yet." />
    );
  }

  const days = groupAudit(rows, today);
  return (
    <div className="@container space-y-5">
      {days.map((day, i) => {
        const n = day.runs.reduce((sum, r) => sum + r.rows.length, 0);
        const cut = (i === 0 && cutTop) || (i === days.length - 1 && cutEnd);
        return (
          <section key={day.runs[0]!.rows[0]!.id} aria-label={day.label}>
            <DayHeading
              label={day.label}
              count={cut ? undefined : `${int(n)} action${n === 1 ? "" : "s"}`}
            />
            <ol className="mt-1.5">
              {day.runs.map(({ rows: run }) => (
                <li key={run[0]!.id}>
                  {run.length === 1 ? (
                    <Line row={run[0]!} labels={labels} />
                  ) : (
                    <Fold rows={run} labels={labels} />
                  )}
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

// Time · who · what · category; a NARROW card (a phone, a docked comment
// panel) drops the category under the line.
const LINE =
  "grid grid-cols-[2.75rem_2rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5 rounded-md px-2 py-2.5 transition-colors @2xl:grid-cols-[3rem_2rem_minmax(0,1fr)_auto] @2xl:items-center @2xl:px-3";
const END = "col-start-3 flex flex-wrap items-center gap-1.5 @2xl:col-start-4 @2xl:justify-end";
const TIME = "pt-1.5 text-xs font-semibold tabular-nums text-ink-2 @2xl:pt-0";

/** A run of one thing by one person: how many, when, and every line inside. */
function Fold({ rows, labels }: { rows: AuditFeedRow[]; labels: Props["labels"] }) {
  const newest = rows[0]!;
  const oldest = rows[rows.length - 1]!;
  return (
    <details className="group">
      <summary
        className={cn(
          LINE,
          failedSignIn(newest) ? "bg-neg/10 hover:bg-neg/15" : "hover:bg-surface-2",
          "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
        )}
      >
        <Time row={newest} />
        <Who row={newest} />
        <div className="min-w-0 text-sm">
          <Sentence row={newest} />
          <div className="mt-0.5 text-xs tabular-nums text-ink-2">
            {auditTime(oldest.at)} – {auditTime(newest.at)}
          </div>
        </div>
        <span className={END}>
          <Chip tone="outline" className="tabular-nums">
            <ChevronDown className="transition-transform group-open:rotate-180" aria-hidden />
            {int(rows.length)} times
          </Chip>
          <Category row={newest} labels={labels} />
        </span>
      </summary>
      <ol className="mb-1.5 ml-6 border-l-2 border-line pl-3 @2xl:ml-28">
        {rows.map((row) => (
          <li key={row.id} className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 py-1.5 text-[13px]">
            <time
              className="font-semibold tabular-nums text-ink-2"
              dateTime={row.at.toISOString()}
              title={relativeTime(row.at)}
            >
              {auditTime(row.at)}
            </time>
            <div className="min-w-0">
              {row.entityLabel ? <Thing row={row} /> : auditLabel(row.action)}
              <Detail row={row} />
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Line({ row, labels }: { row: AuditFeedRow; labels: Props["labels"] }) {
  return (
    <div className={cn(LINE, failedSignIn(row) ? "bg-neg/10" : "hover:bg-surface-2")}>
      <Time row={row} />
      <Who row={row} />
      <div className="min-w-0 text-sm">
        <Sentence row={row} thing />
        <Detail row={row} />
      </div>
      <span className={END}>
        <Category row={row} labels={labels} />
      </span>
    </div>
  );
}

function Time({ row }: { row: AuditFeedRow }) {
  return (
    <time className={TIME} dateTime={row.at.toISOString()} title={relativeTime(row.at)}>
      {auditTime(row.at)}
    </time>
  );
}

/** "Omar Haddad edited a budget · November": who, what, and the thing itself. */
function Sentence({ row, thing = false }: { row: AuditFeedRow; thing?: boolean }) {
  const label = auditLabel(row.action);
  return (
    <div className="break-words text-ink">
      {row.actor ? (
        <>
          <bdi className="font-bold" title={row.actor.email}>
            {row.actor.name || row.actor.email}
          </bdi>{" "}
          {midSentence(label)}
        </>
      ) : (
        label
      )}
      {thing && row.entityLabel && (
        <>
          {" · "}
          <Thing row={row} />
        </>
      )}
    </div>
  );
}

/** What it was done to, linked to its page when it still has one. */
function Thing({ row }: { row: AuditFeedRow }) {
  const href = entityHref(row);
  if (!href) return <bdi className="break-words font-semibold text-ink">{row.entityLabel}</bdi>;
  return (
    <Link
      prefetch="intent"
      href={href}
      className="break-words font-bold text-module-ink hover:underline"
    >
      <bdi>{row.entityLabel}</bdi>
      <ArrowRight className="ml-1 inline h-3 w-3 align-[-1px]" aria-hidden />
    </Link>
  );
}

function Detail({ row }: { row: AuditFeedRow }) {
  const summary = metaSummary(row);
  if (!summary || summary === row.entityLabel) return null;
  return <div className="mt-0.5 break-words text-xs tabular-nums text-ink-2">{summary}</div>;
}

function Category({ row, labels }: { row: AuditFeedRow; labels: Props["labels"] }) {
  const type = row.entityType as AuditEntityType;
  return (
    <Chip
      tone={failedSignIn(row) ? "neg" : (CATEGORY_TONE[type] ?? "neutral")}
      className="inline-flex shrink-0 whitespace-nowrap"
    >
      {labels[type] ?? row.entityType}
    </Chip>
  );
}

/** THE avatar (W3-4), or a tile for a line nobody signed in for. */
function Who({ row }: { row: AuditFeedRow }) {
  if (row.actor) {
    return (
      <UserAvatar name={row.actor.name || row.actor.email} src={row.actor.avatarUrl} size="lg" />
    );
  }
  const failed = failedSignIn(row);
  const Icon = failed ? Lock : Zap;
  return (
    <span
      title="Nobody signed in"
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-full",
        failed ? "bg-neg/15 text-neg" : "bg-surface-3 text-ink-2",
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
      <span className="sr-only">Nobody signed in</span>
    </span>
  );
}
