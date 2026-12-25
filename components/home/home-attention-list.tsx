"use client";

import {
  ArrowRight,
  Calculator,
  CircleCheck,
  CircleDollarSign,
  PieChart,
  ShoppingBag,
  Tag,
  Upload,
  Zap,
  type LucideIcon,
} from "lucide-react";
import Link from "@/components/nav/link";
import { platformLabel, toneText } from "@/components/budget/budget-shared";
import { panelClass } from "@/components/ui/panel";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { pacingTone } from "@/lib/budget";
import { monthDay, pct1, plural, signedPct, usd0 } from "@/lib/format";
import { pct1 as cmlPct } from "@/price-structure/format";
import { orderMoment } from "@/lib/order-moment";
import { HOME_ITEM_HREF, type HomeItem } from "@/lib/home-attention";
import { cn } from "@/lib/utils";

const ICON: Record<HomeItem["kind"], LucideIcon> = {
  orders: ShoppingBag,
  ads: Upload,
  cost: Tag,
  off_plan: CircleDollarSign,
  cml: Calculator,
  share: PieChart,
  tired: Zap,
};

/** What needs action now, most important first (list 6.9–6.11); each line opens the page that settles it. */
export function HomeAttentionList({ items }: { items: HomeItem[] }) {
  return (
    <section className={cn(panelClass({ padding: "none" }), "min-w-0 p-2 @4xl/main:col-span-5")} aria-labelledby="home-attention">
      <header className="flex items-center gap-2 px-3 pb-2 pt-3">
        <h2 id="home-attention" className="text-base font-bold tracking-tight text-ink">
          Needs attention
        </h2>
        {items.length > 0 && <span className="text-xs tabular-nums text-ink-2">{items.length}</span>}
      </header>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 px-3 pb-3 pt-1 text-sm text-ink-2">
          <CircleCheck className="h-4 w-4 shrink-0 text-ink-3" aria-hidden />
          Nothing to act on right now.
        </p>
      ) : (
        <ul>
          {items.map((item) => {
            const { lead, detail, action } = row(item);
            const Icon = ICON[item.kind];
            return (
              <li key={item.kind}>
                <Link
                  href={HOME_ITEM_HREF[item.kind]}
                  className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors hover:bg-surface-2"
                >
                  <span
                    aria-hidden
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-surface-3 text-ink-2"
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="block font-semibold text-ink">{lead}</span>
                    <span className="block text-[13px] text-ink-2">{detail}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-semibold text-module-ink">
                    {action}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Platforms({ rows }: { rows: Array<{ platform: string; note: string }> }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5">
      {rows.map((r) => (
        <span key={r.platform} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <PlatformLogo platform={r.platform} />
          {platformLabel(r.platform)} <span className="tabular-nums">{r.note}</span>
        </span>
      ))}
    </span>
  );
}

/** The first few, then how many more. Names are user text: each is isolated. */
function Names({ names }: { names: readonly string[] }) {
  return (
    <>
      {names.slice(0, 2).map((n, i) => (
        <span key={n}>
          {i > 0 && ", "}
          <bdi>{n}</bdi>
        </span>
      ))}
      {names.length > 2 && ` and ${names.length - 2} more`}
    </>
  );
}

function row(item: HomeItem): { lead: string; detail: React.ReactNode; action: string } {
  switch (item.kind) {
    case "orders":
      return {
        lead: "No store orders",
        detail: (
          <span className="tabular-nums">
            for {plural(item.hours, "hour")} · last {orderMoment(item.lastAt)}
          </span>
        ),
        action: "Orders",
      };
    case "ads":
      return {
        lead: "Ads not uploaded",
        detail: <Platforms rows={item.platforms.map((p) => ({ platform: p.platform, note: p.lastDay ? `last ${monthDay(p.lastDay)}` : "never" }))} />,
        action: "Upload",
      };
    case "cost":
      return {
        lead: "Sold with no cost",
        detail: (
          <>
            <Names names={item.products} /> · CML is held back
          </>
        ),
        action: "Products",
      };
    case "off_plan":
      return {
        lead: "Spend",
        detail: (
          <>
            <span className={cn("tabular-nums", toneText(pacingTone(item.deviation)))}>
              {item.delta > 0 ? "+" : "−"}
              {usd0(Math.abs(item.delta))} ({signedPct(item.deviation, 0)})
            </span>{" "}
            vs plan this month
          </>
        ),
        action: "Budget",
      };
    case "cml":
      return {
        lead: "CML",
        detail: (
          <span className="tabular-nums">
            <span className="text-behind">{cmlPct(item.pct)}</span> this month, target A {cmlPct(item.target)}
          </span>
        ),
        action: "Results",
      };
    case "share":
      return {
        lead: "Share of ad spend",
        detail: <Platforms rows={item.platforms.map((p) => ({ platform: p.platform, note: `${pct1(p.actual, 0)}, plan ${pct1(p.plan, 0)}` }))} />,
        action: "Budget",
      };
    case "tired":
      return {
        lead: item.creatives.length === 1 ? "Creative getting tired" : `${item.creatives.length} creatives getting tired`,
        detail: <Names names={[...new Set(item.creatives.map((c) => c.name))]} />,
        action: "Fatigue",
      };
  }
}
