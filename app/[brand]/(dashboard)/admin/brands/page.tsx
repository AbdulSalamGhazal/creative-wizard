import { can, requireAuth } from "@/lib/auth";
import { BRANDS_GATE } from "@/lib/page-gates";
import { brandUsdToSarRates, DEFAULT_USD_TO_SAR } from "@/db/queries/fx";
import { brandDeliveryRates, DEFAULT_DELIVERY_RATE } from "@/db/queries/delivery-rate";
import { brandActivity } from "@/db/queries/brands";
import { getActiveAccountId, listAccounts } from "@/lib/tenant";
import { AccountsAdmin } from "@/components/account/accounts-admin";
import { AccessRefused } from "@/components/layout/access-refused";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";

export const dynamic = "force-dynamic";

export const metadata = { title: "Brands" };

/**
 * Admin → Brands (2026-12-25; it was Configuration's first tab): every brand
 * this member may open, with the settings that belong to the whole brand, and
 * when its store and its ads last sent anything.
 */
export default async function BrandsPage() {
  const user = await requireAuth();
  if (!can(user, BRANDS_GATE)) return <AccessRefused page="Brands" perm={BRANDS_GATE} />;

  const [list, activeId] = await Promise.all([listAccounts(), getActiveAccountId()]);
  const ids = list.map((a) => a.id);
  const [rates, delivery, activity] = await Promise.all([
    brandUsdToSarRates(ids),
    brandDeliveryRates(ids),
    brandActivity(ids),
  ]);
  return (
    <PageShell width="admin">
      <PageHeader eyebrow="Admin" title="Brands" />
      <AccountsAdmin
        accounts={list.map((a) => ({
          ...a,
          usdToSar: rates.get(a.id) ?? DEFAULT_USD_TO_SAR,
          deliveryRate: delivery.get(a.id) ?? DEFAULT_DELIVERY_RATE,
          activity: activity.get(a.id)!,
        }))}
        activeId={activeId}
        canDelete={user.role === "admin"}
      />
    </PageShell>
  );
}
