import { PlatformLogo } from "@/components/platform/platform-logo";
import { brandRedirect } from "@/lib/brand-redirect";
import { auth, can } from "@/lib/auth";
import { ADS_SETTINGS_TABS, passes } from "@/lib/page-gates";
import { PageTabs } from "@/components/layout/page-tabs";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { AccessRefused } from "@/components/layout/access-refused";
import { getRatingConfig } from "@/db/queries/rating";
import { RatingRulesAdmin } from "@/components/rating/rating-rules-admin";
import { ExclusionRulesAdmin } from "@/components/exclusions/exclusion-rules-admin";
import { listExclusionRules } from "@/db/queries/exclusion-rules";
import { listCampaignOptions } from "@/db/queries/campaign";
import { listParentCampaignOptions } from "@/db/queries/parent-campaign";
import { listCreativeOptions } from "@/db/queries/creatives";
import { MappingsAdmin } from "@/components/platform/mappings-admin";
import { ActiveWindowSetting } from "@/components/creative/status-config-admin";
import { getActiveAccount } from "@/lib/tenant";
import { AD_NETWORK_LABEL } from "@/lib/campaign";
import { plural } from "@/lib/format";
import { Panel } from "@/components/ui/panel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Ads settings" };

type TabKey = (typeof ADS_SETTINGS_TABS)[number]["key"];

/**
 * Ads settings (16.12, 2026-12): the rules that decide how ads are judged and
 * read, in ONE page — Rate rules and Exclusions (from Configuration), the
 * Active window (from the brands table, for the brand in the URL) and
 * Column names (from Upload ads). Each tab keeps the permission it had; the
 * old addresses redirect here. The brand-wide settings (USD→SAR, delivery
 * rate, notification routing) live on Admin → Brands and Notifications.
 */
export default async function AdsSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await auth();
  const tabs = ADS_SETTINGS_TABS.filter(
    (t) => user && passes(t.perm, (p) => can(user, p)),
  );
  if (tabs.length === 0) return <AccessRefused page="Ads settings" />;

  const { tab } = await searchParams;
  const requested = tabs.find((t) => t.key === tab);
  if (!requested) return brandRedirect(`/ads-settings?tab=${tabs[0]!.key}`);
  const active: TabKey = requested.key;

  return (
    <PageShell width="admin">
      <PageHeader title="Ads settings" />
      <PageTabs
        tabs={tabs.map((t) => ({
          key: t.key,
          label: t.label,
          href: `/ads-settings?tab=${t.key}`,
        }))}
        active={active}
      />

      {active === "rating" && <RatingRulesAdmin config={await getRatingConfig()} />}
      {active === "window" && <WindowTab />}
      {active === "exclusions" && <ExclusionsTab />}
      {active === "columns" && (
        <div className="max-w-4xl">
          <MappingsAdmin />
        </div>
      )}
    </PageShell>
  );
}

/** The Active window of the brand in the URL (it was a Brands column, R-068). */
async function WindowTab() {
  const brand = await getActiveAccount();
  return (
    <Panel className="max-w-xl">
      <ActiveWindowSetting brandId={brand.id} hours={brand.statusWindowHours} />
    </Panel>
  );
}

/**
 * Rule-based exclusions (record.exclude). Loads the rules with live counts
 * plus the campaign/creative pickers for the add-rule flow.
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
        hintIcon: <PlatformLogo platform={p.network} />,
      }))}
      campaigns={ruleCampaigns}
      creatives={ruleCreatives.map((c) => ({ id: c.id, name: c.name, hint: c.productName }))}
    />
  );
}
