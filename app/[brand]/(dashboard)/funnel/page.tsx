import { ListHeading } from "@/components/creative/list-heading";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";
import { defaultDateRange } from "@/lib/date-presets";
import {
  resolveIncludeExcluded,
  resolvePreferredRange,
  resolveStripFilters,
} from "@/db/queries/user-prefs";
import {
  campaignFunnel,
  funnelDays,
  funnelLastDay,
  platformFunnel,
  platformCampaignFunnel,
} from "@/db/queries/funnel";
import { listProducts } from "@/db/queries/products";
import { listAllAngles } from "@/db/queries/creatives";
import { FilterStrip } from "@/components/filters/filter-strip";
import { FunnelComparePill } from "@/components/funnel/funnel-compare-pill";
import { FunnelDaysTable } from "@/components/funnel/funnel-days-table";
import { FunnelEmpty } from "@/components/funnel/funnel-empty";
import { FunnelNotes } from "@/components/funnel/funnel-notes";
import { FunnelSteps } from "@/components/funnel/funnel-steps";
import { PlatformFunnelComparison } from "@/components/funnel/platform-funnel-comparison";
import { CampaignFunnelTable } from "@/components/funnel/campaign-funnel-table";
import { dashboardFiltersSchema, funnelCompareSchema, funnelDaysSchema } from "@/validators/filters";
import { pickFirst } from "@/lib/url";
import { dayRange } from "@/lib/format";
import { biggestFall, stepRateKey } from "@/lib/funnel-drop";
import {
  chartDates,
  compareDates,
  funnelWindows,
  missedConversions,
  readDates,
  stepBlame,
  sumDays,
} from "@/lib/funnel-days";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { AdDataGate } from "@/components/ui/no-ad-data-state";
import { BREAKDOWN_LEVEL_LABEL, parseBreakdownLevel } from "@/lib/breakdown-level";
import { LevelSwitch } from "@/components/filters/level-switch";
import { ParamSwitch } from "@/components/filters/param-switch";

export const dynamic = "force-dynamic";

const TRAILING_DAYS_DEFAULT = 7; // every Ads page opens on the last 7 days (2026-12)

type SearchParams = Record<string, string | string[] | undefined>;
export const metadata = { title: "Funnel" };

export default async function FunnelPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const refused = await refusePage("/funnel", "Funnel");
  if (refused) return refused;

  const params = await searchParams;
  const [products, angles] = await Promise.all([listProducts(), listAllAngles()]);
  // Remembered filters (D20): only the ones this page's queries apply.
  // Type and Angles apply here too (2026-12).
  const applies = ["platforms", "productIds", "types", "angles"] as const;
  const resolved = await resolveStripFilters(params, {
    keys: applies,
    platforms: PLATFORMS_WITH_CREATIVES,
    productIds: products.map((p) => p.id),
    angles,
  });
  const parsed = dashboardFiltersSchema.parse({
    from: pickFirst(params.from),
    to: pickFirst(params.to),
    productIds: resolved.productIds,
    platforms: resolved.platforms,
    types: resolved.types,
    angles: resolved.angles,
    includeExcluded: pickFirst(params.includeExcluded),
  });

  // Effective Excluded state: URL param wins, else the user's saved default.
  const includeExcluded = await resolveIncludeExcluded(
    pickFirst(params.includeExcluded),
  );

  const range = await resolvePreferredRange(
    pickFirst(params.from),
    pickFirst(params.to),
    defaultDateRange(TRAILING_DAYS_DEFAULT),
  );
  const from = range.from;
  const to = range.to;
  const filters = {
    from,
    to,
    platforms: parsed.platforms.length > 0 ? parsed.platforms : undefined,
    productIds: parsed.productIds.length > 0 ? parsed.productIds : undefined,
    types: parsed.types.length > 0 ? parsed.types : undefined,
    angles: parsed.angles.length > 0 ? parsed.angles : undefined,
    includeExcluded,
  };

  // ONE level for the page's two campaign-side tables (2026-11): by CAMPAIGN
  // (the default, the clean URL) or by AD SET (`?level=adset`).
  const level = parseBreakdownLevel(pickFirst(params.level));
  const noun = BREAKDOWN_LEVEL_LABEL[level].toLowerCase();
  // ONE table (2026-12, Ads list 9.22): grouped by platform (the platform
  // rows, each opening to its campaigns or ad sets) or the flat list. Only
  // the shown one is read.
  const grouped = pickFirst(params.group) !== "none";

  // The dates compared with (`?against=`): a second window, never a filter.
  const against = funnelCompareSchema.parse(pickFirst(params.against));
  const window = { from, to };
  const compare = compareDates(window, against);

  const listed = chartDates(window, funnelDaysSchema.parse(pickFirst(params.days)));

  // Everything above the last table is summed from ONE scan by day and
  // platform. It runs first because it also says which platforms report a step
  // only as zeros, which the table's queries then leave out of that step.
  const { now, before, all, silent, silentBefore } = funnelWindows(
    await funnelDays({ ...filters, ...readDates(window, compare, listed) }),
    window,
    compare,
    listed,
  );
  const current = sumDays(now);
  const previous = sumDays(before);
  const inNow = { ...filters, silent };
  const inBefore = previous && compare && { ...filters, ...compare, silent: silentBefore };
  const [campaigns, campaignsBefore, platforms, platformsBefore, inside, insideBefore] =
    await Promise.all([
      grouped ? [] : campaignFunnel(inNow, level),
      grouped || !inBefore ? [] : campaignFunnel(inBefore, level),
      grouped ? platformFunnel(inNow) : [],
      grouped && inBefore ? platformFunnel(inBefore) : [],
      grouped ? platformCampaignFunnel(inNow, level) : [],
      grouped && inBefore ? platformCampaignFunnel(inBefore, level) : [],
    ]);

  const fall = current && previous && biggestFall(current, previous);
  const fell = fall && stepRateKey(fall.from, fall.to);
  // A different number of days with results: counts are compared per day.
  const perDay = current && previous ? current.days / previous.days : 1;
  const lastDay = current ? null : await funnelLastDay(filters);

  // The one table's title, and its two switches: platform rows or the flat
  // list, and what a row (or a platform) holds.
  const heading = (
    <ListHeading
      title={grouped ? "By platform" : `By ${noun}`}
      count={
        grouped
          ? `${platforms.length} platform${platforms.length === 1 ? "" : "s"}`
          : `${campaigns.length} ${noun}${campaigns.length === 1 ? "" : "s"}`
      }
      beside={
        compare && previous ? (
          <span className="text-xs text-ink-2">against {dayRange(compare.from, compare.to)}</span>
        ) : undefined
      }
    >
      <ParamSwitch
        param="group"
        label="Group by platform"
        options={[
          { value: "platform", label: "On" },
          { value: "none", label: "Off" },
        ]}
        value={grouped ? "platform" : "none"}
        defaultValue="platform"
        ariaLabel="Group the rows by platform"
      />
      <LevelSwitch level={level} />
    </ListHeading>
  );

  return (
    <PageShell>
      <PageHeader
        title="Funnel"
        // Stated once for the whole page: every query here drops google
        // (phase 2 — it reports no funnel steps, so including it would put its
        // purchases in CvR while its ATC column stayed empty).
        rightSlot={
          <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
            <PlatformLogo platform="google" />
            Google is left out — it doesn&apos;t report these steps.
          </span>
        }
      />
      <FilterStrip
        includeExcludedDefault={includeExcluded}
        products={products}
        angles={angles}
        defaultFrom={from}
        defaultTo={to}
        applies={applies}
        resolvedFilters={resolved}
        platformScope="creative"
        afterDate={<FunnelComparePill from={from} to={to} value={against} />}
      />

      <AdDataGate>
        {!current ? (
          <FunnelEmpty from={from} to={to} lastDay={lastDay} />
        ) : (
          <>
            <FunnelNotes
              now={now}
              before={before}
              silent={silent}
              range={window}
              compare={compare}
              current={current}
              previous={previous}
            />
            <FunnelSteps
              rows={all}
              now={now}
              range={window}
              listed={listed}
              compare={compare}
              current={current}
              previous={previous}
              fall={fall}
              blame={fall && stepBlame(now, before, fall.from, fall.to)}
              missed={fall && missedConversions(current, fall)}
            />
            <div className="grid grid-cols-1 items-start gap-4 @min-[134rem]/main:grid-cols-2 [&>*]:min-w-0">
              <FunnelDaysTable
                rows={all}
                range={window}
                listed={listed}
                compare={compare}
                current={current}
              />
              {grouped ? (
                <PlatformFunnelComparison
                  heading={heading}
                  platforms={platforms}
                  campaigns={inside}
                  before={previous && { platforms: platformsBefore, campaigns: insideBefore }}
                  total={current}
                  totalBefore={previous}
                  fell={fell}
                  perDay={perDay}
                  level={level}
                  from={from}
                  to={to}
                />
              ) : (
                <CampaignFunnelTable
                  heading={heading}
                  rows={campaigns}
                  before={previous && campaignsBefore}
                  fell={fell}
                  perDay={perDay}
                  from={from}
                  to={to}
                  level={level}
                />
              )}
            </div>
          </>
        )}
      </AdDataGate>
    </PageShell>
  );
}
