"use client";

import Link from "@/components/nav/link";
import { ArrowRight } from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { panelClass } from "@/components/ui/panel";
import { monthDay, signedPct } from "@/lib/format";
import { cn } from "@/lib/utils";
import { pacingTone } from "@/lib/budget";
import type { AttentionItem } from "@/lib/budget-attention";
import { platformLabel, toneText } from "@/components/budget/budget-shared";

const ACTION =
  "inline-flex shrink-0 items-center gap-1 rounded-sm text-xs text-ink-2 transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand";

/**
 * What in this month wants a decision, most urgent first (`buildAttention`) —
 * narrow, for Daily's side column. A platform's line can show its days.
 */
export function AttentionList({
  items,
  month,
  fmt,
  canManage,
  onPlatform,
}: {
  items: AttentionItem[];
  month: string;
  fmt: (usd: number) => string;
  canManage: boolean;
  /** Show one platform's days. */
  onPlatform: (platform: string) => void;
}) {
  if (items.length === 0) return null;
  const planHref = `/budget/plan?month=${month}`;
  return (
    <section className={panelClass({ padding: "none" })} aria-labelledby="needs-attention">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <h2 id="needs-attention" className="text-sm font-medium text-ink">
          Needs attention
        </h2>
        <span className="text-xs tabular-nums text-ink-3">{items.length}</span>
        <InfoTip label="About this list">
          Platforms more than 15% off their pace, a projected overshoot the reserve can&rsquo;t
          cover, spend with no plan, and platforms whose uploads trail the rest. Each platform is
          judged through its own last uploaded day.
        </InfoTip>
      </header>
      <ul className="divide-y divide-line">
        {items.map((item) => {
          const row = attentionRow(item, fmt, planHref, canManage);
          return (
            <li
              key={row.key}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm"
            >
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                {row.lead}
                <span className="text-ink-2">{row.detail}</span>
              </span>
              {row.platform ? (
                <button type="button" className={ACTION} onClick={() => onPlatform(row.platform!)}>
                  {row.action}
                </button>
              ) : (
                row.href && (
                  <Link href={row.href} className={ACTION}>
                    {row.action}
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                )
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PlatformName({ platform }: { platform: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-medium text-ink">
      <PlatformLogo platform={platform} />
      {platformLabel(platform)}
    </span>
  );
}

function attentionRow(
  item: AttentionItem,
  fmt: (usd: number) => string,
  planHref: string,
  canManage: boolean,
): {
  key: string;
  lead: React.ReactNode;
  detail: React.ReactNode;
  /** Where its link goes — or the platform whose days it shows. */
  href?: string;
  platform?: string;
  action?: string;
} {
  const perDay = (usd: number) => `${fmt(usd)}/day`;
  switch (item.kind) {
    case "reserve":
      return {
        key: "reserve",
        lead: <span className="font-medium text-ink">Reserve</span>,
        detail: (
          <>
            this pace draws <span className="tabular-nums text-ink">{fmt(item.projectedUse)}</span>
            {item.reserve > 0 ? (
              <>
                {" of "}
                <span className="tabular-nums">{fmt(item.reserve)}</span>
              </>
            ) : (
              " with no reserve set"
            )}
            {" · "}
            <span className={cn("tabular-nums", toneText({ direction: "ahead", strength: "strong" }))}>
              {fmt(item.exceededBy)} over at month end
            </span>
          </>
        ),
        href: canManage ? planHref : undefined,
        action: "Plan",
      };
    case "pace": {
      const tone = toneText(pacingTone(item.deviation));
      return {
        key: `pace-${item.platform}`,
        lead: <PlatformName platform={item.platform} />,
        detail: (
          <>
            <span className={cn("tabular-nums", tone)}>
              {item.delta > 0 ? "+" : "−"}
              {fmt(Math.abs(item.delta))} ({signedPct(item.deviation, 0)})
            </span>
            {" · "}
            {item.direction === "behind" && item.neededPerDay !== null ? (
              <>
                needs <span className="tabular-nums text-ink">{perDay(item.neededPerDay)}</span>,
                running <span className="tabular-nums">{perDay(item.runRate)}</span>
              </>
            ) : (
              <>
                running <span className="tabular-nums text-ink">{perDay(item.runRate)}</span>
                {item.projection !== null && (
                  <>
                    {" · lands "}
                    <span className="tabular-nums">{fmt(item.projection)}</span>
                    {" of "}
                    <span className="tabular-nums">{fmt(item.plan)}</span>
                  </>
                )}
              </>
            )}
          </>
        ),
        platform: item.platform,
        action: "Days",
      };
    }
    case "unplanned":
      return {
        key: `unplanned-${item.platform}`,
        lead: <PlatformName platform={item.platform} />,
        detail: (
          <>
            <span className="tabular-nums text-ink">{fmt(item.amount)}</span> spent with no plan
          </>
        ),
        href: canManage ? planHref : undefined,
        action: "Plan",
      };
    case "stale":
      return {
        key: `stale-${item.platform}`,
        lead: <PlatformName platform={item.platform} />,
        detail: item.date ? (
          <>
            data ends <span className="tabular-nums text-ink">{monthDay(item.date)}</span>
            {item.daysBehind !== null && (
              <>
                {" · "}
                <span className="tabular-nums">{item.daysBehind}</span> days behind
              </>
            )}
          </>
        ) : (
          <>no data uploaded yet</>
        ),
        href: "/uploads",
        action: "Upload",
      };
  }
}
