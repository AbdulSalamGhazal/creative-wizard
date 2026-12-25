"use client";

import { useState, useTransition } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { UserAvatar } from "@/components/user/user-avatar";
import { EVENT_TYPES, type EventType } from "@/lib/notifications";
import { setNotificationRoute } from "@/app/actions/notification-routes";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { RoutableMember } from "@/db/queries/notifications";

const cellKey = (event: EventType, userId: string) => `${event} ${userId}`;

/**
 * Who hears about what, in THIS brand: events down the side, people across the
 * top, one tick each — saved as it is ticked (2026-12-25; every event had its
 * own menu and its own Save). The rows derive from `EVENT_TYPES`.
 */
export function NotificationRoutesAdmin({
  members,
  recipients,
}: {
  members: RoutableMember[];
  /** eventType → user ids, as stored. */
  recipients: Record<string, string[]>;
}) {
  const [on, setOn] = useState<ReadonlySet<string>>(
    () => new Set(EVENT_TYPES.flatMap((e) => (recipients[e.key] ?? []).map((id) => cellKey(e.key, id)))),
  );
  const [, startTransition] = useTransition();

  const put = (key: string, value: boolean) =>
    setOn((s) => {
      const next = new Set(s);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });

  const toggle = (event: EventType, userId: string, value: boolean) => {
    const key = cellKey(event, userId);
    put(key, value);
    startTransition(async () => {
      const res = await safeAction(() => setNotificationRoute({ eventType: event, userId, on: value }));
      if (res.ok) return;
      put(key, !value);
      toastActionFailure(res, "Couldn't save that tick");
    });
  };

  return (
    <div className="relative isolate overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-line bg-surface-2">
            <th scope="col" className="sticky left-0 z-10 min-w-40 bg-surface-2 px-3 py-2.5 text-left text-label font-medium text-ink-2">
              Event
            </th>
            {members.map((m) => (
              <th key={m.id} scope="col" title={m.email} className="px-2 py-2.5 font-medium text-ink">
                <span className="flex flex-col items-center gap-1">
                  <UserAvatar name={m.name} src={m.avatarUrl} size="sm" />
                  <span className="max-w-24 truncate" dir="auto">
                    {m.name}
                  </span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {EVENT_TYPES.map((event) => (
            <tr key={event.key}>
              <th scope="row" title={event.description} className="sticky left-0 z-10 bg-surface px-3 py-2.5 text-left font-normal text-ink">
                {event.label}
              </th>
              {members.map((m) => {
                const closed = m.closed.includes(event.key);
                return (
                  <td
                    key={m.id}
                    className="px-2 py-2.5 text-center"
                    title={closed ? `${m.name} can't open the page this is about.` : undefined}
                  >
                    {closed ? (
                      <span className="text-ink-3">
                        <span aria-hidden>—</span>
                        <span className="sr-only">{m.name} can&rsquo;t open the page this is about.</span>
                      </span>
                    ) : (
                      <Checkbox
                        checked={on.has(cellKey(event.key, m.id))}
                        onCheckedChange={(v) => toggle(event.key, m.id, v === true)}
                        aria-label={`Tell ${m.name} about: ${event.label}`}
                        className="align-middle"
                      />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
