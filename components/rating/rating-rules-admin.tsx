"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes-guard";
import { FormError } from "@/components/ui/form-error";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  clearPlatformRatingRules,
  updatePlatformRatingRules,
  updateRatingRules,
} from "@/app/actions/rating";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { MIN_SPEND_DAYS, RATING_META, type RatingConfig, type RatingRules } from "@/lib/rating";
import { ALL_PLATFORMS, PLATFORM_LABEL } from "@/lib/palette";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { usd } from "@/lib/format";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/utils";
import { panelClass } from "@/components/ui/panel";

type Platform = (typeof ALL_PLATFORMS)[number];

function validate(ms: number, g: number, d: number): string | null {
  if (!Number.isFinite(ms) || ms < 0) return "Minimum spend must be 0 or more.";
  if (!Number.isFinite(g) || g <= 0) return "Good ROAS must be greater than 0.";
  if (!Number.isFinite(d) || d <= 0) return "Decent ROAS must be greater than 0.";
  if (g <= d) return "Good ROAS must be higher than Decent ROAS.";
  return null;
}

const summarize = (r: RatingRules) =>
  `Good ≥ ${r.goodRoas}× · Decent ≥ ${r.decentRoas}× · min ${usd(r.minSpend)}`;

/**
 * Admin editor for the Ads page's Rate column. A default config applies to the
 * blended total and any platform without an override; each platform can be
 * given its own thresholds.
 */
export function RatingRulesAdmin({ config }: { config: RatingConfig }) {
  return (
    <div className="space-y-4">
      <DefaultEditor rules={config.default} />

      <section className={panelClass()}>
        <h2 className="text-base font-bold tracking-tight text-ink">A platform&apos;s own rules</h2>
        <p className="mt-1 text-xs text-ink-2">
          Turn on a platform to give it its own cutoffs. Off = uses the default.
        </p>
        <div className="mt-2 divide-y divide-line">
          {ALL_PLATFORMS.map((p) => (
            <PlatformOverrideEditor
              key={p}
              platform={p}
              override={config.byPlatform[p] ?? null}
              def={config.default}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

/** Three threshold inputs, shared by the default + platform editors. */
function ThresholdInputs({
  idPrefix,
  minSpend,
  goodRoas,
  decentRoas,
  setMinSpend,
  setGoodRoas,
  setDecentRoas,
}: {
  idPrefix: string;
  minSpend: string;
  goodRoas: string;
  decentRoas: string;
  setMinSpend: (v: string) => void;
  setGoodRoas: (v: string) => void;
  setDecentRoas: (v: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-minSpend`} className="text-[11px]">
          Min spend to rate
        </Label>
        <div className="relative">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3 text-xs">$</span>
          <Input id={`${idPrefix}-minSpend`} inputMode="decimal" value={minSpend} onChange={(e) => setMinSpend(e.target.value)} className="h-9 pl-5 tabular-nums" />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-goodRoas`} className="text-[11px]">Good when ROAS ≥</Label>
        <div className="relative">
          <Input id={`${idPrefix}-goodRoas`} inputMode="decimal" value={goodRoas} onChange={(e) => setGoodRoas(e.target.value)} className="h-9 pr-6 tabular-nums" />
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3 text-xs">×</span>
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-decentRoas`} className="text-[11px]">Decent when ROAS ≥</Label>
        <div className="relative">
          <Input id={`${idPrefix}-decentRoas`} inputMode="decimal" value={decentRoas} onChange={(e) => setDecentRoas(e.target.value)} className="h-9 pr-6 tabular-nums" />
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3 text-xs">×</span>
        </div>
      </div>
    </div>
  );
}

function DefaultEditor({ rules }: { rules: RatingRules }) {
  const [isPending, startTransition] = useTransition();
  const [minSpend, setMinSpend] = useState(String(rules.minSpend));
  const [goodRoas, setGoodRoas] = useState(String(rules.goodRoas));
  const [decentRoas, setDecentRoas] = useState(String(rules.decentRoas));

  const nums = useMemo(
    () => ({ ms: Number(minSpend), g: Number(goodRoas), d: Number(decentRoas) }),
    [minSpend, goodRoas, decentRoas],
  );
  const error = validate(nums.ms, nums.g, nums.d);
  const dirty =
    String(rules.minSpend) !== minSpend.trim() ||
    String(rules.goodRoas) !== goodRoas.trim() ||
    String(rules.decentRoas) !== decentRoas.trim();

  const save = () => {
    if (error) return toast.error(error);
    startTransition(async () => {
      const res = await safeAction(() =>
        updateRatingRules({ minSpend: nums.ms, goodRoas: nums.g, decentRoas: nums.d }),
      );
      if (!res.ok) { toastActionFailure(res, "Couldn't save"); return; }
      // The action revalidated: the saved rules arrived in its response.
      toast.success("Default rate rules saved");
    });
  };

  const tiers: Array<{ rating: keyof typeof RATING_META; when: string }> = [
    { rating: "good", when: `ROAS ≥ ${goodRoas || "—"}×` },
    { rating: "decent", when: `${decentRoas || "—"}× ≤ ROAS < ${goodRoas || "—"}×` },
    { rating: "bad", when: `ROAS < ${decentRoas || "—"}×` },
    { rating: "na", when: `Spend < ${Number.isFinite(nums.ms) ? usd(nums.ms) : "—"}, or spend on fewer than ${MIN_SPEND_DAYS} days` },
  ];

  // An explicit Save: leaving with typed thresholds asks first (R-013).
  const discard = () => {
    setMinSpend(String(rules.minSpend));
    setGoodRoas(String(rules.goodRoas));
    setDecentRoas(String(rules.decentRoas));
  };

  return (
    <section className={cn(panelClass(), "space-y-4")}>
      <UnsavedChangesGuard
        dirty={dirty && !isPending}
        onDiscard={discard}
        description="Your changes to the default rate rules have not been saved."
      />
      <div>
        <h2 className="text-base font-bold tracking-tight text-ink">Default rule</h2>
        <p className="mt-1 text-xs text-ink-2">
          Drives the <span className="font-semibold text-ink">Rate</span> column on Ads: the blended
          total, and any platform without its own rules below.
        </p>
      </div>
      <ThresholdInputs
        idPrefix="default"
        minSpend={minSpend} goodRoas={goodRoas} decentRoas={decentRoas}
        setMinSpend={setMinSpend} setGoodRoas={setGoodRoas} setDecentRoas={setDecentRoas}
      />
      <ul className="grid grid-cols-1 gap-2 @xl/main:grid-cols-2 @3xl/main:grid-cols-4">
        {tiers.map((t) => (
          <li
            key={t.rating}
            className={cn(panelClass({ tone: "sunken", padding: "sm" }), "flex items-center gap-2.5 text-xs @3xl/main:flex-col @3xl/main:items-start")}
          >
            <Chip tone="solid" className={"w-14 justify-center " + RATING_META[t.rating].badgeClass}>
              {RATING_META[t.rating].label}
            </Chip>
            <span className="text-ink-2 tabular-nums">{t.when}</span>
          </li>
        ))}
      </ul>
      <FormError>{error}</FormError>
      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={!!error || !dirty || isPending}>
          {isPending ? "Saving…" : "Save default"}
        </Button>
        {!dirty && !isPending && <span className="text-xs text-ink-2">No changes.</span>}
      </div>
    </section>
  );
}

function PlatformOverrideEditor({
  platform,
  override,
  def,
}: {
  platform: Platform;
  override: RatingRules | null;
  def: RatingRules;
}) {
  const [isPending, startTransition] = useTransition();
  const [custom, setCustom] = useState(override !== null);
  const seed = override ?? def;
  const [minSpend, setMinSpend] = useState(String(seed.minSpend));
  const [goodRoas, setGoodRoas] = useState(String(seed.goodRoas));
  const [decentRoas, setDecentRoas] = useState(String(seed.decentRoas));

  const nums = { ms: Number(minSpend), g: Number(goodRoas), d: Number(decentRoas) };
  const error = validate(nums.ms, nums.g, nums.d);

  const save = () => {
    if (error) return toast.error(error);
    startTransition(async () => {
      const res = await safeAction(() =>
        updatePlatformRatingRules({ platform, minSpend: nums.ms, goodRoas: nums.g, decentRoas: nums.d }),
      );
      if (!res.ok) { toastActionFailure(res, "Couldn't save"); return; }
      toast.success(`${PLATFORM_LABEL[platform]} override saved`);
    });
  };

  const toggle = () => {
    if (custom) {
      // Turning off — if it was persisted, clear it; otherwise just hide.
      if (override) {
        startTransition(async () => {
          const res = await safeAction(() => clearPlatformRatingRules({ platform }));
          if (!res.ok) { toastActionFailure(res, "Couldn't reset"); return; }
          setCustom(false);
          toast.success(`${PLATFORM_LABEL[platform]} reverted to default`);
        });
      } else {
        setCustom(false);
      }
    } else {
      // Turning on — seed inputs from the default.
      setMinSpend(String(def.minSpend));
      setGoodRoas(String(def.goodRoas));
      setDecentRoas(String(def.decentRoas));
      setCustom(true);
    }
  };

  return (
    <div className="py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <PlatformLogo platform={platform} />
          <span className="text-sm font-semibold text-ink">{PLATFORM_LABEL[platform]}</span>
          <span className="text-xs tabular-nums text-ink-2">
            {custom ? "Custom" : `Default · ${summarize(def)}`}
          </span>
        </div>
        <Switch
          checked={custom}
          onCheckedChange={toggle}
          disabled={isPending}
          aria-label={`Custom override for ${PLATFORM_LABEL[platform]}`}
          title={custom ? "Disable override (use default)" : "Add a custom override"}
        />
      </div>

      {custom && (
        <div className="mt-3 space-y-3">
          <ThresholdInputs
            idPrefix={platform}
            minSpend={minSpend} goodRoas={goodRoas} decentRoas={decentRoas}
            setMinSpend={setMinSpend} setGoodRoas={setGoodRoas} setDecentRoas={setDecentRoas}
          />
          <FormError className="text-[11px]">{error}</FormError>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={save} disabled={!!error || isPending}>
              {isPending ? "Saving…" : override ? "Save override" : "Create override"}
            </Button>
            {override && (
              <Button size="sm" variant="ghost" onClick={toggle} disabled={isPending}>
                Reset to default
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
