"use client";

import { ExplainSign } from "@/components/explain/explain";
import type { ExplainKey } from "@/lib/explain/catalog";
import { Fragment, useCallback, useMemo, useRef, useState } from "react";
import Link from "@/components/nav/link";
import { ArrowDown, ArrowUp, ArrowUpDown, GripVertical } from "lucide-react";
import { RowSplitToggle } from "@/components/ui/row-split-toggle";
import { cn } from "@/lib/utils";
import { int } from "@/lib/format";
import { DownloadCsvButton } from "@/components/ui/download-csv-button";
import {
  TABLE_ANCHOR,
  TABLE_FRAME,
  TABLE_HEADING,
  TABLE_SCROLLER,
  TableColumnsControl,
  TableCorner,
} from "@/components/ui/table-columns-control";
import { rowsToCsv, type CsvColumn } from "@/lib/csv-export";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/info-tip";

/**
 * The canonical data table. One sort/resize/reorder/visibility behaviour for
 * every table in the app — flat columns, click-to-sort, drag a grip to reorder,
 * drag the right edge to resize, hide columns from the outside, Summary-style
 * borders, sticky header/footer + sticky pinned first column, optional totals.
 *
 * State is CONTROLLED: the consumer owns `sort`/`dir`/`order`/`hidden` (so it
 * can back them with the URL for saved views, or with local state) and gets
 * `onSort`/`onReorder` callbacks. Column widths are ephemeral (internal).
 *
 * COLUMNS CONTROL (2026-10): pass `columnsKey` and the table renders its OWN
 * corner control — floating at the right-hand end of the HEADER ROW, costing
 * no vertical space — listing this config's columns. It belongs to the table,
 * not to a page toolbar, so every future DataTable gets it by passing the key;
 * `useTableColumns` supplies the key, the state and the handlers as one
 * spreadable object, and remembers the choice per user per brand.
 */
export interface DataColumn<T> {
  key: string;
  label: string;
  /**
   * Explanation mode: how this column's value is worked out. One sign after
   * the header, drawn only while the mode is on (never a door in every cell).
   */
  explain?: ExplainKey;
  align?: "left" | "right";
  sortable?: boolean;
  /** The identity column: pinned sticky-left, never hidden or reordered. */
  pinned?: boolean;
  /** Body cell. */
  render: (row: T) => React.ReactNode;
  /** Footer (totals) cell; omit → blank footer cell. */
  total?: () => React.ReactNode;
  /** Comparable value for client-side sort (null sinks to the bottom). */
  sortValue?: (row: T) => number | string | null;
  /** Direction on first click of THIS column (default "desc"). */
  defaultSortDir?: "asc" | "desc";
  /** Raw value for CSV export. Falls back to `sortValue` when omitted. */
  csv?: (row: T) => string | number | null;
  /**
   * This ONE on-screen column exports as SEVERAL CSV columns, each under its
   * own header (wins over `csv`). For a cell that shows two different things
   * depending on the row — Funnel's platform table nests a platform's
   * campaigns under it in the same column, and a file whose "Platform" column
   * holds campaign names can't be filtered or pivoted.
   */
  csvColumns?: ReadonlyArray<{
    label: string;
    value: (row: T) => string | number | null;
  }>;
  /**
   * This column cannot be hidden RIGHT NOW, for a reason the consumer owns —
   * the dashboard's Top-creatives table force-shows whatever metric the table
   * is currently ranked by, so you can always see what you sorted on. The
   * column stays visible whatever `hidden` says, and the control renders it
   * without a checkbox rather than with one that does nothing.
   */
  lockedVisible?: boolean;
  /**
   * Destination for this cell's content as a real `<Link>` (typically the
   * pinned identity column) so Cmd/Ctrl/middle-click opens a new tab — plain
   * `onRowClick` (router.push) can't. Left-click still navigates; the link
   * stops propagation so the row handler doesn't double-fire.
   */
  href?: (row: T) => string;
  /**
   * A standing note on this column, as an ⓘ beside its header label (the
   * house `InfoTip`) — e.g. why a column doesn't sort right now.
   */
  info?: string;
  /** The one column the page is pointing at (Funnel's fallen step): a light
   *  amber wash down its cells. */
  marked?: boolean;
}

const MIN_W = 64;

/**
 * The sort comparator every DataTable uses. NULL/undefined SINKS TO THE BOTTOM
 * in both directions — an absent value ("—") is missing information, not a
 * small one, so it never leads the table. Exported so the rule can be pinned by
 * a unit test (the component itself needs a DOM to test).
 */
export function compareSortValues(
  av: number | string | null | undefined,
  bv: number | string | null | undefined,
  dir: "asc" | "desc",
): number {
  const factor = dir === "asc" ? 1 : -1;
  if (av == null && bv == null) return 0;
  if (av == null) return 1;
  if (bv == null) return -1;
  if (typeof av === "string" && typeof bv === "string") {
    return (av < bv ? -1 : av > bv ? 1 : 0) * factor;
  }
  return ((av as number) - (bv as number)) * factor;
}

/**
 * The CSV columns a set of table columns exports as: one each, under its own
 * label — except a column with `csvColumns`, which exports as those instead.
 * Exported so the rule can be pinned by a unit test.
 */
export function toCsvColumns<T>(cols: ReadonlyArray<DataColumn<T>>): CsvColumn<T>[] {
  return cols.flatMap((c): CsvColumn<T>[] =>
    c.csvColumns
      ? c.csvColumns.map((x, i) => ({ key: `${c.key}:${i}`, label: x.label, value: x.value }))
      : [
          {
            key: c.key,
            label: c.label,
            value: (r) => (c.csv ? c.csv(r) : c.sortValue ? c.sortValue(r) : null),
          },
        ],
  );
}

/**
 * "Break down by" (2026-12): which rows can open, the ONE open (`?open=` =
 * its `rowKey`, written by `RowSplitToggle`), and the rows it opens to — drawn right under it in their own order (periods oldest
 * first), muted, with no link: they are a split of their row, not entities.
 */
export interface RowExpansion<T> {
  canOpen: (row: T) => boolean;
  /** The open row's `rowKey` (`?open=`), or null. */
  openKey: string | null;
  rows: (row: T) => readonly T[] | undefined;
  /** What a row opens to, for the toggle's label ("days", "ad sets"). */
  noun: string;
  /**
   * Given, a split row draws ONLY its label (in the first column) and the
   * number columns (`align: "right"`) — every other cell is the open row's
   * identity, already on the line above. Without it the columns' own
   * renderers draw split rows (they tell them apart themselves).
   */
  labelOf?: (row: T) => string;
  /** With `labelOf`: the columns a split row draws, when not every
   *  right-aligned column is a number of the period (a date, a priority). */
  cellKeys?: ReadonlySet<string>;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  sort,
  dir = "desc",
  hidden = [],
  order = [],
  columnsKey,
  onToggleColumn,
  onMoveColumn,
  onResetColumns,
  columnsDirty = false,
  onSort,
  onReorder,
  onRowClick,
  rowClassName,
  rowId,
  showTotals = false,
  minWidthClass = "min-w-[960px]",
  evenColumns = false,
  csvFileName,
  pageSize,
  heading,
  empty,
  subRows,
  expansion,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  sort?: string;
  dir?: "asc" | "desc";
  hidden?: string[];
  order?: string[];
  /**
   * Turns on the table's own columns control. A key from the `TABLE_KEYS`
   * registry — the same key its preference is stored under. Spread
   * `useTableColumns(...).tableProps` to wire this and the three handlers.
   */
  columnsKey?: string;
  onToggleColumn?: (key: string) => void;
  onMoveColumn?: (key: string, delta: number) => void;
  onResetColumns?: () => void;
  /** Is anything non-default saved? Drives the button's dot and Reset. */
  columnsDirty?: boolean;
  onSort?: (key: string, dir: "asc" | "desc") => void;
  onReorder?: (order: string[]) => void;
  onRowClick?: (row: T) => void;
  /** Extra classes per row (e.g. dim excluded rows). */
  rowClassName?: (row: T) => string;
  /** DOM id per row (fragment anchor targets, e.g. #meta on Budget's plan). */
  rowId?: (row: T) => string | undefined;
  showTotals?: boolean;
  minWidthClass?: string;
  /**
   * Divide the width evenly across columns (`table-fixed`, from a 72rem page:
   * below it an even share is narrower than a header or the Total label, and
   * they ran into the next column) instead of sizing to
   * content. Drag-resize still wins per column — a fixed layout honours an
   * explicit width and shares the rest.
   */
  evenColumns?: boolean;
  /** When set, shows a "Download CSV" button that exports the shown columns
   *  (in their current order/visibility/sort) using each column's `csv` value
   *  (or `sortValue` as a fallback). The filename gets a `.csv` suffix. */
  csvFileName?: string;
  /**
   * Opt-in progressive reveal for a long table (R-029): render the first
   * `pageSize` sorted rows and a "Show N more · total" button under the frame.
   * Sort, totals and the CSV still cover every row; only the DOM is capped.
   */
  pageSize?: number;
  /** The table's title and tools, drawn INSIDE its card above the header row
   *  (never wrap the table in a card for them). Stays when there are no rows. */
  heading?: React.ReactNode;
  empty?: React.ReactNode;
  /**
   * Rows nested under a row (2026-12, Campaigns "With ad sets"): drawn right
   * under it, indented, sorted by the table's sort like the rows above them.
   * Totals and the CSV cover the top-level rows only.
   */
  subRows?: (row: T) => readonly T[] | undefined;
  /** Rows that open in place to show their split — see `RowExpansion`. */
  expansion?: RowExpansion<T>;
}) {
  const pinnedCol = columns.find((c) => c.pinned);
  const firstSortable = columns.find((c) => c.sortable);
  const sortKey = sort ?? firstSortable?.key;
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);

  // Apply the consumer's column order to the non-pinned columns; pinned first.
  const ordered = useMemo(() => {
    const rest = columns.filter((c) => !c.pinned);
    const byKey = new Map(rest.map((c) => [c.key, c]));
    const out: DataColumn<T>[] = [];
    const seen = new Set<string>();
    for (const k of order) {
      const col = byKey.get(k);
      if (col && !seen.has(k)) {
        out.push(col);
        seen.add(k);
      }
    }
    for (const col of rest) if (!seen.has(col.key)) out.push(col);
    return pinnedCol ? [pinnedCol, ...out] : out;
  }, [columns, order, pinnedCol]);

  const cols = useMemo(
    () => ordered.filter((c) => c.pinned || c.lockedVisible || !hiddenSet.has(c.key)),
    [ordered, hiddenSet],
  );

  // ── Sort (client-side, by the active column's sortValue) ──
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const sv = col.sortValue;
    return [...rows].sort((a, b) => compareSortValues(sv(a), sv(b), dir));
  }, [rows, sortKey, dir, columns]);

  const sortRows = useCallback(
    (list: readonly T[]): readonly T[] => {
      const col = columns.find((c) => c.key === sortKey);
      if (!col?.sortValue) return list;
      const sv = col.sortValue;
      return [...list].sort((a, b) => compareSortValues(sv(a), sv(b), dir));
    },
    [columns, sortKey, dir],
  );

  // ── Progressive reveal (opt-in `pageSize`) ──
  const [revealed, setRevealed] = useState(pageSize ?? 0);
  const shown = pageSize ? sorted.slice(0, Math.max(revealed, pageSize)) : sorted;
  const hiddenCount = sorted.length - shown.length;

  const toggleSort = (col: DataColumn<T>) => {
    if (!col.sortable || !onSort) return;
    const nextDir =
      col.key === sortKey
        ? dir === "asc"
          ? "desc"
          : "asc"
        : (col.defaultSortDir ?? "desc");
    onSort(col.key, nextDir);
  };

  // ── Reorder (drag a grip; emit the new non-pinned order) ──
  const dragKey = useRef<string | null>(null);
  const onDrop = (targetKey: string) => {
    const from = dragKey.current;
    dragKey.current = null;
    if (!from || from === targetKey || !onReorder) return;
    const keys = ordered.filter((c) => !c.pinned).map((c) => c.key);
    const fi = keys.indexOf(from);
    const ti = keys.indexOf(targetKey);
    if (fi < 0 || ti < 0) return;
    keys.splice(fi, 1);
    keys.splice(ti, 0, from);
    onReorder(keys);
  };

  // ── Resize (ephemeral widths) ──
  const [widths, setWidths] = useState<Record<string, number>>({});
  const resizing = useRef<{ key: string; startX: number; startW: number } | null>(null);
  const onResizeMove = useCallback((e: MouseEvent) => {
    const r = resizing.current;
    if (!r) return;
    setWidths((prev) => ({
      ...prev,
      [r.key]: Math.max(MIN_W, r.startW + (e.clientX - r.startX)),
    }));
  }, []);
  const onResizeEnd = useCallback(() => {
    resizing.current = null;
    document.removeEventListener("mousemove", onResizeMove);
    document.removeEventListener("mouseup", onResizeEnd);
  }, [onResizeMove]);
  const onResizeStart = useCallback(
    (key: string, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const th = (e.currentTarget as HTMLElement).closest("th");
      const startW = widths[key] ?? th?.getBoundingClientRect().width ?? 120;
      resizing.current = { key, startX: e.clientX, startW };
      document.addEventListener("mousemove", onResizeMove);
      document.addEventListener("mouseup", onResizeEnd);
    },
    [widths, onResizeMove, onResizeEnd],
  );
  const styleFor = (key: string): React.CSSProperties | undefined => {
    const w = widths[key];
    return w ? { width: w, minWidth: w, maxWidth: w } : undefined;
  };
  /** Back to content sizing — the auto-fit (R-083). */
  const fitColumn = (key: string) =>
    setWidths((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  const resized = Object.keys(widths).length > 0;

  // CSV of exactly what's shown (visible columns, in order, current sort) —
  // every row, including any not yet revealed.
  const csvContent = useMemo(() => {
    if (!csvFileName) return "";
    return rowsToCsv(sorted, toCsvColumns(cols));
  }, [csvFileName, cols, sorted]);
  // Export lives in the table's corner beside Columns (R-084) — one place
  // for table-level actions, no row of its own above the frame.
  const csvControl = csvFileName && rows.length > 0 && (
    <DownloadCsvButton csvContent={csvContent} filename={`${csvFileName}.csv`} iconOnly />
  );

  const columnsControl = columnsKey && onToggleColumn && onMoveColumn && onResetColumns && (
    <TableColumnsControl
      columnsKey={columnsKey}
      // The LIVE display order, pinned first — the control is a view of the
      // table it sits on, never a second list a page has to keep in step.
      items={ordered.map((c) => ({
        key: c.key,
        label: c.label,
        pinned: c.pinned,
        // A locked column shows no checkbox — a checkbox that cannot change
        // anything is a lie about what the control does.
        hideable: c.lockedVisible ? false : undefined,
      }))}
      hidden={hidden}
      // Resized columns count as "not default" — Reset puts widths back too.
      dirty={columnsDirty || resized}
      onToggle={onToggleColumn}
      onMove={onMoveColumn}
      onReset={() => {
        setWidths({});
        if (columnsDirty) onResetColumns();
      }}
    />
  );
  const corner = (columnsControl || csvControl) && (
    <TableCorner>
      <span className="flex items-center">
        {csvControl}
        {columnsControl}
      </span>
    </TableCorner>
  );

  const headingRow = heading && <div className={TABLE_HEADING}>{heading}</div>;

  if (rows.length === 0) {
    const emptyState = empty ?? <EmptyState title="No rows." />;
    if (headingRow) {
      // The heading's card holds the empty state, which drops its own shadow:
      // a card is a leaf.
      return (
        <div className="relative isolate">
          <div className={TABLE_FRAME}>
            {headingRow}
            <div className={cn(TABLE_ANCHOR, "[&_[data-slot=empty-state]]:shadow-none")}>
              {corner}
              <div className="px-3 pb-3">{emptyState}</div>
            </div>
          </div>
        </div>
      );
    }
    // The control still renders with no rows: somebody who filtered a column
    // out of sight must be able to bring it back without first finding data.
    return (
      <div className="relative isolate space-y-2">
        {/* No header to float over — the control still has to be reachable, so
            it hangs from the top-right of the empty state's own box. */}
        {corner}
        {emptyState}
      </div>
    );
  }

  const pinnedCls = (col: DataColumn<T>, extra: string) =>
    col.pinned ? `sticky left-0 ${extra}` : "";

  /**
   * One row, then what sits under it: its split when it is the open row
   * (`expansion`), then its nested rows (`subRows`), each one level deeper.
   * A split row (`detail`) has no link and opens nothing.
   */
  const renderRow = (r: T, depth: number, detail: boolean): React.ReactNode => {
    const key = rowKey(r);
    const canOpen = !detail && Boolean(expansion?.canOpen(r));
    const open = canOpen && expansion?.openKey === key;
    const split = open ? (expansion?.rows(r) ?? []) : [];
    const nested = detail ? undefined : subRows?.(r);
    const clickable = !detail && Boolean(onRowClick);
    return (
      <Fragment key={key}>
        <tr
          id={detail ? undefined : rowId?.(r)}
          onClick={clickable && onRowClick ? () => onRowClick(r) : undefined}
          className={cn(
            "group",
            clickable && "cursor-pointer",
            detail && "[&>td]:bg-surface-2",
            !detail && rowClassName?.(r),
          )}
        >
          {cols.map((c, i) => {
            const labelOnly = detail && expansion?.labelOf;
            const content = labelOnly ? (
              i === 0 ? (
                <span className="text-xs text-ink-2 tabular-nums">{expansion.labelOf!(r)}</span>
              ) : (expansion.cellKeys ? expansion.cellKeys.has(c.key) : c.align === "right") ? (
                c.render(r)
              ) : null
            ) : c.href && !detail ? (
                <Link
                  prefetch="intent"
                  href={c.href(r)}
                  onClick={(e) => e.stopPropagation()}
                  className={cn(
                    "block text-inherit no-underline hover:text-inherit",
                    i === 0 && (expansion || depth > 0) && "min-w-0 flex-1 truncate",
                  )}
                >
                  {c.render(r)}
                </Link>
              ) : (
                c.render(r)
              );
            return (
              <td
                key={c.key}
                style={styleFor(c.key)}
                className={cn(
                  "px-3 py-1.5 whitespace-nowrap text-ink-2 overflow-hidden text-ellipsis",
                  c.align === "right" ? "text-right tabular-nums" : "text-left",
                  c.marked && "bg-behind/10",
                  pinnedCls(
                    c,
                    detail
                      ? "z-10 bg-surface-2"
                      : "z-10 bg-surface group-hover:bg-surface-2",
                  ),
                )}
              >
                {i === 0 && (expansion || depth > 0) ? (
                  <span
                    className="flex items-center gap-1"
                    style={{ paddingLeft: `${depth * 1.25}rem` }}
                  >
                    {expansion &&
                      (canOpen ? (
                        <RowSplitToggle id={key} noun={expansion.noun} />
                      ) : (
                        <span className="-ml-1 size-5 shrink-0" aria-hidden />
                      ))}
                    {content}
                  </span>
                ) : (
                  content
                )}
              </td>
            );
          })}
        </tr>
        {split.map((d) => renderRow(d, depth + 1, true))}
        {nested && sortRows(nested).map((n) => renderRow(n, depth + 1, false))}
      </Fragment>
    );
  };

  return (
    <div className="space-y-2">
      {/* The corner control floats in the table's own header row — see
          `TableCorner`. `TABLE_ANCHOR` is what it is positioned against, so it
          holds the right edge while the table scrolls sideways under it.
          `isolate` makes the frame its own stacking context: the z-indexes
          inside it (pinned cells, sticky header/footer, the corner's z-40)
          only order the table against ITSELF, and the frame as a whole stays
          under the page's sticky filter bar when the page scrolls it there. */}
      <div className="relative isolate">
      {/* The card pads the scroller, so the rows' rounded ends sit inside it. */}
      <div className={TABLE_FRAME}>
      {headingRow}
      <div className={TABLE_ANCHOR}>
      <div className={TABLE_SCROLLER}>
      <table className={cn(minWidthClass, "soft-table w-full text-[13px] tabular-nums", evenColumns && "@min-[72rem]/main:table-fixed")}>
        <thead className="sticky top-0 z-20 bg-surface">
          <tr className="text-label text-ink-2">
            {cols.map((c, i) => {
              const canReorder = !c.pinned && Boolean(onReorder);
              return (
                <th
                  key={c.key}
                  style={styleFor(c.key)}
                  // The sort state in words, not only in the arrow (R-026).
                  aria-sort={
                    c.sortable && onSort
                      ? sortKey === c.key
                        ? dir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                      : undefined
                  }
                  onDragOver={canReorder ? (e) => e.preventDefault() : undefined}
                  onDrop={canReorder ? () => onDrop(c.key) : undefined}
                  className={cn(
                    "group/th relative px-3 whitespace-nowrap bg-surface",
                    c.align === "right" ? "text-right" : "text-left",
                    c.marked && "text-behind",
                    // Room for the corner control at rest (scrolled right, the
                    // button's own backdrop does the work instead).
                    i === cols.length - 1 &&
                      (columnsControl && csvControl ? "pr-[4.5rem]" : corner && "pr-10"),
                    pinnedCls(c, "z-30 bg-surface"),
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex items-center gap-1",
                      c.align === "right" && "flex-row-reverse",
                    )}
                  >
                    {canReorder && (
                      <span
                        draggable
                        onDragStart={() => {
                          dragKey.current = c.key;
                        }}
                        onDragEnd={() => {
                          dragKey.current = null;
                        }}
                        title="Drag to reorder"
                        className="absolute left-0 top-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing text-ink-3/0 group-hover/th:text-ink-3 hover:!text-ink transition-colors"
                      >
                        <GripVertical className="w-3 h-3" />
                      </span>
                    )}
                    {c.sortable && onSort ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(c)}
                        className={cn(
                          "inline-flex items-center gap-1 hover:text-ink transition-colors",
                          sortKey === c.key && "text-ink",
                          c.align === "right" && "flex-row-reverse",
                        )}
                      >
                        {c.label}
                        {sortKey === c.key ? (
                          dir === "asc" ? (
                            <ArrowUp className="w-3 h-3 text-brand" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-brand" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-ink-3 opacity-60" />
                        )}
                      </button>
                    ) : (
                      c.label
                    )}
                    {c.info && <InfoTip label={`About ${c.label}`}>{c.info}</InfoTip>}
                    {c.explain && <ExplainSign k={c.explain} />}
                  </span>
                  <span
                    onMouseDown={(e) => onResizeStart(c.key, e)}
                    // Double-click fits the column to its content again.
                    onDoubleClick={() => fitColumn(c.key)}
                    title="Drag to resize · double-click to fit"
                    className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize select-none hover:bg-brand/40 active:bg-brand/60"
                  />
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => renderRow(r, 0, false))}
        </tbody>
        {showTotals && (
          <tfoot className="sticky bottom-0 z-10 bg-surface">
            <tr className="text-ink">
              {cols.map((c) => (
                <td
                  key={c.key}
                  style={styleFor(c.key)}
                  className={cn(
                    "px-3 whitespace-nowrap",
                    c.align === "right" ? "text-right tabular-nums" : "text-left",
                    c.marked && "bg-behind/10",
                    pinnedCls(c, "z-20"),
                  )}
                >
                  {c.total ? c.total() : null}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      </div>
      {corner}
      </div>
      </div>
      </div>
      {hiddenCount > 0 && (
        // Progressive reveal (R-029): the rows past the page are kept out of
        // the DOM until asked for; sort, totals and the CSV still use them all.
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setRevealed((n) => n + (pageSize ?? 0))}
            className="inline-flex h-9 items-center rounded-full border border-line bg-surface px-4 text-[13px] font-semibold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
          >
            Show {int(Math.min(hiddenCount, pageSize ?? 0))} more
            <span className="ml-1.5 tabular-nums text-ink-3">· {int(sorted.length)} total</span>
          </button>
        </div>
      )}
    </div>
  );
}
