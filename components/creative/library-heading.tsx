"use client";

import type { ReactNode } from "react";
import { ListHeading } from "@/components/creative/list-heading";
import { LibrarySort } from "@/components/creative/library-sort";
import { PlatformLogo, PlatformName } from "@/components/platform/platform-logo";
import type { CreativeSort } from "@/lib/creative-sort";
import { int } from "@/lib/format";
import { PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";

/**
 * The Library list's title row, the same over the table and the cards: how many
 * creatives, which platforms the spend on each row follows, and Sort.
 */
export function LibraryHeading({
  shown,
  total,
  platforms,
  sort,
  children,
}: {
  shown: number;
  /** The list before the status filter — "12 of 123" (R-073). */
  total: number;
  platforms: readonly string[];
  sort: CreativeSort;
  children?: ReactNode;
}) {
  const names = platforms.map((p) => PLATFORM_LABEL[p as PlatformKey] ?? p).join(", ");
  return (
    <ListHeading
      title="Creatives"
      count={
        <>
          {shown === total ? int(total) : `${int(shown)} of ${int(total)}`}
          {platforms.length > 0 && (
            <>
              {" · spend follows "}
              {platforms.length === 1 ? (
                <PlatformName platform={platforms[0]!} />
              ) : (
                <span className="ml-0.5 inline-flex items-center gap-1 align-middle" title={names}>
                  {platforms.map((p) => (
                    <PlatformLogo key={p} platform={p} />
                  ))}
                  <span className="sr-only">{names}</span>
                </span>
              )}
            </>
          )}
        </>
      }
    >
      <LibrarySort sort={sort} />
      {children}
    </ListHeading>
  );
}
