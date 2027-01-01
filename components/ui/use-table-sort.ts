"use client";

import { useState } from "react";

type Dir = "asc" | "desc";

/**
 * A `DataTable`'s sort held in the component: spread the result onto the
 * table. Without an `onSort` every `sortable` header is a dead button — six
 * tables shipped that way (2027-01-01; `table-sort.test.ts` pins it).
 *
 * `scope` names the reading on screen (the pacing board's grouping): another
 * scope opens on its own default again.
 */
export function useTableSort(
  sort: string,
  dir: Dir,
  scope = "",
): { sort: string; dir: Dir; onSort: (key: string, dir: Dir) => void } {
  const [picked, setPicked] = useState<{ scope: string; sort: string; dir: Dir } | null>(null);
  const now = picked !== null && picked.scope === scope ? picked : { sort, dir };
  return {
    sort: now.sort,
    dir: now.dir,
    onSort: (key, next) => setPicked({ scope, sort: key, dir: next }),
  };
}
