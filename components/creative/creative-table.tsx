"use client";

import { useMemo } from "react";
import { useRouter } from "@/lib/brand-nav";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { DownloadCsvButton } from "@/components/ui/download-csv-button";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import type { CreativeListRow } from "@/db/queries/creatives";
import type { CreativeSort } from "@/validators/creative";
import { LibraryHeading } from "@/components/creative/library-heading";
import { StatusBadge } from "@/components/creative/status-badge";
import { PriorityStars } from "@/components/creative/priority-stars";
import { StageChips } from "@/components/creative/stage-chips";
import { AngleChips } from "@/components/creative/angle-chips";
import { STATUS_LABEL } from "@/lib/creative-status";
import { rowsToCsv, todayStamp, type CsvColumn } from "@/lib/csv-export";
import { isoDate, usd } from "@/lib/format";
import { useNavTransition } from "@/lib/nav-progress";
import { DEFAULT_CREATIVE_SORT } from "@/lib/creative-sort";
import { useLibrarySort, writeLibrarySort } from "@/components/creative/use-library-sort";
import { EmptyState } from "@/components/ui/empty-state";
import { Chip } from "@/components/ui/chip";
import { ExternalCell } from "@/components/creative/external-cell";

const TYPE_LABEL: Record<CreativeListRow["type"], string> = {
  video: "Video",
  image: "Image",
  slides: "Slides",
};

/**
 * The Library export carries the creative's FULL data (the on-screen table
 * still renders its usual subset). Angles stay in ONE cell, comma-separated —
 * never one column per angle. Fields that can contain commas / quotes / newlines
 * (angles, notes, links) are quoted by `rowsToCsv` (RFC 4180).
 *
 * DELIBERATELY independent of the on-screen columns and of the Columns menu:
 * the export is the whole record, whatever the viewer has chosen to look at.
 * Its shape is pinned by creative-csv.test.ts.
 */
export const CSV_COLUMNS: CsvColumn<CreativeListRow>[] = [
  { key: "name", label: "Creative", value: (r) => r.name },
  { key: "product", label: "Product", value: (r) => r.productName },
  { key: "type", label: "Type", value: (r) => TYPE_LABEL[r.type] },
  { key: "status", label: "Status", value: (r) => STATUS_LABEL[r.status] },
  // Unrated stays an EMPTY cell — never 0.
  { key: "priority", label: "Priority", value: (r) => r.priority ?? "" },
  // Full names, comma-joined; unassigned is an empty cell.
  { key: "stages", label: "Stage", value: (r) => r.stages.join(", ") },
  { key: "launchDate", label: "Launch date", value: (r) => r.launchDate ?? "" },
  { key: "angles", label: "Angles", value: (r) => r.angles.join(", ") },
  { key: "sourceLink", label: "Source link", value: (r) => r.sourceLink ?? "" },
  { key: "notes", label: "Notes", value: (r) => r.notes ?? "" },
  { key: "spend7d", label: "Spend last 7 days (USD)", value: (r) => r.spend7d },
  { key: "spendLifetime", label: "Lifetime spend (USD)", value: (r) => r.spendLifetime },
  { key: "createdBy", label: "Created by", value: (r) => r.createdByName ?? "" },
  { key: "createdAt", label: "Created at", value: (r) => isoDate(r.createdAt) },
  { key: "updatedAt", label: "Last edited", value: (r) => isoDate(r.updatedAt) },
  {
    key: "productStatus",
    label: "Product status",
    value: (r) => (r.productStatus === "archived" ? "Archived" : "Active"),
  },
  {
    key: "thumbnailUrl",
    label: "Thumbnail URL",
    value: (r) => r.thumbnailUrl ?? "",
  },
];

// Column key → its asc/desc URL sort values (validated in
// validators/creative.ts). The ORDER is `sortCreativeRows` (lib/creative-sort)
// — the server lists with it and this table re-sorts the rows it holds with it
// on a click (D12, shallow URL). None of these columns carries a `sortValue`,
// so DataTable itself never re-sorts: one comparator owns the derived-status
// order, "unrated last" and "earliest stage, unassigned last".
const DEFAULT_SORT: CreativeSort = DEFAULT_CREATIVE_SORT;
const SORTS = {
  name: { asc: "name-asc", desc: "name-desc" },
  product: { asc: "product-asc", desc: "product-desc" },
  type: { asc: "type-asc", desc: "type-desc" },
  status: { asc: "status-asc", desc: "status-desc" },
  angles: { asc: "angle-asc", desc: "angle-desc" },
  launchDate: { asc: "launched-asc", desc: "launched-desc" },
  priority: { asc: "priority-asc", desc: "priority-desc" },
  stages: { asc: "stage-asc", desc: "stage-desc" },
  // `spend7-desc`, not `spend-desc` (lifetime, ex-30d): the 7d header used to
  // sort by the other spend column on its first click (fixed with D12).
  spend7d: { asc: "spend7-asc", desc: "spend7-desc" },
  spendLifetime: { asc: "spend-asc", desc: "spend-desc" },
} satisfies Record<string, { asc: CreativeSort; desc: CreativeSort }>;
type SortKey = keyof typeof SORTS;

/**
 * Hidden on a FIRST VISIT — the declutter the table needed. They are ordinary
 * columns otherwise: the corner control restores them, the choice is remembered
 * per user per brand (2026-10 — it used to be this browser's localStorage, and
 * those values are NOT migrated), and **the CSV carries every column
 * regardless of what the menu hides** (pinned by creative-csv.test.ts).
 */
const DEFAULT_HIDDEN = [
  "notes",
  "sourceLink",
  "thumbnailUrl",
  "createdBy",
  "createdAt",
  // Free offers (the listing already reads them): the creative row's own
  // edit stamp, and the product's status off the products PK join.
  "updatedAt",
  "productStatus",
] as const;

const PRODUCT_STATUS_LABEL: Record<CreativeListRow["productStatus"], string> = {
  active: "Active",
  archived: "Archived",
};

export function CreativeTable({
  rows: serverRows,
  listCtx: serverListCtx,
  total,
  platforms,
  firstUse,
}: {
  rows: CreativeListRow[];
  /** The list before the status filter — "12 of 123" (R-073). */
  total: number;
  /** The platforms the rows' spend is scoped to; empty = all. */
  platforms: readonly string[];
  listCtx?: string;
  /** The brand has no creatives at all: the first-use state (R-018). */
  firstUse?: React.ReactNode;
}) {
  const router = useRouter();
  const [, startNav] = useNavTransition();
  // The URL's order over the rows held here (D12): a sort click is shallow.
  const { sort: currentSort, rows, listCtx } = useLibrarySort(serverRows, serverListCtx);


  const detailHref = (r: CreativeListRow) =>
    `/library/${encodeURIComponent(r.name)}${listCtx ? `?${listCtx}` : ""}`;

  /** The active column + direction, read back off the URL's sort value. */
  const active = useMemo(() => {
    for (const [key, pair] of Object.entries(SORTS) as Array<
      [SortKey, { asc: CreativeSort; desc: CreativeSort }]
    >) {
      if (currentSort === pair.asc) return { key, dir: "asc" as const };
      if (currentSort === pair.desc) return { key, dir: "desc" as const };
    }
    return { key: "launchDate" as SortKey, dir: "desc" as const };
  }, [currentSort]);

  /**
   * Today's three-state header cycle, kept exactly: desc → asc → back to the
   * page default. DataTable proposes a direction; we decide what the URL says,
   * and dropping the param IS the third state.
   */
  const onSort = (key: string) => {
    const pair = SORTS[key as SortKey];
    if (!pair) return;
    const next: CreativeSort | null =
      currentSort === pair.desc ? pair.asc : currentSort === pair.asc ? null : pair.desc;
    writeLibrarySort(next ?? DEFAULT_SORT);
  };

  const columns: DataColumn<CreativeListRow>[] = useMemo(
    () => [
      {
        key: "name",
        label: "Creative",
        pinned: true,
        sortable: true,
        href: detailHref,
        render: (r) => (
          // The cap is what `truncate` truncates against. On a phone it keeps
          // the pinned cell narrower than the frame (wider, and it stops
          // pinning); on a desktop one long name used to push every number
          // off the right edge.
          <span
            className="block max-w-[12rem] truncate font-semibold text-ink sm:max-w-[18rem]"
            dir="auto"
            title={r.name}
          >
            {r.name}
          </span>
        ),
        csv: (r) => r.name,
      },
      {
        key: "product",
        label: "Product",
        sortable: true,
        render: (r) => (
          <span className="block truncate text-ink-2" title={r.productName}>
            {r.productName}
          </span>
        ),
      },
      {
        key: "type",
        label: "Type",
        sortable: true,
        render: (r) => <span className="text-ink-2">{TYPE_LABEL[r.type]}</span>,
      },
      {
        key: "status",
        label: "Status",
        explain: "ads.status",
        sortable: true,
        render: (r) => <StatusBadge status={r.status} />,
      },
      {
        key: "priority",
        label: "Priority",
        sortable: true,
        render: (r) => <PriorityStars value={r.priority} />,
      },
      {
        key: "stages",
        label: "Stage",
        sortable: true,
        render: (r) => <StageChips stages={r.stages} nowrap />,
      },
      {
        key: "launchDate",
        label: "Launch date",
        sortable: true,
        render: (r) => (
          <span className="tabular-nums text-ink-2">
            {r.launchDate ? isoDate(r.launchDate) : "—"}
          </span>
        ),
      },
      {
        key: "spend7d",
        label: "Spend, last 7 days",
        explain: "ads.spend7d",
        align: "right",
        sortable: true,
        render: (r) => (
          <span className="tabular-nums text-ink">
            {r.spend7d > 0 ? usd(r.spend7d) : "—"}
          </span>
        ),
      },
      {
        key: "spendLifetime",
        label: "Lifetime spend",
        explain: "ads.lifetimeSpend",
        align: "right",
        sortable: true,
        render: (r) => (
          <span className="tabular-nums text-ink">
            {r.spendLifetime > 0 ? usd(r.spendLifetime) : "—"}
          </span>
        ),
      },
      {
        key: "angles",
        label: "Angles",
        sortable: true,
        render: (r) => <AngleChips angles={r.angles} />,
      },
      // ── Hidden by default (the Columns menu restores them) ──
      {
        key: "notes",
        label: "Notes",
        render: (r) =>
          r.notes ? (
            <span className="block truncate text-ink-2" title={r.notes}>
              {r.notes}
            </span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
      },
      {
        key: "sourceLink",
        label: "Source link",
        render: (r) => <ExternalCell url={r.sourceLink} />,
      },
      {
        key: "thumbnailUrl",
        label: "Thumbnail",
        render: (r) => <ExternalCell url={r.thumbnailUrl} />,
      },
      {
        key: "createdBy",
        label: "Created by",
        render: (r) => (
          <span className="block truncate text-ink-2">
            {r.createdByName ?? "—"}
          </span>
        ),
      },
      {
        key: "createdAt",
        label: "Created at",
        render: (r) => (
          <span className="tabular-nums text-ink-2">{isoDate(r.createdAt)}</span>
        ),
      },
      {
        key: "updatedAt",
        label: "Last edited",
        render: (r) => (
          <span className="tabular-nums text-ink-2">{isoDate(r.updatedAt)}</span>
        ),
      },
      {
        key: "productStatus",
        label: "Product status",
        render: (r) =>
          r.productStatus === "archived" ? (
            <Chip tone="neutral">{PRODUCT_STATUS_LABEL[r.productStatus]}</Chip>
          ) : (
            <span className="text-ink-2">{PRODUCT_STATUS_LABEL[r.productStatus]}</span>
          ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listCtx],
  );

  const columnKeys = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.LIBRARY,
    hideable: columnKeys,
    defaults: columnKeys,
    defaultHidden: DEFAULT_HIDDEN,
  });
  const csvContent = rowsToCsv(rows, CSV_COLUMNS);

  return (
    <DataTable<CreativeListRow>
      heading={
        <LibraryHeading shown={rows.length} total={total} platforms={platforms} sort={currentSort}>
          <DownloadCsvButton
            csvContent={csvContent}
            filename={`creatives-${todayStamp()}.csv`}
          />
        </LibraryHeading>
      }
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      sort={active.key}
      dir={active.dir}
      {...cols.tableProps}
      onSort={onSort}
      onRowClick={(r) => startNav(() => router.push(detailHref(r)))}
      minWidthClass="min-w-[900px]"
      empty={
        firstUse ?? (
          <EmptyState size="lg" title="No creatives match these filters." kind="filters" />
        )
      }
    />
  );
}
