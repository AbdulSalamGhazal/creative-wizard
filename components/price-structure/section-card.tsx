import type { ReactNode } from "react";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ListHeading } from "@/components/creative/list-heading";
import { InfoTip } from "@/components/ui/info-tip";

/**
 * The module's card: a title (with an optional ⓘ), an optional short note
 * beside it, and an actions slot top-right — shadcn's Card parts in the one
 * arrangement every Price Structure card uses.
 *
 * Show, don't label (R-058): `subtitle` is ONE FACT ("SAR per delivered
 * order", "{period}, whole period"); a sentence that explains how to read the
 * card is `info` — an InfoTip beside the title, as PageHeader does.
 */
export function SectionCard({
  id,
  title,
  subtitle,
  info,
  actions,
  children,
  className,
  contentClassName,
}: {
  id?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** How to read the card — an ⓘ beside the title, never body copy. */
  info?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <Card id={id} className={cn("gap-3", className)}>
      <CardHeader>
        <CardTitle className="col-start-1 row-start-1 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <TitleWithInfo title={title} info={info} />
          {subtitle && <span className="text-xs font-medium tracking-normal text-ink-2">{subtitle}</span>}
        </CardTitle>
        {/* In a narrow card (a phone, or one of two columns) the actions drop
            under the title as a full-width row instead of squeezing it. */}
        {actions && (
          <CardAction className="flex flex-wrap items-center justify-end gap-2 @max-[22rem]/card-header:col-span-2 @max-[22rem]/card-header:row-span-1 @max-[22rem]/card-header:row-start-3 @max-[22rem]/card-header:w-full @max-[22rem]/card-header:justify-start">
            {actions}
          </CardAction>
        )}
      </CardHeader>
      <CardContent className={contentClassName}>{children}</CardContent>
    </Card>
  );
}

function TitleWithInfo({ title, info }: { title: ReactNode; info?: string }) {
  if (!info) return <>{title}</>;
  return (
    <span className="inline-flex items-center gap-1.5">
      {title}
      <InfoTip label="About this card">{info}</InfoTip>
    </span>
  );
}

/** The same title, note, ⓘ and tools for a table, whose card is DataTable's own (`heading`). */
export function TableTitle({ title, subtitle, info, children }: { title: ReactNode; subtitle?: ReactNode; info?: string; children?: ReactNode }) {
  return (
    <ListHeading title={<TitleWithInfo title={title} info={info} />} count={subtitle}>
      {children}
    </ListHeading>
  );
}

/** The figures a page leads with, on the module's own tint: a quiet MetricCard inside the page's first card. */
export function LeadFigure({ children }: { children: ReactNode }) {
  return <div className="grid min-w-0 rounded-md bg-module-soft [&>div]:bg-transparent">{children}</div>;
}
