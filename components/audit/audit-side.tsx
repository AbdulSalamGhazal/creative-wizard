"use client";

import type { ReactNode } from "react";
import { useFilterParams } from "@/components/filters/use-filter-params";
import { UserAvatar } from "@/components/user/user-avatar";
import { panelClass } from "@/components/ui/panel";
import type { AuditCategoryCount } from "@/components/audit/audit-categories";
import { int } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface AuditPersonCount {
  id: string;
  name: string;
  avatarUrl: string | null;
  count: number;
}

const ROW =
  "w-full rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-surface-2 focus-visible:-outline-offset-2";
const TOP = 5;

/**
 * Beside the log: how much happened in the chosen days, who did it, and the
 * sign-ins the list leaves out. A category, a person and the sign-ins are each
 * one click from being the filter; pressing the chosen one again clears it.
 */
export function AuditSide({
  title,
  total,
  peopleCount,
  categories,
  category,
  people,
  actor,
  signIns,
}: {
  /** The chosen days: "These 7 days", "The whole log". */
  title: string;
  /** Actions in them, sign-ins of either kind left out. */
  total: number;
  peopleCount: number;
  /** Biggest first; the sign-ins have their own card. */
  categories: readonly AuditCategoryCount[];
  category: string | null;
  people: readonly AuditPersonCount[];
  actor: string | null;
  signIns: { ok: number; failed: number };
}) {
  const { update } = useFilterParams();
  const toggle = (key: "category" | "actor", value: string, on: boolean) =>
    update((params) => {
      params.delete("before");
      if (on) params.delete(key);
      else params.set(key, value);
    });
  const top = categories.filter((c) => c.value !== "auth").slice(0, TOP);
  const max = Math.max(1, ...top.map((c) => c.count));

  return (
    <div className="grid content-start gap-4 @2xl/main:max-@5xl/main:grid-cols-3">
      <Card title={title}>
        <p className="font-display text-3xl leading-none tabular-nums text-ink">{int(total)}</p>
        <p className="mt-1 text-[13px] text-ink-2">
          action{total === 1 ? "" : "s"}
          {peopleCount > 0 && ` by ${int(peopleCount)} ${peopleCount === 1 ? "person" : "people"}`}
        </p>
        {top.length > 0 && (
          <ul className="-mx-2 mt-3">
            {top.map((c) => (
              <li key={c.value}>
                <button
                  type="button"
                  aria-pressed={category === c.value}
                  onClick={() => toggle("category", c.value, category === c.value)}
                  className={cn(ROW, category === c.value && "bg-module-soft-2")}
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-ink">{c.label}</span>
                    <span className="font-semibold tabular-nums text-ink">{int(c.count)}</span>
                  </span>
                  <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <span
                      className="block h-full rounded-full bg-module"
                      style={{ width: `${Math.max(2, (c.count / max) * 100)}%` }}
                    />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="By person">
        {people.length === 0 ? (
          <p className="text-[13px] text-ink-2">Nobody in these days.</p>
        ) : (
          <ul className="-mx-2 max-h-80 overflow-y-auto">
            {people.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={actor === p.id}
                  onClick={() => toggle("actor", p.id, actor === p.id)}
                  className={cn(ROW, "flex items-center gap-2.5", actor === p.id && "bg-module-soft-2")}
                >
                  <UserAvatar name={p.name} src={p.avatarUrl} size="md" />
                  <span className="min-w-0 flex-1 truncate font-semibold text-ink" dir="auto" title={p.name}>
                    {p.name}
                  </span>
                  <span className="font-semibold tabular-nums text-ink">{int(p.count)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Sign-ins">
        <button
          type="button"
          aria-pressed={category === "auth"}
          onClick={() => toggle("category", "auth", category === "auth")}
          className={cn(ROW, "-mx-2 w-[calc(100%+1rem)] space-y-1.5", category === "auth" && "bg-module-soft-2")}
        >
          <span className="flex justify-between gap-3 text-ink">
            Signed in <span className="font-semibold tabular-nums">{int(signIns.ok)}</span>
          </span>
          <span className={cn("flex justify-between gap-3", signIns.failed > 0 ? "text-neg" : "text-ink")}>
            Failed <span className="font-semibold tabular-nums">{int(signIns.failed)}</span>
          </span>
        </button>
        <p className="mt-1.5 text-xs text-ink-2">
          Hidden from the list until you open them here. A failed sign-in is never hidden.
        </p>
      </Card>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={cn(panelClass(), "min-w-0")}>
      <h2 className="mb-2 text-base font-bold tracking-tight text-ink">{title}</h2>
      {children}
    </section>
  );
}
