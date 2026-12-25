"use server";

import { requirePermission } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { ROUTING_GATE } from "@/lib/page-gates";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { actionError } from "@/lib/action-error";
import { eventMeta, type EventType } from "@/lib/notifications";
import { routableMembers, routeRecipients, setRoute } from "@/db/queries/notifications";
import { setRouteSchema } from "@/validators/notifications";

/**
 * Who receives which event, per brand — the one configurable part of the
 * notification spine. Gated by `notify.manage` (reading your OWN notifications
 * needs nothing) and audited with the before/after recipient sets, because a
 * quiet event is indistinguishable from a broken one unless the change is on
 * the record. It revalidates nothing: the table holds its own ticks.
 */

export interface RoutesActionResult {
  ok: boolean;
  error?: string;
}

/** One tick of "Who is told": start or stop telling one person about one event. */
export async function setNotificationRoute(input: unknown): Promise<RoutesActionResult> {
  try {
    const user = await requirePermission(ROUTING_GATE);
    const parsed = setRouteSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid routing." };
    }
    const eventType = parsed.data.eventType as EventType;
    const { userId, on } = parsed.data;
    const acct = await getActiveAccountId();

    // Only people who can SEE this brand, and the page the event is about, can
    // be told — anything else files notifications nobody can follow. Turning a
    // tick OFF needs neither: a member who lost the page can still be cleared.
    if (on) {
      const member = (await routableMembers()).find((m) => m.id === userId);
      if (!member) return { ok: false, error: "That person can't see this brand." };
      if (member.closed.includes(eventType)) {
        return { ok: false, error: `${member.name} can't open the page this is about.` };
      }
    }

    const before = (await routeRecipients())[eventType] ?? [];
    if (before.includes(userId) === on) return { ok: true };
    await setRoute(acct, eventType, userId, on);
    await logAudit({
      action: AUDIT_ACTIONS.NOTIFY_ROUTES_UPDATE,
      entityType: "notification",
      entityId: eventType,
      entityLabel: eventMeta(eventType)?.label ?? eventType,
      actorUserId: user.id,
      accountId: acct,
      meta: {
        eventType,
        from: [...before].sort(),
        to: (on ? [...before, userId] : before.filter((id) => id !== userId)).sort(),
      },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "notificationRoutes") };
  }
}
