import { Fragment } from "react";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { Chip, type ChipTone } from "@/components/ui/chip";
import { monthDay, plural, sar, usd } from "@/lib/format";
import {
  RESERVE_SOURCE,
  costSpan,
  costStatus,
  type CostPart,
  type ExtraCost,
} from "@/lib/budget-costs";
import type { CostStatus } from "@/lib/budget-costs";
import { platformLabel } from "@/components/budget/budget-shared";

/** How an extra cost reads, wherever one is listed (Plan, Daily, Extra costs). */

/** A cost's own currency — a deal agreed in SAR stays the SAR figure. */
export const costMoney = (cost: Pick<ExtraCost, "currency">, amount: number): string =>
  cost.currency === "USD" ? usd(amount) : sar(amount);

export const sourceName = (key: string): string =>
  key === RESERVE_SOURCE ? "Reserve" : platformLabel(key);

/** "Dec 5" · "Dec 5 – 9" · "Dec 28 – Jan 2" · "4 days, Dec 5 – 20". */
export function spanText(cost: Pick<ExtraCost, "days">): string {
  const span = costSpan(cost);
  if (!span) return "—";
  if (span.count === 1) return monthDay(span.first);
  const sameMonth = span.first.slice(0, 7) === span.last.slice(0, 7);
  const range = `${monthDay(span.first)} – ${sameMonth ? Number(span.last.slice(8)) : monthDay(span.last)}`;
  return span.contiguous ? range : `${plural(span.count, "day")}, ${range}`;
}

export const STATUS_LABEL: Record<CostStatus, string> = {
  upcoming: "Upcoming",
  running: "Running",
  done: "Done",
  cancelled: "Cancelled",
};
const STATUS_TONE: Record<CostStatus, ChipTone> = {
  upcoming: "info",
  running: "brand",
  done: "neutral",
  cancelled: "outline",
};

export function CostStatusChip({ cost, today }: { cost: ExtraCost; today: string }) {
  const status = costStatus(cost, today);
  return <Chip tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Chip>;
}

const partsText = (cost: ExtraCost, parts: readonly CostPart[]) =>
  parts.length === 1
    ? sourceName(parts[0]!.key)
    : parts.map((p) => `${sourceName(p.key)} ${costMoney(cost, p.amount)}`).join(", ");

export const whereText = (cost: ExtraCost): string =>
  cost.platforms.length === 0 ? "No platform" : partsText(cost, cost.platforms);

export const paidFromText = (cost: ExtraCost): string =>
  cost.funding === "on_top" ? "On top of the plan" : partsText(cost, cost.sources);

/** The platforms as dots with one name, the split in the hover and for a reader. */
export function CostPlatforms({ cost }: { cost: ExtraCost }) {
  if (cost.platforms.length === 0) return <span className="text-ink-2">No platform</span>;
  const words = whereText(cost);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={words}>
      {cost.platforms.map((p) => (
        <PlatformLogo key={p.key} platform={p.key} />
      ))}
      {cost.platforms.length === 1 ? (
        platformLabel(cost.platforms[0]!.key)
      ) : (
        <>
          <span aria-hidden>{plural(cost.platforms.length, "platform")}</span>
          <span className="sr-only">{words}</span>
        </>
      )}
    </span>
  );
}

/** A source's logo before its name; the reserve is not a platform and has none. */
function SourceLogo({ source }: { source: string }) {
  return source === RESERVE_SOURCE ? null : <PlatformLogo platform={source} className="mr-1.5" />;
}

/** What pays for it, by name; how much from each is in the hover and for a reader. */
export function CostPaidFrom({ cost }: { cost: ExtraCost }) {
  const words = paidFromText(cost);
  if (cost.funding === "on_top" || cost.sources.length < 2) {
    return (
      <span className="whitespace-nowrap">
        {cost.funding !== "on_top" && cost.sources[0] && <SourceLogo source={cost.sources[0].key} />}
        {words}
      </span>
    );
  }
  return (
    <span className="whitespace-nowrap" title={words}>
      <span aria-hidden>
        {cost.sources.map((s, i) => (
          <Fragment key={s.key}>
            {i > 0 && ", "}
            <SourceLogo source={s.key} />
            {sourceName(s.key)}
          </Fragment>
        ))}
      </span>
      <span className="sr-only">{words}</span>
    </span>
  );
}
