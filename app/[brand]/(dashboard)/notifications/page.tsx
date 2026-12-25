import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { PageTabs } from "@/components/layout/page-tabs";
import {
  listNotifications,
  routableMembers,
  routeRecipients,
  type NotificationTab,
} from "@/db/queries/notifications";
import { can, requireAuth } from "@/lib/auth";
import { ROUTING_GATE } from "@/lib/page-gates";
import { isNotificationCategory, utcDay } from "@/lib/notifications";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { NotificationRoutesAdmin } from "@/components/notifications/notification-routes-admin";

export const dynamic = "force-dynamic";

export const metadata = { title: "Notifications" };

const TABS: NotificationTab[] = ["all", "unread", "archived"];

/**
 * Everything the signed-in user has been told, in this brand. There is no
 * sidebar entry — the bell is the way in — and no permission: the rows are
 * yours, and the query layer scopes every read to you. `?view=who` is who the
 * brand tells about what (`notify.manage`; it left Configuration 2026-12-25).
 */
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    tab?: string;
    categories?: string;
    q?: string;
    page?: string;
  }>;
}) {
  const [user, sp] = await Promise.all([requireAuth(), searchParams]);
  const canRoute = can(user, ROUTING_GATE);
  const who = canRoute && sp.view === "who";

  return (
    <PageShell width="admin">
      <PageHeader
        title="Notifications"
        info={
          who
            ? "Per brand. Nobody is told about what they did themselves."
            : "Clearing archives — nothing here is ever deleted."
        }
      />
      {canRoute && (
        <PageTabs
          tabs={[
            { key: "yours", label: "Yours", href: "/notifications" },
            { key: "who", label: "Who is told", href: "/notifications?view=who" },
          ]}
          active={who ? "who" : "yours"}
        />
      )}
      {who ? <WhoIsTold /> : <Yours sp={sp} />}
    </PageShell>
  );
}

async function WhoIsTold() {
  const [members, recipients] = await Promise.all([routableMembers(), routeRecipients()]);
  return <NotificationRoutesAdmin members={members} recipients={recipients} />;
}

async function Yours({
  sp,
}: {
  sp: { tab?: string; categories?: string; q?: string; page?: string };
}) {
  const tab: NotificationTab = TABS.includes(sp.tab as NotificationTab)
    ? (sp.tab as NotificationTab)
    : "all";
  const categories = (sp.categories ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter((c) => isNotificationCategory(c));
  const q = sp.q?.trim() ?? "";
  const page = Number(sp.page ?? "1");
  const data = await listNotifications({
    tab,
    categories,
    q,
    page: Number.isFinite(page) ? page : 1,
  });
  return (
    <NotificationCenter
      tab={tab}
      categories={categories}
      q={q}
      rows={data.rows}
      total={data.total}
      page={data.page}
      pageSize={data.pageSize}
      unread={data.unread}
      // The day headers' clock, resolved on the SERVER in UTC — the same
      // clock the groups are bucketed by (`utcDay`), so "Today" means the
      // same thing for everyone. It was the KSA day, so 00:00–03:00 KSA
      // labelled today's items "Yesterday" (W1-13).
      today={utcDay(new Date())}
    />
  );
}
