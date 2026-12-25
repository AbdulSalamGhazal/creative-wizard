"use client";

import Link from "@/components/nav/link";
import {
  ArrowRight,
  CircleAlert,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { panelClass } from "@/components/ui/panel";
import { monthDay, signedPct } from "@/lib/format";
import { cn } from "@/lib/utils";
import { pacingTone } from "@/lib/budget";
import type { AttentionItem } from "@/lib/budget-attention";
import { CARD_TITLE, platformLabel, toneText } from "@/components/budget/budget-shared";

const ROW = "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm";
const ROW_LINK = cn(
  ROW,
  "transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
);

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
    <section className={cn(panelClass({ padding: "none" }), "min-w-0 p-2")} aria-labelledby="needs-attention">
      <header className="flex items-center gap-2 px-3 pb-2 pt-3">
        <h2 id="needs-attention" className={CARD_TITLE}>
          Needs attention
        </h2>
        <span className="text-xs tabular-nums text-ink-2">{items.length}</span>
        <InfoTip label="About this list">
          Platforms more than 15% off their pace, a projected overshoot the reserve can&rsquo;t
          cover, spend with no plan, and platforms whose uploads trail the rest. Each platform is
          judged through its own last uploaded day.
        </InfoTip>
      </header>
      <ul>
        {items.map((item) => {
          const row = attentionRow(item, fmt, planHref, canManage);
          const { Icon, tile } = marker(item);
          const body = (
            <>
              <span aria-hidden className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-sm", tile)}>
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block">{row.lead}</span>
                <span className="block text-[13px] text-ink-2">{row.detail}</span>
              </span>
            </>
          );
          const go = (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-semibold text-module-ink">
              {row.action}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </span>
          );
          return (
            <li key={row.key}>
              {row.platform ? (
                <button type="button" className={ROW_LINK} onClick={() => onPlatform(row.platform!)}>
                  {body}
                  {go}
                </button>
              ) : row.href ? (
                <Link href={row.href} className={ROW_LINK}>
                  {body}
                  {go}
                </Link>
              ) : (
                <div className={ROW}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A line's icon, on its direction's tint when it has one. */
function marker(item: AttentionItem): { Icon: LucideIcon; tile: string } {
  switch (item.kind) {
    case "reserve":
      return { Icon: Wallet, tile: "bg-ahead/15 text-ahead" };
    case "pace":
      return item.direction === "behind"
        ? { Icon: TrendingDown, tile: "bg-behind/15 text-behind" }
        : { Icon: TrendingUp, tile: "bg-ahead/15 text-ahead" };
    case "unplanned":
      return { Icon: CircleAlert, tile: "bg-surface-3 text-ink-2" };
    case "stale":
      return { Icon: Upload, tile: "bg-surface-3 text-ink-2" };
  }
}

function PlatformName({ platform }: { platform: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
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
        lead: <span className="font-semibold text-ink">Reserve</span>,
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
