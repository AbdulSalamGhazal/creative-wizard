"use client";

import { CreativeCard } from "@/components/creative/creative-card";
import { ListHeading } from "@/components/creative/list-heading";
import type { CreativeListRow } from "@/db/queries/creatives";
import { useLibrarySort } from "@/components/creative/use-library-sort";
import { int } from "@/lib/format";
import { EmptyState } from "@/components/ui/empty-state";

export function CreativeGrid({
  rows: serverRows,
  listCtx: serverListCtx,
  total,
  firstUse,
}: {
  rows: CreativeListRow[];
  /** The list before the status filter — "12 of 123" (R-073). */
  total: number;
  listCtx?: string;
  /** The brand has no creatives at all: the first-use state (R-018). */
  firstUse?: React.ReactNode;
}) {
  // The URL's order, re-applied here so a shallow sort (D12) re-orders the
  // cards without a server render.
  const { rows, listCtx } = useLibrarySort(serverRows, serverListCtx);
  if (rows.length === 0) {
    return (
      // The table view's twin, word for word (C-20: they disagreed).
      firstUse ?? <EmptyState size="lg" title="No creatives match these filters." kind="filters" />
    );
  }
  return (
    <div className="space-y-3">
    <ListHeading title="Creatives" count={rows.length === total ? int(total) : `${int(rows.length)} of ${int(total)}`} />
    {/* From lg the board contains its own height (an internal scroll, like the
        Summary table). Below lg the PAGE scrolls (R-072): a one-column grid in
        a 70vh box nested in a scrolling page showed ~2 cards and trapped touch
        scrolling. The padding + negative margin keep the cards' hover lift
        from clipping at the edges. */}
    <div className="lg:max-h-[70vh] lg:overflow-y-auto overflow-x-hidden px-2 -mx-2 pt-1 pb-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
        {rows.map((row) => (
          <CreativeCard key={row.id} row={row} listCtx={listCtx} />
        ))}
      </div>
    </div>
    </div>
  );
}
