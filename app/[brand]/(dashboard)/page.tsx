import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandSetupList } from "@/components/account/brand-setup-list";
import { HomeAttention, HomeBrandTable, HomeFacts, HomeFigures } from "@/components/home/home-sections";
import { HomeAttentionSkeleton, HomeFiguresSkeleton } from "@/components/home/home-skeletons";
import { HomeDates } from "@/components/home/home-dates";
import { PageHeader } from "@/components/layout/page-header";
import { PageShell } from "@/components/layout/page-shell";
import { auth, can, requireAuth } from "@/lib/auth";
import { brandRedirect, brandRedirectKeepingQuery } from "@/lib/brand-redirect";
import { explicitRange, todayIso } from "@/lib/date-presets";
import { greeting, homeAccess, homeRange, isOverviewLink } from "@/lib/home";
import { firstOpenPage } from "@/lib/page-gates";
import { getActiveAccount, listAccounts } from "@/lib/tenant";
import { pickFirst } from "@/lib/url";
import { homeParamsSchema } from "@/validators/home";

/** The layout's brand template skips a page in its own segment, so Home names its brand itself. */
export async function generateMetadata(): Promise<Metadata> {
  if (!(await auth()) || (await listAccounts()).length === 0) return { title: "Home" };
  return { title: { absolute: `${(await getActiveAccount()).name} · Home · Wizard` } };
}

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The brand's Home (2026-12-25, Admin list 6.1–6.12): one page across the
 * modules, and the one a brand opens on. It works nothing out itself: Budget's
 * model, Pricing · Results' CML, and the alerts' own rules.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // The front door: someone it is closed to lands on the first page they can
  // open, never on a refusal.
  const user = await requireAuth();
  const open = firstOpenPage((p) => can(user, p));
  if (open !== "/") return brandRedirect(open);

  const sp = await searchParams;
  // The Overview lived here until 2026-12-25: its old links still land on it.
  if (isOverviewLink(sp)) return brandRedirectKeepingQuery("/overview", sp);

  const params = homeParamsSchema.parse({ from: pickFirst(sp.from), to: pickFirst(sp.to) });
  const picked = explicitRange(params.from, params.to);
  const today = todayIso();
  const range = homeRange(params.from, params.to, today);
  const part = {
    range,
    today,
    see: homeAccess((p) => can(user, p)),
    query: picked ? `?from=${picked.from}&to=${picked.to}` : "",
  };

  const brand = await getActiveAccount();

  return (
    <PageShell>
      <PageHeader
        title={greeting(user.name)}
        subtitle={
          <Suspense key={`facts ${range.from} ${range.to}`} fallback={<bdi>{brand.name}</bdi>}>
            <HomeFacts brand={brand.name} range={range} today={today} see={part.see} />
          </Suspense>
        }
        rightSlot={<HomeDates from={params.from ?? null} to={params.to ?? null} resolved={range} />}
      />
      <Suspense fallback={null}>
        <BrandSetupList />
      </Suspense>
      <Suspense key={`figures ${range.from} ${range.to}`} fallback={<HomeFiguresSkeleton />}>
        <HomeFigures {...part} />
      </Suspense>
      {/* An only card (one brand, or nothing to act on that they may see) takes the row. */}
      <div className="grid grid-cols-1 gap-4 empty:hidden @4xl/main:grid-cols-12 @4xl/main:items-start [&>*:only-child]:col-span-full">
        <Suspense fallback={<HomeAttentionSkeleton />}>
          <HomeAttention today={today} />
        </Suspense>
        <Suspense fallback={null}>
          <HomeBrandTable {...part} />
        </Suspense>
      </div>
    </PageShell>
  );
}
