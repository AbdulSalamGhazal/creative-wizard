import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { auth, can } from "@/lib/auth";
import { getCreativeByName, listAllAngles } from "@/db/queries/creatives";
import { listProducts } from "@/db/queries/products";
import {
  creativeStatusMap,
  statusFor,
  terminatedPlatformsFor,
} from "@/db/queries/creative-status";
import { creativeListFiltersSchema } from "@/validators/creative";
import { rowSplitSchema } from "@/validators/filters";
import { CreativeDetailHeader } from "@/components/creative/creative-detail-header";
import {
  CreativeAnalyticsBody,
  CreativePager,
  CreativeRecordsActivity,
} from "@/components/creative/creative-detail-sections";
import {
  AnalyticsBodySkeleton,
  PagerSkeleton,
  RecordsActivitySkeleton,
} from "@/components/creative/creative-detail-skeletons";
import { AnalyticsDateFilter } from "@/components/creative/analytics-date-filter";
import { NotesPanel } from "@/components/creative/notes-panel";
import { CommentAnchor } from "@/components/comments/comment-anchor-context";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { defaultDateRange } from "@/lib/date-presets";
import { resolvePreferredRange, resolveIncludeExcluded } from "@/db/queries/user-prefs";
import { safeDecodeURIComponent, pickFirst } from "@/lib/url";
import { ExcludedParamToggle } from "@/components/filters/excluded-param-toggle";
import { CompareLink, compareHref } from "@/components/compare/compare-link";
import { RailLinks } from "@/components/layout/rail-links";
import { CanvasLink } from "@/components/canvas/canvas-link";
import { canvasFocusHref } from "@/lib/canvas";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Library filter/sort keys carried into the detail URL so the prev/next pager
// walks the same sequence the user was browsing.
const FILTER_KEYS = [
  "q",
  "productIds",
  "types",
  "statuses",
  "priorities",
  "stages",
  "platforms",
  "angles",
  "sort",
  "view",
  "includeExcluded",
] as const;

type SearchParams = Record<string, string | string[] | undefined>;

function buildQuery(sp: SearchParams, keys: readonly string[]): string {
  const qs = new URLSearchParams();
  for (const k of keys) {
    const first = pickFirst(sp[k]);
    if (first) qs.set(k, first);
  }
  return qs.toString();
}

/**
 * Tab title: "Creative · <name> · Wizard". `getCreativeByName` is cache()-wrapped,
 * so this shares the page's fetch rather than querying twice. An unknown creative
 * falls back to the section name (the page 404s anyway).
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string }>;
}): Promise<Metadata> {
  const { name } = await params;
  const creative = await getCreativeByName(safeDecodeURIComponent(name));
  return { title: creative ? `Creative · ${creative.name}` : "Library" };
}

export default async function CreativeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const refused = await refusePage("/library", "Library");
  if (refused) return refused;

  const { name } = await params;
  const sp = await searchParams;
  const decoded = safeDecodeURIComponent(name);

  const fromRaw = pickFirst(sp.from);
  const toRaw = pickFirst(sp.to);
  const from = fromRaw && ISO_DATE.test(fromRaw) ? fromRaw : undefined;
  const to = toRaw && ISO_DATE.test(toRaw) ? toRaw : undefined;
  // Default to the last 7 days when no range is set (Lifetime is concrete).
  // `from`/`to` stay raw (null when unset) for the picker; `range` is resolved.
  const eff = await resolvePreferredRange(from, to, defaultDateRange());
  const range = { from: eff.from, to: eff.to };
  // Effective Excluded state for the analytics aggregates (records table below
  // always shows every row, badge included — this only governs aggregates).
  const inc = await resolveIncludeExcluded(pickFirst(sp.includeExcluded));

  // Rebuild the Library's filtered/sorted sequence so the pager matches it.
  const navParsed = creativeListFiltersSchema.parse({
    q: pickFirst(sp.q),
    productIds: pickFirst(sp.productIds),
    types: pickFirst(sp.types),
    statuses: pickFirst(sp.statuses),
    priorities: pickFirst(sp.priorities),
    stages: pickFirst(sp.stages),
    platforms: pickFirst(sp.platforms),
    angles: pickFirst(sp.angles),
    sort: pickFirst(sp.sort),
    view: pickFirst(sp.view),
  });
  // Every filter the Library carries into the link — priority, stage and the
  // Excluded state (which moves the 7d/30d spend a spend sort reads) included,
  // or the pager would walk a different sequence than the one on screen.
  const navFilters = {
    q: navParsed.q,
    productIds: navParsed.productIds.length > 0 ? navParsed.productIds : undefined,
    types: navParsed.types.length > 0 ? navParsed.types : undefined,
    statuses: navParsed.statuses.length > 0 ? navParsed.statuses : undefined,
    priorities: navParsed.priorities.length > 0 ? navParsed.priorities : undefined,
    stages: navParsed.stages.length > 0 ? navParsed.stages : undefined,
    platforms: navParsed.platforms.length > 0 ? navParsed.platforms : undefined,
    angles: navParsed.angles.length > 0 ? navParsed.angles : undefined,
    sort: navParsed.sort,
    includeExcluded: pickFirst(sp.includeExcluded) === "1",
  };

  const creative = await getCreativeByName(decoded);
  if (!creative) {
    notFound();
  }

  const user = await auth();
  const canDelete = user ? can(user, "creative.delete") : false;

  // What the editable header needs — and ONLY that, so it renders first (D11).
  // Dynamic status (general + per-platform) + the manual termination set,
  // both account-scoped; the header renders the general badge, the
  // per-platform rows and the Terminate / Reactivate levers from these.
  const [sMap, terminated, allAngles, products] = await Promise.all([
    creativeStatusMap([creative.id]),
    terminatedPlatformsFor(creative.id),
    listAllAngles(),
    listProducts(),
  ]);
  const status = statusFor(sMap, creative.id);

  const filterCtx = buildQuery(sp, FILTER_KEYS);
  const navQuery = buildQuery(sp, [...FILTER_KEYS, "from", "to"]);
  const backHref = filterCtx ? `/library?${filterCtx}` : "/library";

  return (
    <PageShell>
      {/* The comment drawer follows this creative, not the page it sits on. */}
      <CommentAnchor type="creative" id={creative.id} />

      {/* ─────────── Pager (streamed) ─────────── */}
      <Suspense fallback={<PagerSkeleton backHref={backHref} />}>
        <CreativePager
          name={decoded}
          filters={navFilters}
          navQuery={navQuery}
          backHref={backHref}
        />
      </Suspense>

      {/* ─────────── Information ─────────── */}
      <section className="space-y-6">
        <CreativeDetailHeader
          creative={creative}
          status={status}
          terminated={terminated}
          allAngles={allAngles}
          products={products}
        />
        <NotesPanel creativeId={creative.id} initialNotes={creative.notes} />
      </section>

      {/* ─────────── Analytics (body streamed) ───────────
          No frame of its own (R-075): its KPI tiles, charts and tables are
          cards already, and a panel around them cost a phone 16-24px a side.
          The header row is the grouping — the campaign page's section heading
          style (R-048), the controls on its right; the picker is the range's
          one display (R-044). */}
      <section className="space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap border-b border-line pb-3">
          <h2 className="text-label text-ink-3">Analytics</h2>
          {/* Wraps: at 375px the toggle + date (322px) ran past the edge. */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Into Compare with this creative as side A (R-045), and onto
                the Canvas. From lg they live in the rail (2026-11-21). */}
            <RailLinks
              compare={compareHref({ creatives: creative.id }, eff)}
              canvas={canvasFocusHref({ creativeId: creative.id }, eff)}
            />
            <CompareLink side={{ creatives: creative.id }} from={eff.from} to={eff.to} className="lg:hidden" />
            <CanvasLink entity={{ creativeId: creative.id }} from={eff.from} to={eff.to} className="lg:hidden" />
            <ExcludedParamToggle on={inc} />
            <AnalyticsDateFilter
              from={from ?? null}
              to={to ?? null}
              defaultFrom={eff.from}
              defaultTo={eff.to}
            />
          </div>
        </div>

        <Suspense fallback={<AnalyticsBodySkeleton />}>
          <CreativeAnalyticsBody
            creativeId={creative.id}
            range={range}
            includeExcluded={inc}
            isVideo={creative.type === "video"}
            split={rowSplitSchema.parse({ by: pickFirst(sp.by), open: pickFirst(sp.open) })}
          />
        </Suspense>
      </section>

      {/* ─────────── Records · Activity · Danger zone (streamed) ─────────── */}
      <Suspense fallback={<RecordsActivitySkeleton />}>
        <CreativeRecordsActivity
          creativeId={creative.id}
          creativeName={creative.name}
          range={range}
          recordsTitle="Records in these dates"
          canDelete={canDelete}
        />
      </Suspense>
    </PageShell>
  );
}
