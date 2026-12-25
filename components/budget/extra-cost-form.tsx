"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { saveExtraCost } from "@/app/actions/budget-costs";
import { Button } from "@/components/ui/button";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { InfoTip } from "@/components/ui/info-tip";
import { Input } from "@/components/ui/input";
import { LazyCalendar } from "@/components/ui/lazy-calendar";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { UnitInput } from "@/components/ui/unit-input";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { monthLabel, monthStartIso, round2 } from "@/lib/budget";
import { openDayFor } from "@/lib/budget-edit";
import {
  RESERVE_SOURCE,
  costSpan,
  costTotal,
  costUsd,
  datesOf,
  resolveSplit,
  revenueToKeepRoas,
  splitDraftOf,
  splitSum,
  spreadEvenly,
  takesInMonth,
  type CostCurrency,
  type CostDaysChoice,
  type CostFunding,
  type ExtraCost,
  type SplitDraft,
} from "@/lib/budget-costs";
import { isoToLocalDate, localDateToIso } from "@/lib/date-presets";
import { longDate, monthDay, usd } from "@/lib/format";
import { ALL_PLATFORMS } from "@/lib/palette";
import { cn } from "@/lib/utils";
import type { CostWindow } from "@/db/queries/budget-costs";
import { costMoney, sourceName, spanText } from "@/components/budget/extra-cost-words";

type When = CostDaysChoice["kind"];
const NAME_MAX = 120;
const NOTE_MAX = 500;
const NO_SPLIT: SplitDraft = { keys: [], unit: "pct", typed: null };

const numeric = (raw: string) => raw.replace(/[^0-9.]/g, "");
const parse = (raw: string) => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const toDates = (isos: readonly string[]) => isos.flatMap((iso) => isoToLocalDate(iso) ?? []);

/**
 * Add or edit one extra cost: what it is, how much, on which days, on which
 * platforms, and what pays for it. The parent remounts it per opening (`key`).
 */
export function ExtraCostSheet({
  open,
  onOpenChange,
  cost,
  month,
  today,
  rate,
  window: known,
  brand,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The cost being edited; absent = a new one. */
  cost?: ExtraCost;
  /** The month the page is on — where a new cost starts. */
  month: string;
  today: string;
  rate: number;
  /** What the planned months still hold. */
  window: CostWindow;
  brand: string;
}) {
  const span = cost ? costSpan(cost) : null;
  const startDay = today.slice(0, 7) === month ? today : monthStartIso(month);
  const dates0 = cost?.days.map((d) => d.date) ?? [startDay];

  const [name, setName] = useState(cost?.name ?? "");
  const [amountText, setAmountText] = useState(cost ? String(costTotal(cost)) : "");
  const [currency, setCurrency] = useState<CostCurrency>(cost?.currency ?? "USD");
  const [when, setWhen] = useState<When>(
    dates0.length === 1 ? "one" : span?.contiguous ? "range" : "picked",
  );
  /** The days, however they were chosen: the first and last make the range. */
  const [picked, setPicked] = useState<string[]>(dates0);
  const [perDay, setPerDay] = useState<Record<string, string> | null>(() => {
    if (!cost) return null;
    const even = spreadEvenly(costTotal(cost), dates0);
    return cost.days.every((d, i) => Math.abs(d.amount - (even[i]?.amount ?? 0)) < 0.02)
      ? null
      : Object.fromEntries(cost.days.map((d) => [d.date, String(d.amount)]));
  });
  const [where, setWhere] = useState<SplitDraft>(cost ? splitDraftOf(cost.platforms) : NO_SPLIT);
  const [funding, setFunding] = useState<CostFunding>(cost?.funding ?? "on_top");
  /** null = the same platforms, in the same split, as where it ran. */
  const [sources, setSources] = useState<SplitDraft | null>(
    cost?.funding === "from_plan" ? splitDraftOf(cost.sources) : null,
  );
  const [keepPast, setKeepPast] = useState(cost?.funding === "from_plan" ? cost.takeFrom !== null : true);
  /** null = whatever keeps the plan's ROAS. */
  const [revenueText, setRevenueText] = useState<string | null>(
    cost?.funding === "on_top" ? String(cost.revenueSar) : null,
  );
  const [paidText, setPaidText] = useState(cost?.paid === null || !cost ? "" : String(cost.paid));
  const [note, setNote] = useState(cost?.note ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── The days and the amount ───────────────────────────────────────────────
  const first = picked[0];
  const last = picked[picked.length - 1];
  const dates = useMemo(() => {
    if (!first || !last) return [];
    if (when === "one") return datesOf({ kind: "one", date: first });
    if (when === "range") return datesOf({ kind: "range", from: first, to: last });
    return datesOf({ kind: "picked", dates: picked });
  }, [when, first, last, picked]);
  const total = perDay
    ? round2(dates.reduce((s, d) => s + parse(perDay[d] ?? ""), 0))
    : round2(parse(amountText));
  const days = perDay
    ? dates.flatMap((date) => {
        const amount = round2(parse(perDay[date] ?? ""));
        return amount > 0 ? [{ date, amount }] : [];
      })
    : spreadEvenly(total, dates);
  const money = (v: number) => costMoney({ currency }, v);

  // ── What the plan still holds for the months it touches ───────────────────
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  const describable = months.length > 0 && months.every((m) => m >= known.from);
  const planned = known.months.filter((m) => months.includes(m.month));
  const unplanned = describable ? months.filter((m) => !planned.some((p) => p.month === m)) : [];
  const running = months.some((m) => openDayFor(m, today) !== null);
  /** USD a source has left, this cost's own take given back; null = unknown. */
  const leftOf = (key: string): number | null => {
    if (!describable) return null;
    const held = planned.reduce((s, m) => {
      const source = m.sources.find((x) => x.key === key);
      return s + (source ? (keepPast ? source.open : source.amount) : 0);
    }, 0);
    const own = cost
      ? months
          .flatMap((m) => takesInMonth([cost], m, rate))
          .filter((t) => t.source === key)
          .reduce((s, t) => s + t.amount, 0)
      : 0;
    return round2(held + own);
  };

  // ── Where, and what pays ──────────────────────────────────────────────────
  const hasReserve = (leftOf(RESERVE_SOURCE) ?? 0) > 0;
  const paying: SplitDraft =
    sources ??
    (where.keys.length > 0
      ? where
      : hasReserve
        ? { ...NO_SPLIT, keys: [RESERVE_SOURCE] }
        : NO_SPLIT);
  const platformParts = resolveSplit(where, total);
  const sourceParts = resolveSplit(paying, total);
  const suggestedRevenue = revenueToKeepRoas(days, currency, planned, rate);
  const revenue = revenueText === null ? suggestedRevenue : parse(revenueText);

  const problem: string | null = !name.trim()
    ? "Give the cost a name."
    : total <= 0
      ? "Enter an amount."
      : dates.length === 0
        ? "Pick at least one day."
        : platformParts === null
          ? "The platform split has to add up to the whole cost."
          : funding === "from_plan" && paying.keys.length === 0
            ? "Choose what the money is taken from."
            : funding === "from_plan" && sourceParts === null
              ? "What you take has to add up to the whole cost."
              : null;

  const save = async () => {
    if (problem || !platformParts || !sourceParts) return;
    setPending(true);
    setError(null);
    try {
      const res = await safeAction(() =>
        saveExtraCost({
          id: cost?.id,
          brand,
          name: name.trim(),
          note: note.trim() === "" ? null : note.trim(),
          currency,
          funding,
          days,
          platforms: platformParts,
          sources: funding === "from_plan" ? sourceParts : [],
          keepPast,
          revenueSar: funding === "on_top" ? revenue : 0,
          paid: paidText.trim() === "" ? null : Number(paidText) || 0,
        }),
      );
      if (!res.ok) {
        setError(res.error ?? "Couldn't save the cost.");
        if ("stale" in res && res.stale) toastActionFailure(res, "Couldn't save the cost");
        return;
      }
      toast.success(cost ? "Extra cost saved" : "Extra cost added");
      onOpenChange(false);
    } finally {
      setPending(false);
    }
  };

  const calendarMonth = isoToLocalDate(first ?? startDay);

  return (
    <Sheet open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <SheetContent
        side="right"
        className="flex w-[min(30rem,100vw)] flex-col gap-0 p-0 sm:max-w-none"
        // A stray tap beside the form must not drop what was typed.
        onInteractOutside={(e) => e.preventDefault()}
      >
        <SheetHeader className="border-b border-line px-4 py-3">
          <SheetTitle>{cost ? "Edit extra cost" : "Add an extra cost"}</SheetTitle>
          <SheetDescription>Marketing money no ad platform reports</SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
          <Field label="Name" htmlFor="cost-name">
            <Input
              id="cost-name"
              value={name}
              maxLength={NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              placeholder="Sara, partnership ad"
              dir="auto"
            />
          </Field>

          <Field
            label="Amount"
            htmlFor="cost-amount"
            hint={
              currency === "SAR" && total > 0 ? `${usd(costUsd({ currency }, total, rate))} at the brand's rate` : undefined
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <UnitInput
                id="cost-amount"
                unit={currency}
                inputMode="decimal"
                wrapperClassName="w-44"
                value={perDay ? String(total) : amountText}
                onChange={(e) => setAmountText(numeric(e.target.value))}
                placeholder="1000"
                disabled={perDay !== null}
                title={perDay ? "The sum of the days below" : undefined}
              />
              <SegmentedControl<CostCurrency>
                ariaLabel="Currency of the cost"
                value={currency}
                onChange={setCurrency}
                options={[
                  { value: "USD", label: "USD" },
                  { value: "SAR", label: "SAR" },
                ]}
              />
            </div>
          </Field>

          <Field label="When">
            <div className="space-y-2">
              <SegmentedControl<When>
                ariaLabel="How the days are chosen"
                value={when}
                onChange={setWhen}
                options={[
                  { value: "one", label: "One day" },
                  { value: "range", label: "Date range" },
                  { value: "picked", label: "Picked days" },
                ]}
              />
              <div className="w-fit rounded-md border border-line">
                {when === "one" ? (
                  <LazyCalendar
                    key="one"
                    mode="single"
                    defaultMonth={calendarMonth}
                    selected={first ? isoToLocalDate(first) : undefined}
                    onSelect={(d: Date | undefined) => d && setPicked([localDateToIso(d)])}
                  />
                ) : when === "range" ? (
                  <LazyCalendar
                    key="range"
                    mode="range"
                    defaultMonth={calendarMonth}
                    selected={{
                      from: first ? isoToLocalDate(first) : undefined,
                      to: last ? isoToLocalDate(last) : undefined,
                    }}
                    onSelect={(r: { from?: Date; to?: Date } | undefined) => {
                      if (!r?.from) return setPicked([]);
                      setPicked([localDateToIso(r.from), localDateToIso(r.to ?? r.from)]);
                    }}
                  />
                ) : (
                  <LazyCalendar
                    key="picked"
                    mode="multiple"
                    defaultMonth={calendarMonth}
                    selected={toDates(dates)}
                    onSelect={(d: Date[] | undefined) => setPicked((d ?? []).map(localDateToIso).sort())}
                  />
                )}
              </div>
              <p className="text-xs text-ink-2">
                {dates.length === 0 ? (
                  "No day picked"
                ) : (
                  <>
                    {dates.length === 1 ? longDate(dates[0]) : spanText({ days: spreadEvenly(0, dates) })}
                    {dates.length > 1 && total > 0 && !perDay && (
                      <span className="tabular-nums"> · {money(total / dates.length)} a day</span>
                    )}
                  </>
                )}
              </p>
              {dates.length > 1 && (
                <label className="flex items-center gap-2 text-xs text-ink-2">
                  <Switch
                    checked={perDay !== null}
                    onCheckedChange={(on) => {
                      if (on) {
                        setPerDay(
                          Object.fromEntries(
                            spreadEvenly(total, dates).map((d) => [d.date, d.amount > 0 ? String(d.amount) : ""]),
                          ),
                        );
                      } else {
                        setAmountText(total > 0 ? String(total) : "");
                        setPerDay(null);
                      }
                    }}
                  />
                  Set each day&rsquo;s amount
                </label>
              )}
              {perDay && dates.length > 1 && (
                <ul className="max-h-60 space-y-1 overflow-y-auto rounded-md border border-line p-2">
                  {dates.map((date) => (
                    <li key={date} className="flex items-center justify-between gap-3 text-sm">
                      <span className="tabular-nums text-ink-2">{monthDay(date)}</span>
                      <UnitInput
                        unit={currency}
                        inputMode="decimal"
                        wrapperClassName="w-36"
                        className="h-8"
                        value={perDay[date] ?? ""}
                        onChange={(e) => setPerDay({ ...perDay, [date]: numeric(e.target.value) })}
                        placeholder="0"
                        aria-label={`Amount on ${monthDay(date)}`}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Field>

          <Field
            label="Where it runs"
            tip={
              <InfoTip label="About the platforms">
                Pick none for a cost that isn&rsquo;t on a platform. A platform&rsquo;s pace stays
                on ad money; its extra costs show beside it.
              </InfoTip>
            }
          >
            <SplitField
              options={ALL_PLATFORMS}
              draft={where}
              onChange={setWhere}
              total={total}
              currency={currency}
              name="Where it runs"
              none="No platform"
            />
          </Field>

          <Field label="Paid from">
            <div className="space-y-3">
              <SegmentedControl<CostFunding>
                ariaLabel="What pays for it"
                value={funding}
                onChange={setFunding}
                options={[
                  { value: "on_top", label: "On top of the plan" },
                  { value: "from_plan", label: "Taken from the plan" },
                ]}
              />
              {unplanned.length > 0 && (
                <p className="text-xs text-ink-2">
                  {unplanned.map(monthLabel).join(", ")} {unplanned.length === 1 ? "has" : "have"} no
                  plan yet
                  {funding === "from_plan" ? "; the money comes off once there is one." : "."}
                </p>
              )}
              {funding === "on_top" ? (
                <Field
                  size="sm"
                  label="Adds to the revenue target"
                  htmlFor="cost-revenue"
                  hint={
                    revenueText === null
                      ? suggestedRevenue > 0
                        ? "Keeps the plan's ROAS."
                        : undefined
                      : undefined
                  }
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <UnitInput
                      id="cost-revenue"
                      unit="SAR"
                      inputMode="decimal"
                      wrapperClassName="w-44"
                      className="h-8"
                      value={revenueText ?? (suggestedRevenue > 0 ? String(suggestedRevenue) : "")}
                      onChange={(e) => setRevenueText(numeric(e.target.value))}
                      placeholder="0"
                    />
                    {revenueText !== null && suggestedRevenue > 0 && revenue !== suggestedRevenue && (
                      <Button type="button" variant="outline" size="xs" onClick={() => setRevenueText(null)}>
                        Keep the plan&rsquo;s ROAS
                      </Button>
                    )}
                  </div>
                </Field>
              ) : (
                <>
                  <SplitField
                    options={[...ALL_PLATFORMS, RESERVE_SOURCE]}
                    draft={paying}
                    onChange={setSources}
                    total={total}
                    currency={currency}
                    name="Taken from"
                    leftOf={leftOf}
                    toUsd={(v) => costUsd({ currency }, v, rate)}
                  />
                  {running && (
                    <label className="flex items-center gap-2 text-xs text-ink-2">
                      <Switch checked={keepPast} onCheckedChange={setKeepPast} />
                      Keep past days as planned
                      <InfoTip label="About past days">
                        On: the money comes off the days still to come. Off: it comes off the whole
                        month.
                      </InfoTip>
                    </label>
                  )}
                </>
              )}
            </div>
          </Field>

          {cost && (
            <Field label="Really paid" htmlFor="cost-paid" hint="Leave it empty when it was paid as planned.">
              <UnitInput
                id="cost-paid"
                unit={currency}
                inputMode="decimal"
                wrapperClassName="w-44"
                value={paidText}
                onChange={(e) => setPaidText(numeric(e.target.value))}
                placeholder={total > 0 ? String(total) : ""}
              />
            </Field>
          )}

          <Field label="Note" htmlFor="cost-note">
            <Input
              id="cost-note"
              value={note}
              maxLength={NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Two reels and a story"
              dir="auto"
            />
          </Field>
        </div>

        <SheetFooter className="gap-2 border-t border-line px-4 py-3">
          <FormError>{error}</FormError>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <DisabledReason disabled={problem !== null} reason={problem ?? ""}>
              <Button type="button" size="sm" onClick={save} disabled={problem !== null || pending}>
                {pending ? "Saving…" : cost ? "Save" : "Add cost"}
              </Button>
            </DisabledReason>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Pick platforms (or sources), then say how the money divides: evenly until
 * someone types, by percentage or by amount.
 */
function SplitField({
  options,
  draft,
  onChange,
  total,
  currency,
  name,
  none,
  leftOf,
  toUsd,
}: {
  options: readonly string[];
  draft: SplitDraft;
  onChange: (next: SplitDraft) => void;
  total: number;
  currency: CostCurrency;
  name: string;
  /** Said when nothing is picked. */
  none?: string;
  /** USD each source has left; null = unknown. */
  leftOf?: (key: string) => number | null;
  toUsd?: (amount: number) => number;
}) {
  const parts = resolveSplit(draft, total);
  const partOf = (key: string) => parts?.find((p) => p.key === key)?.amount ?? null;
  const toggle = (key: string) => {
    const keys = draft.keys.includes(key)
      ? draft.keys.filter((k) => k !== key)
      : options.filter((k) => k === key || draft.keys.includes(k));
    // A platform joining or leaving re-splits evenly: half-typed shares of the
    // old set would only have to be fixed.
    onChange({ ...draft, keys, typed: null });
  };
  const setTyped = (key: string, raw: string) => {
    const base =
      draft.typed ??
      Object.fromEntries(
        draft.keys.map((k) => [
          k,
          String(draft.unit === "pct" ? round2(100 / draft.keys.length) : (partOf(k) ?? 0)),
        ]),
      );
    onChange({ ...draft, typed: { ...base, [key]: numeric(raw) } });
  };
  const whole = draft.unit === "pct" ? 100 : total;
  const sum = splitSum(draft);
  const shown = (key: string) =>
    draft.typed
      ? (draft.typed[key] ?? "")
      : draft.unit === "pct"
        ? String(round2(100 / draft.keys.length))
        : String(partOf(key) ?? 0);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={name}>
        {options.map((key) => {
          const on = draft.keys.includes(key);
          return (
            <Button
              key={key}
              type="button"
              size="xs"
              variant={on ? "secondary" : "outline"}
              aria-pressed={on}
              onClick={() => toggle(key)}
              className={cn(on && "border-brand/60")}
            >
              {key !== RESERVE_SOURCE && <PlatformLogo platform={key} />}
              {sourceName(key)}
            </Button>
          );
        })}
      </div>
      {draft.keys.length === 0 && none && <p className="text-xs text-ink-2">{none}</p>}
      {draft.keys.length > 0 && (draft.keys.length > 1 || leftOf) && (
        <div className="space-y-1.5 rounded-md border border-line p-2">
          {draft.keys.map((key) => {
            const left = leftOf?.(key) ?? null;
            const amount = partOf(key);
            const short = left !== null && amount !== null && toUsd !== undefined && toUsd(amount) > left + 0.005;
            return (
              <div key={key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-2">
                  {key !== RESERVE_SOURCE && <PlatformLogo platform={key} />}
                  {sourceName(key)}
                </span>
                <span className="inline-flex items-center gap-2">
                  {left !== null && (
                    <span className={cn("text-[11px] tabular-nums", short ? "text-warn" : "text-ink-2")}>
                      {usd(left)} left
                    </span>
                  )}
                  {draft.keys.length > 1 && (
                    <UnitInput
                      unit={draft.unit === "pct" ? "%" : currency}
                      inputMode="decimal"
                      wrapperClassName={draft.unit === "pct" ? "w-20" : "w-32"}
                      className="h-8"
                      value={shown(key)}
                      onChange={(e) => setTyped(key, e.target.value)}
                      aria-label={`${sourceName(key)}: ${draft.unit === "pct" ? "share" : "amount"} of the cost`}
                    />
                  )}
                </span>
              </div>
            );
          })}
          {draft.keys.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-1.5">
              <SegmentedControl<SplitDraft["unit"]>
                ariaLabel={`${name}: split by`}
                value={draft.unit}
                onChange={(unit) => {
                  const typed =
                    draft.typed && parts && total > 0
                      ? Object.fromEntries(
                          parts.map((p) => [
                            p.key,
                            String(unit === "pct" ? round2((p.amount / total) * 100) : p.amount),
                          ]),
                        )
                      : null;
                  onChange({ ...draft, unit, typed });
                }}
                options={[
                  { value: "pct", label: "%" },
                  { value: "amount", label: currency },
                ]}
              />
              {draft.typed && (
                <span className="inline-flex items-center gap-2">
                  <span className={cn("text-[11px] tabular-nums", parts ? "text-ink-2" : "text-warn")}>
                    {draft.unit === "pct" ? `${sum}% of 100%` : `${sum} of ${whole} ${currency}`}
                  </span>
                  <Button type="button" variant="outline" size="xs" onClick={() => onChange({ ...draft, typed: null })}>
                    Split evenly
                  </Button>
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
