import { brandRedirect } from "@/lib/brand-redirect";
import { auth, can } from "@/lib/auth";
import { CONFIGURATION_TABS, passes } from "@/lib/page-gates";
import { PageTabs } from "@/components/layout/page-tabs";
import { brandUsdToSarRates, DEFAULT_USD_TO_SAR } from "@/db/queries/fx";
import { brandDeliveryRates, DEFAULT_DELIVERY_RATE } from "@/db/queries/delivery-rate";
import { getActiveAccountId, listAccounts } from "@/lib/tenant";
import { AccountsAdmin } from "@/components/account/accounts-admin";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { NotificationRoutesAdmin } from "@/components/notifications/notification-routes-admin";
import { brandMembers, routeRecipients } from "@/db/queries/notifications";
import { AccessRefused } from "@/components/layout/access-refused";

export const dynamic = "force-dynamic";

type TabKey = (typeof CONFIGURATION_TABS)[number]["key"];

interface Props {
  searchParams: Promise<{ tab?: string }>;
}

export const metadata = { title: "Configuration" };

/**
 * Configuration admin — the brand-wide settings: Brands (name, look, the
 * USD→SAR rate, the delivery rate) and Notification routing, switched via the
 * `?tab=` query param so each section stays server-rendered. The tabs and their gates are
 * `CONFIGURATION_TABS` (lib/page-gates), which the sidebar derives from too
 * (D18): it shows Configuration exactly to whoever can open one of them.
 *
 * The 2026-09 IA pass moved the rest out to the surfaces they describe:
 * Products/Angles → the Library, CSV mapping (with Platforms merged in) → the
 * ads Uploads page, Store fields → Store uploads; in 2026-12 Rate rules,
 * Exclusions, the Active window and Column names → Ads settings (16.12).
 * MOVED_TABS keeps every old
 * `?tab=` URL working — those links are in people's bookmarks and in older
 * audit-log context.
 */
const MOVED_TABS: Record<string, string> = {
  products: "/library?tab=products",
  angles: "/library?tab=angles",
  tags: "/library?tab=angles", // pre-rename bookmarks (tag → angle, 2026-09)
  // The ads rules moved to Ads settings (16.12, 2026-12).
  rating: "/ads-settings?tab=rating",
  exclusions: "/ads-settings?tab=exclusions",
  platforms: "/ads-settings?tab=columns",
  mapping: "/ads-settings?tab=columns",
  store_fields: "/store/uploads?tab=fields",
  status: "/ads-settings?tab=window",
};
export default async function CatalogAdminPage({ searchParams }: Props) {
  const user = await auth();
  // Only the tabs this user is allowed to configure.
  const tabs = CONFIGURATION_TABS.filter(
    (t) => user && passes(t.perm, (p) => can(user, p)),
  );
  // No tab this member may configure: say so, in the shell (R-011) — a 404
  // told them the page doesn't exist. Any one of several grants opens it, so
  // the hint names none.
  if (tabs.length === 0) return <AccessRefused page="Configuration" />;

  const { tab } = await searchParams;
  // A tab that moved: send the caller to its new home rather than silently
  // dropping them on Rate rules.
  if (tab && MOVED_TABS[tab]) return brandRedirect(MOVED_TABS[tab]!);
  const requested = tabs.find((t) => t.key === tab);
  // Redirect an unpermitted/unknown tab to the first one they can see.
  if (!requested) return brandRedirect(`/admin/catalog?tab=${tabs[0]!.key}`);
  const active: TabKey = requested.key;

  return (
    <PageShell width="admin">
      <PageHeader eyebrow="Admin" title="Configuration" />

      {/* The shared tab row (W3-2): progress bar, nowrap, scrolls at 375px. */}
      <PageTabs
        tabs={tabs.map((t) => ({
          key: t.key,
          label: t.label,
          href: `/admin/catalog?tab=${t.key}`,
        }))}
        active={active}
      />

      {active === "brands" && (
        <BrandsTab />
      )}
      {active === "notifications" && <NotificationsTab />}
    </PageShell>
  );
}

/** The Brands tab: every brand this user may see, each with its one USD→SAR rate and delivery rate. */
async function BrandsTab() {
  const [list, activeId] = await Promise.all([listAccounts(), getActiveAccountId()]);
  const rates = await brandUsdToSarRates(list.map((a) => a.id));
  const delivery = await brandDeliveryRates(list.map((a) => a.id));
  return (
    <AccountsAdmin
      accounts={list.map((a) => ({
        ...a,
        usdToSar: rates.get(a.id) ?? DEFAULT_USD_TO_SAR,
        deliveryRate: delivery.get(a.id) ?? DEFAULT_DELIVERY_RATE,
      }))}
      activeId={activeId}
    />
  );
}

/**
 * The Notifications tab: who receives which event in this brand
 * (`notify.manage`). Rows derive from the EVENT_TYPES catalog; recipients are
 * the brand's members.
 */
async function NotificationsTab() {
  const [members, recipients] = await Promise.all([brandMembers(), routeRecipients()]);
  return <NotificationRoutesAdmin members={members} recipients={recipients} />;
}
