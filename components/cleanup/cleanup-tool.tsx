"use client";

import { PlatformName } from "@/components/platform/platform-logo";
import { useMemo, useRef, useState, useTransition } from "react";
import { Check, ChevronDown, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { previewCleanupAction, runCleanup } from "@/app/actions/cleanup";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { CleanupPreview } from "@/db/queries/cleanup";
import { usd, int, plural } from "@/lib/format";
import { defaultDateRange } from "@/lib/date-presets";
import { panelClass } from "@/components/ui/panel";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/utils";
import { pillClass } from "@/components/filters/filter-pill";
import { ALL_PLATFORMS, PLATFORM_LABEL } from "@/lib/palette";
import { AD_NETWORK_LABEL, type AdNetwork } from "@/lib/campaign";
import { TypeToConfirm, confirmMatches } from "@/components/ui/type-to-confirm";

type Platform = (typeof ALL_PLATFORMS)[number];

/** Derived from the canonical list — never re-list the platforms. */
const PLATFORMS: Array<{ value: Platform; label: string }> = ALL_PLATFORMS.map(
  (value) => ({ value, label: PLATFORM_LABEL[value] }),
);

interface Props {
  products: Array<{ id: string; name: string }>;
  creatives: Array<{ id: string; name: string; productName: string }>;
  /** AD SETS, by stored name. */
  campaigns: string[];
  /** CAMPAIGNS: picking one selects every ad set under it. */
  parentCampaigns: Array<{ id: string; name: string; network: AdNetwork }>;
}

/**
 * Admin record-cleanup tool. Build a selection (platform / date range /
 * product / creative / campaign / ad set — combined with AND), preview the exact impact,
 * then permanently delete after a typed confirmation. Hard delete is a
 * sanctioned, audit-logged exit path for performance_records.
 */
export function CleanupTool({ products, creatives, campaigns, parentCampaigns }: Props) {
  const [isPending, startTransition] = useTransition();

  const [platforms, setPlatforms] = useState<Platform[]>([]);
  // Seed the scope to the last 7 days (matches the picker default everywhere).
  // It's still preview-then-confirm, so a bounded default is safe.
  const [from, setFrom] = useState<string | null>(() => defaultDateRange().from);
  const [to, setTo] = useState<string | null>(() => defaultDateRange().to);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [creativeIds, setCreativeIds] = useState<string[]>([]);
  const [campaignNames, setCampaignNames] = useState<string[]>([]);
  const [parentCampaignIds, setParentCampaignIds] = useState<string[]>([]);

  /**
   * The preview AND the exact filters it counted (W1-7). The delete sends
   * those filters with the count the user was shown — never the live ones,
   * which may have been edited while the preview was in flight.
   */
  const [preview, setPreview] = useState<
    (CleanupPreview & { filters: typeof filters }) | null
  >(null);
  const [confirmText, setConfirmText] = useState("");
  /** Bumped by every filter change: a preview answering an older one is dropped. */
  const requestId = useRef(0);

  const hasFilter =
    platforms.length > 0 ||
    (!!from && !!to) ||
    productIds.length > 0 ||
    creativeIds.length > 0 ||
    campaignNames.length > 0 ||
    parentCampaignIds.length > 0;

  // Any filter change invalidates a stale preview — and one still in flight.
  const resetPreview = () => {
    requestId.current += 1;
    setPreview(null);
    setConfirmText("");
  };

  const filters = useMemo(
    () => ({
      platforms,
      from: from ?? undefined,
      to: to ?? undefined,
      productIds,
      creativeIds,
      campaigns: campaignNames,
      parentCampaignIds,
    }),
    [platforms, from, to, productIds, creativeIds, campaignNames, parentCampaignIds],
  );

  const toggle = <T,>(arr: T[], v: T, set: (x: T[]) => void) => {
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
    resetPreview();
  };

  const doPreview = () => {
    const id = (requestId.current += 1);
    const counted = filters;
    startTransition(async () => {
      const res = await safeAction(() => previewCleanupAction(counted));
      if (id !== requestId.current) return; // the filters moved on
      if (!res.ok || !("preview" in res) || !res.preview) {
        toastActionFailure(res, "Couldn't preview");
        return;
      }
      setPreview({ ...res.preview, filters: counted });
      setConfirmText("");
    });
  };

  const doDelete = () => {
    if (!preview) return;
    const { filters: counted, rows } = preview;
    startTransition(async () => {
      const res = await safeAction(() => runCleanup({ ...counted, expectedRows: rows }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't delete those records");
        return;
      }
      toast.success(`Deleted ${plural(res.deleted ?? 0, "record")}`);
      // Reset the whole form — the range back to the default the picker
      // shows, never null (null reads as "Last 7 days" on the pill but
      // "all time" on the server).
      const range = defaultDateRange();
      requestId.current += 1;
      setPlatforms([]);
      setFrom(range.from);
      setTo(range.to);
      setProductIds([]);
      setCreativeIds([]);
      setCampaignNames([]);
      setParentCampaignIds([]);
      setPreview(null);
      setConfirmText("");
      // runCleanup revalidated: this page arrived re-rendered in its response.
    });
  };

  const productLabel =
    productIds.length === 0
      ? "Any"
      : productIds.length === 1
        ? (products.find((p) => p.id === productIds[0])?.name ?? "1")
        : `${productIds.length} selected`;
  const creativeLabel =
    creativeIds.length === 0
      ? "Any"
      : `${creativeIds.length} selected`;
  const parentCampaignLabel =
    parentCampaignIds.length === 0
      ? "Any"
      : parentCampaignIds.length === 1
        ? (parentCampaigns.find((p) => p.id === parentCampaignIds[0])?.name ?? "1")
        : `${parentCampaignIds.length} selected`;
  const campaignLabel =
    campaignNames.length === 0
      ? "Any"
      : campaignNames.length === 1
        ? campaignNames[0]
        : `${campaignNames.length} selected`;

  const confirmed = confirmMatches(confirmText, "DELETE", true);

  return (
    <section aria-labelledby="clean-up-title" className={`${panelClass()} space-y-4`}>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="clean-up-title" className="text-base font-bold tracking-tight text-ink">
            Clean up records
          </h2>
          <Chip tone="neg">Can&apos;t be undone</Chip>
        </div>
        <p className="text-xs text-ink-2">
          Deletes the performance records that match every filter below. Editors and admins
          only, and written to the audit log.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Platforms */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={pillClass(platforms.length > 0)}>
              <span className="text-ink-3">Platforms</span>
              <span className="text-ink">
                {platforms.length === 0 ? "Any" : `${platforms.length} selected`}
              </span>
              <ChevronDown className="w-3 h-3 text-ink-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-44">
            <DropdownMenuLabel>Platforms</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {PLATFORMS.map((p) => (
              <DropdownMenuCheckboxItem
                key={p.value}
                checked={platforms.includes(p.value)}
                onCheckedChange={() => toggle(platforms, p.value, setPlatforms)}
                onSelect={(e) => e.preventDefault()}
              >
                <PlatformName platform={p.value} />
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Date range */}
        <DateRangePicker
          pageRange={false}
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f);
            setTo(t);
            resetPreview();
          }}
        />

        {/* Products */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={pillClass(productIds.length > 0)}>
              <span className="text-ink-3">Products</span>
              <span className="text-ink">{productLabel}</span>
              <ChevronDown className="w-3 h-3 text-ink-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56 max-h-72 overflow-y-auto">
            <DropdownMenuLabel>Products</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {products.map((p) => (
              <DropdownMenuCheckboxItem
                key={p.id}
                checked={productIds.includes(p.id)}
                onCheckedChange={() => toggle(productIds, p.id, setProductIds)}
                onSelect={(e) => e.preventDefault()}
              >
                {p.name}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Creatives (searchable) */}
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={pillClass(creativeIds.length > 0)}>
              <span className="text-ink-3">Creatives</span>
              <span className="text-ink">{creativeLabel}</span>
              <ChevronDown className="w-3 h-3 text-ink-3" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="p-0 w-80">
            <Command
              filter={(value, search) =>
                value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0
              }
            >
              <CommandInput placeholder="Search by name or product…" />
              <CommandList className="max-h-72">
                <CommandEmpty>No creatives found.</CommandEmpty>
                {creatives.map((c) => {
                  const checked = creativeIds.includes(c.id);
                  return (
                    <CommandItem
                      key={c.id}
                      value={`${c.name} ${c.productName}`}
                      onSelect={() => toggle(creativeIds, c.id, setCreativeIds)}
                    >
                      <Check
                        className={cn(
                          "w-3.5 h-3.5 shrink-0 text-brand",
                          checked ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span className="font-mono text-xs truncate">
                        {c.name}
                      </span>
                      <span className="ml-auto text-[11px] text-ink-3 truncate">
                        {c.productName}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        {/* Campaigns (searchable): a whole campaign = every ad set under it */}
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={pillClass(parentCampaignIds.length > 0)}>
              <span className="text-ink-3">Campaigns</span>
              <span className="text-ink max-w-[160px] truncate" dir="auto">
                {parentCampaignLabel}
              </span>
              <ChevronDown className="w-3 h-3 text-ink-3 shrink-0" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="p-0 w-96">
            <Command
              filter={(value, search) =>
                value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0
              }
            >
              <CommandInput placeholder="Search campaigns…" />
              <CommandList className="max-h-72">
                <CommandEmpty>No campaigns found.</CommandEmpty>
                {parentCampaigns.map((p) => {
                  const checked = parentCampaignIds.includes(p.id);
                  return (
                    <CommandItem
                      key={p.id}
                      // The network is part of the value: two campaigns may
                      // share a name, and typing "meta" finds Meta's.
                      value={`${p.name} ${AD_NETWORK_LABEL[p.network]} ${p.id}`}
                      onSelect={() => toggle(parentCampaignIds, p.id, setParentCampaignIds)}
                    >
                      <Check
                        className={cn(
                          "w-3.5 h-3.5 shrink-0 text-brand",
                          checked ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span className="text-xs truncate" dir="auto">
                        {p.name}
                      </span>
                      <span className="ml-auto shrink-0 text-[11px] text-ink-2">
                        <PlatformName platform={p.network} />
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        {/* Ad sets (searchable) */}
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={pillClass(campaignNames.length > 0)}>
              <span className="text-ink-3">Ad sets</span>
              <span className="text-ink max-w-[160px] truncate">
                {campaignLabel}
              </span>
              <ChevronDown className="w-3 h-3 text-ink-3 shrink-0" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="p-0 w-96">
            <Command
              filter={(value, search) =>
                value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0
              }
            >
              <CommandInput placeholder="Search ad sets…" />
              <CommandList className="max-h-72">
                <CommandEmpty>No ad sets found.</CommandEmpty>
                {campaigns.map((name) => {
                  const checked = campaignNames.includes(name);
                  return (
                    <CommandItem
                      key={name}
                      value={name}
                      onSelect={() =>
                        toggle(campaignNames, name, setCampaignNames)
                      }
                    >
                      <Check
                        className={cn(
                          "w-3.5 h-3.5 shrink-0 text-brand",
                          checked ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span className="text-xs truncate">{name}</span>
                    </CommandItem>
                  );
                })}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={doPreview}
          disabled={!hasFilter || isPending}
        >
          {isPending && !preview ? "Previewing…" : "Preview impact"}
        </Button>
      </div>

      {!hasFilter && (
        <p className="text-xs text-ink-2">
          Select at least one filter to preview.
        </p>
      )}

      {/* Preview + confirm */}
      {preview && (
        <div className="rounded-md bg-neg/10 p-4 space-y-3">
          {preview.rows === 0 ? (
            <p className="text-sm text-ink-2">
              Nothing matches that selection.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
                <span className="text-ink">
                  <span className="tabular-nums font-semibold">{int(preview.rows)}</span>{" "}
                  <span className="text-ink-2">rows</span>
                </span>
                <span className="text-ink">
                  <span className="tabular-nums">{usd(preview.spend)}</span>{" "}
                  <span className="text-ink-2">spend</span>
                </span>
                <span className="text-ink">
                  <span className="tabular-nums">{int(preview.creatives)}</span>{" "}
                  <span className="text-ink-2">creatives</span>
                </span>
                {preview.from && preview.to && (
                  <span className="text-ink-2 tabular-nums text-xs">
                    {preview.from} → {preview.to}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-end gap-2 pt-3 border-t border-neg/20">
                <TypeToConfirm
                  className="flex-1 min-w-[200px]"
                  phrase="DELETE"
                  value={confirmText}
                  onChange={setConfirmText}
                />
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={doDelete}
                  disabled={!confirmed || isPending}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isPending ? "Deleting…" : `Delete ${plural(preview.rows, "row")}`}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
