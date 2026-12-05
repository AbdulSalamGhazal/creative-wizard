import { brandRedirect } from "@/lib/brand-redirect";
import { auth, can } from "@/lib/auth";
import { CONFIGURATION_TABS, passes } from "@/lib/page-gates";
import { PageTabs } from "@/components/layout/page-tabs";
import { getRatingConfig } from "@/db/queries/rating";
import { brandUsdToSarRates, DEFAULT_USD_TO_SAR } from "@/db/queries/fx";
import { brandDeliveryRates, DEFAULT_DELIVERY_RATE } from "@/db/queries/delivery-rate";
import { getActiveAccountId, listAccounts } from "@/lib/tenant";
import { RatingRulesAdmin } from "@/components/rating/rating-rules-admin";
import { AccountsAdmin } from "@/components/account/accounts-admin";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { ExclusionRulesAdmin } from "@/components/exclusions/exclusion-rules-admin";
import { NotificationRoutesAdmin } from "@/components/notifications/notification-routes-admin";
import { brandMembers, routeRecipients } from "@/db/queries/notifications";
import { listExclusionRules } from "@/db/queries/exclusion-rules";
import { listCampaignOptions } from "@/db/queries/campaign";
import { listParentCampaignOptions } from "@/db/queries/parent-campaign";
import { AD_NETWORK_LABEL } from "@/lib/campaign";
import { plural } from "@/lib/format";
import { listCreativeOptions } from "@/db/queries/creatives";
import { AccessRefused } from "@/components/layout/access-refused";

export const dynamic = "force-dynamic";

type TabKey = (typeof CONFIGURATION_TABS)[number]["key"];

interface Props {
  searchParams: Promise<{ tab?: string }>;
}

export const metadata = { title: "Configuration" };

/**
 * Configuration admin — the settings with no more natural home: Rate rules,
 * Status, Brands, Exclusions and Notifications, switched via the `?tab=` query
 * param so each section stays server-rendered. The tabs and their gates are
 * `CONFIGURATION_TABS` (lib/page-gates), which the sidebar derives from too
 * (D18): it shows Configuration exactly to whoever can open one of them.
 *
 * The 2026-09 IA pass moved the rest out to the surfaces they describe:
 * Products/Angles → the Library, CSV mapping (with Platforms merged in) → the
 * ads Uploads page, Store fields → Store uploads. MOVED_TABS keeps every old
 * `?tab=` URL working — those links are in people's bookmarks and in older
 * audit-log context.
 */
const MOVED_TABS: Record<string, string> = {
  products: "/library?tab=products",
  angles: "/library?tab=angles",
  tags: "/library?tab=angles", // pre-rename bookmarks (tag → angle, 2026-09)
  platforms: "/uploads?tab=mapping", // merged into CSV mapping
  mapping: "/uploads?tab=mapping",
  store_fields: "/store/uploads?tab=fields",
  status: "/admin/catalog?tab=brands", // the Active window is a Brands column (R-068)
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

      {active === "rating" && <RatingRulesAdmin config={await getRatingConfig()} />}
      {active === "brands" && (
        <BrandsTab />
      )}
      {active === "exclusions" && <ExclusionsTab />}
      {active === "notifications" && <NotificationsTab />}
    </PageShell>
  );
}

/**
 * The Exclusions tab: rule-based exclusions (record.exclude). Loads the rules
 * with live counts plus the campaign/creative pickers for the add-rule flow.
 */
async function ExclusionsTab() {
  const [rules, ruleParents, ruleCampaigns, ruleCreatives] = await Promise.all([
    listExclusionRules(),
    listParentCampaignOptions(),
    listCampaignOptions(),
    listCreativeOptions(),
  ]);
  return (
    <ExclusionRulesAdmin
      rules={rules}
      // A campaign name is unique only per network, so the hint names it —
      // with the ad-set count, which is what the rule will cover.
      parentCampaigns={ruleParents.map((p) => ({
        id: p.id,
        name: p.name,
        hint: `${AD_NETWORK_LABEL[p.network]} · ${plural(p.adSets, "ad set")}`,
      }))}
      campaigns={ruleCampaigns}
      creatives={ruleCreatives.map((c) => ({ id: c.id, name: c.name, hint: c.productName }))}
    />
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
