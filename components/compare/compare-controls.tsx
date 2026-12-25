"use client";

import { PlatformLogo } from "@/components/platform/platform-logo";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/lib/brand-nav";
import { useNavTransition } from "@/lib/nav-progress";
import { Check, ChevronDown, Plus, RotateCcw, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { COMPARE_COLORS } from "@/components/charts/compare-chart";
import { PLATFORM_LABEL, TYPE_OPTIONS } from "@/lib/palette";
import { AD_NETWORK_LABEL } from "@/lib/campaign";
import {
  SIDE_EXTRAS,
  SIDE_LEVELS,
  fitsExtras,
  pruneBelow,
  type SideExtra,
  type SideLevel,
} from "@/lib/compare-side";
import { joinCsvText } from "@/lib/csv-params";
import { cn } from "@/lib/utils";
import type { CompareDimensionRow } from "@/db/queries/performance";
import { OWN_LANDING_PAGE, type CompareSide, type SideKey } from "@/lib/compare-params";
import { ExcludedParamToggle } from "@/components/filters/excluded-param-toggle";
import { panelClass } from "@/components/ui/panel";

type Platform = CompareDimensionRow["platform"];

interface Props {
  /** Effective Excluded-toggle state (URL param → saved pref → hidden). */
  includeExcluded: boolean;
  dimensions: CompareDimensionRow[];
  sides: CompareSide[];
  /** The shared window as the URL states it (null = not in the URL). */
  from: string | null;
  to: string | null;
  /**
   * The shared window the page RAN — URL → saved range → last 7 days, the same
   * resolution as every other range page (R-067). Applies to sides without
   * their own window.
   */
  range: { from: string; to: string };
}

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}
function toggle(arr: string[], v: string): string[] {
  return arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];
}

export function CompareControls({ dimensions, sides, from, to, range, includeExcluded }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useNavTransition();

  const update = (mut: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(searchParams.toString());
    mut(p);
    const qs = p.toString();
    startTransition(() =>
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }),
    );
  };
  /** One navigation for one OR several side params (a pick also prunes the
   *  picks below it that it no longer contains). */
  const setParams = (next: Record<string, string[]>) =>
    update((p) => {
      for (const [key, values] of Object.entries(next)) {
        if (values.length) p.set(key, joinCsvText(values));
        else p.delete(key);
      }
    });
  const setRange = (f: string | null, t: string | null) =>
    update((p) => {
      if (f) p.set("from", f);
      else p.delete("from");
      if (t) p.set("to", t);
      else p.delete("to");
    });
  const setSideRange = (prefix: SideKey, f: string | null, t: string | null) =>
    update((p) => {
      if (f) p.set(`${prefix}From`, f);
      else p.delete(`${prefix}From`);
      if (t) p.set(`${prefix}To`, t);
      else p.delete(`${prefix}To`);
    });
  const addSideC = () => update((p) => p.set("sides", "3"));
  const removeSideC = () =>
    update((p) => {
      [
        "sides",
        "cPlatforms",
        "cParents",
        "cCampaigns",
        "cCreatives",
        "cLandingPages",
        "cProducts",
        "cTypes",
        "cAngles",
        "cFrom",
        "cTo",
      ].forEach(
        (k) => p.delete(k),
      );
    });

  const sharedRange = range;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <DateRangePicker from={from} to={to} onChange={setRange} remember fallback={range} />
        <ExcludedParamToggle on={includeExcluded} />
        <span className="text-xs text-ink-2">
          Shared window — sides without their own window follow it.
        </span>
      </div>
      <div
        className={cn(
          "grid grid-cols-1 gap-4",
          sides.length >= 3
            ? "@4xl/main:grid-cols-3"
            : "@2xl/main:grid-cols-2 @4xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem]",
        )}
      >
        {sides.map((side, i) => (
          <SideCard
            key={side.key}
            side={side}
            accent={COMPARE_COLORS[i % COMPARE_COLORS.length]!}
            dimensions={dimensions}
            sharedRange={sharedRange}
            setParams={setParams}
            setSideRange={setSideRange}
            onRemove={side.key === "c" ? removeSideC : undefined}
          />
        ))}
        {sides.length === 2 && (
          // The empty third column: as tall as the side cards beside it.
          <button
            type="button"
            onClick={addSideC}
            className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-dashed border-line-2 px-4 text-sm font-semibold text-ink-2 transition-colors hover:bg-surface hover:text-ink @2xl/main:col-span-2 @4xl/main:col-span-1 @4xl/main:flex-col"
          >
            <Plus className="w-4 h-4" />
            Add side C
          </button>
        )}
      </div>
    </div>
  );
}

/** The level names' column — keyed to the CARD: three sides on a laptop are as
 *  narrow as a phone, where the wide column pushed the date button out. */
const LEVEL_LABEL = "text-xs text-ink-2 w-16 @[21rem]:w-24 shrink-0 pt-2";

interface Option {
  value: string;
  label: string;
  sub?: string;
  /** The option IS this platform: its logo goes before the label. */
  platform?: string;
  /** The platform or network `sub` names: its logo goes before `sub`. */
  subPlatform?: string;
}

function SideCard({
  side,
  accent,
  dimensions,
  sharedRange,
  setParams,
  setSideRange,
  onRemove,
}: {
  side: CompareSide;
  accent: string;
  dimensions: CompareDimensionRow[];
  sharedRange: { from: string; to: string } | undefined;
  setParams: (next: Record<string, string[]>) => void;
  setSideRange: (prefix: SideKey, f: string | null, t: string | null) => void;
  onRemove?: () => void;
}) {
  const prefix = side.key;
  const paramOf = (l: string) => `${prefix}${l[0]!.toUpperCase()}${l.slice(1)}`;
  /** One navigation: every level and folded pick of the side. */
  const writeSide = (next: CompareSide) =>
    setParams(
      Object.fromEntries(
        [...SIDE_LEVELS, ...SIDE_EXTRAS].map((l) => [paramOf(l), next[l] as string[]]),
      ),
    );
  // A pick that changes one level drops the picks below it that no longer
  // fit, in the same navigation (`pruneBelow`).
  const pick = (level: SideLevel, v: string) =>
    writeSide(pruneBelow({ ...side, [level]: toggle(side[level], v) }, level, dimensions));
  /** A folded pick (14.9) sits above every level, so it may prune them all. */
  const pickExtra = (extra: SideExtra, v: string) =>
    writeSide(
      pruneBelow(
        { ...side, [extra]: toggle(side[extra] as string[], v) } as CompareSide,
        "extras",
        dimensions,
      ),
    );

  // The folded picks' options, from every row Compare covers.
  const productOpts: Option[] = [];
  const productSeen = new Set<string>();
  const angleSet = new Set<string>();
  for (const d of dimensions) {
    if (!productSeen.has(d.productId)) {
      productSeen.add(d.productId);
      productOpts.push({ value: d.productId, label: d.productName });
    }
    for (const a of d.creativeAngles) angleSet.add(a);
  }
  productOpts.sort((x, y) => x.label.localeCompare(y.label));
  const angleOpts: Option[] = [...angleSet]
    .sort((x, y) => x.localeCompare(y))
    .map((a) => ({ value: a, label: a }));
  const extrasSet = side.products.length + side.types.length + side.angles.length;
  // Folded by default (14.9), so the list stays short; a side that already
  // uses one opens with it showing.
  const [moreOpen, setMoreOpen] = useState(extrasSet > 0);
  const scoped = extrasSet > 0 ? dimensions.filter((d) => fitsExtras(d, side)) : dimensions;
  const platformOpts = uniq(scoped.map((d) => d.platform)) as Platform[];

  // Cascading, top to bottom: Platform → Campaign → Ad set → Creative →
  // Landing page. Each level's options reflect what is picked above it; an
  // empty level = "all".
  const platformPool = scoped.filter(
    (d) => side.platforms.length === 0 || side.platforms.includes(d.platform),
  );
  // CAMPAIGNS (2026-11): one option per campaign, named with its network — a
  // name is unique only per network, so the id is the value.
  const parentSeen = new Set<string>();
  const parentOpts: Option[] = [];
  for (const d of platformPool) {
    if (d.parentId === null || d.parentName === null || parentSeen.has(d.parentId)) continue;
    parentSeen.add(d.parentId);
    parentOpts.push({
      value: d.parentId,
      label: d.parentName,
      sub: d.parentNetwork ? AD_NETWORK_LABEL[d.parentNetwork] : undefined,
      subPlatform: d.parentNetwork ?? undefined,
    });
  }
  // A name on two networks would read as one campaign in the summary and the
  // chips (they show the label alone) — so only THOSE carry their network.
  const nameCount = new Map<string, number>();
  for (const o of parentOpts) nameCount.set(o.label, (nameCount.get(o.label) ?? 0) + 1);
  for (const o of parentOpts) {
    if ((nameCount.get(o.label) ?? 0) > 1 && o.sub) {
      o.label = `${o.label} (${o.sub})`;
      o.sub = undefined; // said once
    }
  }
  parentOpts.sort((x, y) => x.label.localeCompare(y.label));

  const campaignPool = platformPool.filter(
    (d) =>
      side.parents.length === 0 || (d.parentId !== null && side.parents.includes(d.parentId)),
  );
  const campaignOpts = uniq(campaignPool.map((d) => d.campaign));
  // One campaign name belongs to exactly one platform (E060), so this is 1:1.
  const platformByCampaign = new Map<string, Platform>(
    campaignPool.map((d) => [d.campaign, d.platform]),
  );

  const creativePool = campaignPool.filter(
    (d) => side.campaigns.length === 0 || side.campaigns.includes(d.campaign),
  );
  const seen = new Set<string>();
  const creativeOpts: Option[] = [];
  for (const d of creativePool) {
    if (seen.has(d.creativeId)) continue;
    seen.add(d.creativeId);
    creativeOpts.push({
      value: d.creativeId,
      label: d.creativeName,
      sub: d.productName,
    });
  }

  // Landing pages the chosen platforms + campaigns + creatives sent traffic
  // to; "Product page" (no @code) first when any record had none.
  const landingPool = creativePool.filter(
    (d) => side.creatives.length === 0 || side.creatives.includes(d.creativeId),
  );
  const landingSeen = new Set<string>();
  const landingOpts: Option[] = [];
  let hasOwnPage = false;
  for (const d of landingPool) {
    if (d.landingPageId === null) {
      hasOwnPage = true;
      continue;
    }
    if (landingSeen.has(d.landingPageId)) continue;
    landingSeen.add(d.landingPageId);
    landingOpts.push({
      value: d.landingPageId,
      label: d.landingPageName ?? d.landingPageId,
      sub: d.landingPageCode ? `@${d.landingPageCode} · ${d.productName}` : d.productName,
    });
  }
  landingOpts.sort((x, y) => x.label.localeCompare(y.label));
  if (hasOwnPage) {
    landingOpts.unshift({ value: OWN_LANDING_PAGE, label: "Product page", sub: "No @code" });
  }

  const hasOwnWindow = Boolean(side.from && side.to);

  return (
    <div className={cn(panelClass(), "relative @container space-y-2.5 overflow-hidden")}>
      <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: accent }} />
      <div className="flex items-center gap-2">
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ background: accent }}
        />
        <h3 className="text-base font-bold tracking-tight text-ink">{side.label}</h3>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="ml-auto text-ink-3 hover:text-neg transition-colors"
            aria-label={`Remove ${side.label}`}
            title={`Remove ${side.label}`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Side-specific window — overrides the shared one for this side only.
          In a card too narrow for both, the dates go under the label: a
          custom range is the widest thing here and must show BOTH ends. */}
      <div className="space-y-1.5 @[19rem]:flex @[19rem]:items-start @[19rem]:gap-2 @[19rem]:space-y-0">
        <span className={LEVEL_LABEL}>Window</span>
        <div className="flex-1 min-w-0 flex items-center gap-1.5 flex-wrap">
          <DateRangePicker
            pageRange={false}
            named
            from={side.from}
            to={side.to}
            onChange={(f, t) => setSideRange(prefix, f, t)}
            fallback={sharedRange}
          />
          {hasOwnWindow ? (
            <button
              type="button"
              onClick={() => setSideRange(prefix, null, null)}
              className="inline-flex items-center gap-1 h-8 px-2 rounded-md border border-line text-[11px] text-ink-3 hover:text-ink hover:bg-surface-2 transition-colors"
              title="Drop this side's own window and follow the shared one"
            >
              <RotateCcw className="w-3 h-3" />
              Use shared
            </button>
          ) : (
            <span className="text-xs text-ink-2">shared</span>
          )}
        </div>
      </div>

      <MultiSelect
        label="Platform"
        options={platformOpts.map((p) => ({
          value: p,
          label: PLATFORM_LABEL[p],
          platform: p,
        }))}
        selected={side.platforms}
        allLabel="All except Google"
        onToggle={(v) => pick("platforms", v)}
      />
      <MultiSelect
        label="Campaign"
        options={parentOpts}
        selected={side.parents}
        onToggle={(v) => pick("parents", v)}
        // The value is an id: one that is no longer an option (deleted, or
        // on a platform Compare doesn't cover) must not print as a uuid.
        fallbackLabel="Unavailable campaign"
      />
      <MultiSelect
        label="Ad set"
        options={campaignOpts.map((c) => {
          const p = platformByCampaign.get(c);
          return {
            value: c,
            label: c,
            sub: p ? PLATFORM_LABEL[p] : undefined,
            subPlatform: p,
          };
        })}
        selected={side.campaigns}
        onToggle={(v) => pick("campaigns", v)}
      />
      <MultiSelect
        label="Creative"
        options={creativeOpts}
        selected={side.creatives}
        onToggle={(v) => pick("creatives", v)}
      />
      <MultiSelect
        label="Landing page"
        options={landingOpts}
        selected={side.landingPages}
        onToggle={(v) => pick("landingPages", v)}
      />

      {/* Product · Type · Angle — folded away by default (14.9). */}
      <button
        type="button"
        onClick={() => setMoreOpen((o) => !o)}
        aria-expanded={moreOpen}
        className="inline-flex items-center gap-1 text-[11px] text-ink-2 hover:text-ink transition-colors"
      >
        <ChevronDown
          className={cn("w-3 h-3 transition-transform", !moreOpen && "-rotate-90")}
        />
        Product · Type · Angle
        {!moreOpen && extrasSet > 0 && (
          <span className="tabular-nums text-ink">({extrasSet})</span>
        )}
      </button>
      {moreOpen && (
        <div className="space-y-2.5">
          <MultiSelect
            label="Product"
            options={productOpts}
            selected={side.products}
            onToggle={(v) => pickExtra("products", v)}
            fallbackLabel="Unavailable product"
          />
          <MultiSelect
            label="Type"
            options={TYPE_OPTIONS}
            selected={side.types}
            onToggle={(v) => pickExtra("types", v)}
          />
          <MultiSelect
            label="Angle"
            options={angleOpts}
            selected={side.angles}
            onToggle={(v) => pickExtra("angles", v)}
          />
        </div>
      )}
    </div>
  );
}

function MultiSelect({
  label,
  options,
  selected,
  onToggle,
  fallbackLabel,
  allLabel = "All",
}: {
  label: string;
  options: Option[];
  selected: string[];
  onToggle: (v: string) => void;
  /** Shown for a selected value that is no longer an option (default: the value). */
  fallbackLabel?: string;
  /** What an empty pick means, when it isn't simply everything. */
  allLabel?: string;
}) {
  const labelFor = (v: string) =>
    options.find((o) => o.value === v)?.label ?? fallbackLabel ?? v;
  // A chip shows the label alone, so it carries whichever logo the option has.
  const logoFor = (v: string) => {
    const o = options.find((x) => x.value === v);
    return o?.platform ?? o?.subPlatform;
  };
  const summary =
    selected.length === 0 ? allLabel : selected.map(labelFor).join(", ");
  return (
    <div className="flex items-start gap-2">
      <span className={LEVEL_LABEL}>
        {label}
      </span>
      <div className="flex-1 min-w-0 space-y-1.5">
        <Popover>
          <PopoverTrigger className="w-full min-w-0 flex items-center justify-between gap-2 rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-xs hover:border-line-2 transition-colors">
            <span
              className={
                "min-w-0 truncate text-left " +
                (selected.length ? "text-ink" : "text-ink-3")
              }
              title={selected.length ? summary : undefined}
            >
              {summary}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-ink-3 shrink-0" />
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-[34rem] max-w-[90vw] p-0"
          >
          <Command>
            <CommandInput placeholder={`Search ${label.toLowerCase()}…`} />
            <CommandList className="max-h-72">
              <CommandEmpty>No matches.</CommandEmpty>
              <CommandGroup>
                {options.map((o) => {
                  const isSel = selected.includes(o.value);
                  return (
                    <CommandItem
                      key={o.value}
                      value={`${o.value} ${o.label} ${o.sub ?? ""}`}
                      onSelect={() => onToggle(o.value)}
                      className="flex items-center gap-2"
                    >
                      <span
                        className={
                          "w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 " +
                          (isSel
                            ? "bg-primary border-primary text-primary-foreground"
                            : "border-line-2")
                        }
                      >
                        {isSel && <Check className="w-3 h-3" />}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-1.5 min-w-0">
                          {o.platform && <PlatformLogo platform={o.platform} />}
                          <span className="truncate">{o.label}</span>
                        </span>
                        {o.sub && (
                          <span className="block truncate text-[10px] text-ink-2">
                            {o.subPlatform && (
                              <PlatformLogo platform={o.subPlatform} className="mr-1" />
                            )}
                            {o.sub}
                          </span>
                        )}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
          </PopoverContent>
        </Popover>
        {selected.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {selected.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => onToggle(v)}
                title={`Remove ${labelFor(v)}`}
                className="group inline-flex max-w-full items-center gap-1 rounded-sm border border-line bg-surface px-1.5 py-0.5 text-[10px] text-ink-2 hover:border-line-2 hover:text-ink transition-colors"
              >
                {logoFor(v) && <PlatformLogo platform={logoFor(v)!} />}
                <span className="truncate">{labelFor(v)}</span>
                <X className="h-2.5 w-2.5 shrink-0 text-ink-3 group-hover:text-neg" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
