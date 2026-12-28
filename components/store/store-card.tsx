import type { ReactNode } from "react";
import { InfoTip } from "@/components/ui/info-tip";
import { ExplainSign } from "@/components/explain/explain";
import type { ExplainKey } from "@/lib/explain/catalog";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

export const STORE_CARD_TITLE = "text-base font-bold tracking-tight text-ink";
/** A list inside a card: its own small heading. */
export const STORE_LIST_TITLE = "text-xs font-bold text-ink";

/**
 * A Store section's title line: title, its ⓘ, a quiet note, and the tools at
 * the right. A fragment, so the same line heads a card, a page section and a
 * table (`DataTable heading`).
 */
export function StoreHeading({
  id,
  title,
  info,
  explain,
  note,
  children,
}: {
  id?: string;
  title: string;
  info?: ReactNode;
  /** Explanation mode: a "?" after the title, for a section with no single number to press. */
  explain?: ExplainKey;
  note?: ReactNode;
  /** The tools. */
  children?: ReactNode;
}) {
  return (
    <>
      <span className="inline-flex items-center gap-1">
        <h2 id={id} className={STORE_CARD_TITLE}>
          {title}
        </h2>
        {info && <InfoTip label={`About ${title.toLowerCase()}`}>{info}</InfoTip>}
        {explain && <ExplainSign k={explain} />}
      </span>
      {note && <span className="min-w-0 text-xs tabular-nums text-ink-2">{note}</span>}
      {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
    </>
  );
}

/** One Store card. It is a container, so what it holds fits the card, not the window. */
export function StoreCard({
  id,
  title,
  info,
  explain,
  note,
  tools,
  className,
  children,
}: {
  id: string;
  title: string;
  info?: ReactNode;
  explain?: ExplainKey;
  note?: ReactNode;
  tools?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(panelClass(), "@container min-w-0", className)}
      aria-labelledby={`${id}-title`}
    >
      <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <StoreHeading id={`${id}-title`} title={title} info={info} explain={explain} note={note}>
          {tools}
        </StoreHeading>
      </header>
      {children}
    </section>
  );
}
