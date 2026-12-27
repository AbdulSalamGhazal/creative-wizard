"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/components/nav/link";
import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/lib/brand-nav";
import { Download, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS, type TableColumnPref } from "@/lib/table-columns";
import { Button } from "@/components/ui/button";
import { Pager } from "@/components/ui/pager";
import { dateTimeLabel, isoDate, int, num, sarBare } from "@/lib/format";
import { downloadCsv, todayStamp } from "@/lib/csv-export";
import { useNavTransition } from "@/lib/nav-progress";
import { exportStoreOrders } from "@/app/actions/store-export";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { StoreOrderItem, StoreOrderRow } from "@/db/queries/store";
import { OrderProductsSheet, productsSummary } from "@/components/store/order-products-sheet";
import { StoreHeading } from "@/components/store/store-card";
import type { StoreField } from "@/store/fields";
import { FEED_FIELDS_HIDDEN_BY_DEFAULT } from "@/store/feed-fields";
import { EmptyState } from "@/components/ui/empty-state";
import { Chip } from "@/components/ui/chip";
import {
  ORDER_CREATED_AT_COLUMN_KEY as CREATED_AT_KEY,
  ORDER_PRODUCTS_COLUMN_KEY as PRODUCTS_KEY,
  ORDER_SOURCE_COLUMN_KEY,
  ORDER_STATUS_FIELD_KEY,
  ORDER_SYNCED_AT_COLUMN_KEY as SYNCED_AT_KEY,
  ORDER_UPDATED_AT_COLUMN_KEY as UPDATED_AT_KEY,
  ORDER_UPLOAD_FILE_COLUMN_KEY as UPLOAD_FILE_KEY,
  orderSourceLabel,
  orderStatusLabel,
  orderStatusTone,
} from "@/store/order-status";

// Row bookkeeping columns (defaultHidden). Their `_` keys live beside the
// Source column's, in store/order-status — the listing query sorts by them.
const BOOKKEEPING_KEYS = [UPLOAD_FILE_KEY, CREATED_AT_KEY, UPDATED_AT_KEY] as const;

/** A timestamp cell: the business day, the exact time on hover. */
function Stamp({ iso }: { iso: string | null }) {
  if (iso === null) return <>—</>;
  return (
    <span className="tabular-nums" title={dateTimeLabel(iso)}>
      {isoDate(iso)}
    </span>
  );
}

/** The order-number button of a row: where focus lands when its panel closes. */
const orderButtonId = (rowId: string) => `store-order-${rowId}`;

export function StoreOrdersTable({
  title,
  rows,
  itemsByOrder = {},
  fields,
  total,
  sumTotal,
  page,
  pageSize,
  sort,
  dir,
  canUpload,
  firstUse = false,
  showSource = false,
  columnPref,
}: {
  /** What the list holds: the open status tab, else all orders. */
  title: string;
  rows: StoreOrderRow[];
  /** The page's product lines by order row id (absent = none). */
  itemsByOrder?: Record<string, StoreOrderItem[]>;
  fields: StoreField[];
  total: number;
  sumTotal: number;
  page: number;
  pageSize: number;
  /** The column the SERVER sorted by — any column's key. */
  sort: string;
  dir: "asc" | "desc";
  canUpload: boolean;
  /** The brand has no orders at all — the first-use state (R-059). */
  firstUse?: boolean;
  /** The brand is linked to a Salla store: offer the Source column. */
  showSource?: boolean;
  /** Remembered columns for this user in this brand, resolved server-side. */
  columnPref?: TableColumnPref;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [navigating, startNav] = useNavTransition();

  // Every custom field is a column now (the "show in table" toggle was retired
  // — visibility is each viewer's per-browser choice via the Columns menu).
  const customCols = useMemo(() => fields.filter((f) => !f.core), [fields]);
  // Hideable columns (order_id is pinned identity → always visible).
  const hideableKeys = useMemo(
    () => [
      "order_date",
      "total_amount",
      ...(showSource ? [PRODUCTS_KEY] : []),
      ...customCols.map((c) => c.key),
      ...(showSource ? [ORDER_SOURCE_COLUMN_KEY, SYNCED_AT_KEY] : []),
      ...BOOKKEEPING_KEYS,
    ],
    [customCols, showSource],
  );
  const defaultHidden = useMemo(
    () => [
      ...(showSource ? [SYNCED_AT_KEY] : []),
      // The Salla feed's extra fields start hidden, bar the few most used.
      ...customCols.map((c) => c.key).filter((k) => FEED_FIELDS_HIDDEN_BY_DEFAULT.includes(k)),
      ...BOOKKEEPING_KEYS,
    ],
    [customCols, showSource],
  );
  /**
   * Still HIDDEN-key semantics — a field added in Order fields is not in the
   * stored set, so it appears for everyone until they hide it — but the store
   * moved (2026-10) from this browser's localStorage to the user's account,
   * per brand, like the remembered filters. Old localStorage values are NOT
   * migrated: a viewer re-hides once.
   */
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.STORE_ORDERS,
    hideable: hideableKeys,
    defaults: hideableKeys,
    defaultHidden,
    initial: columnPref,
  });

  // EVERY column sorts server-side, through the URL (2026-12-07): the query
  // orders the whole filtered result, so page 1 is the top of all of it. No
  // column carries a `sortValue` — DataTable would re-sort the page by it, and
  // the server's order is the one order.
  const [openOrder, setOpenOrder] = useState<StoreOrderRow | null>(null);
  // The panel's arrows walk the list as filtered and sorted. Past the page's
  // edge they load the next page and open its first (or last) order.
  const [turning, setTurning] = useState<{ page: number; open: "first" | "last" } | null>(null);
  const at = openOrder ? rows.findIndex((r) => r.id === openOrder.id) : -1;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const step = (by: 1 | -1) => {
    const next = rows[at + by];
    if (next) return setOpenOrder(next);
    setTurning({ page: page + by, open: by === 1 ? "first" : "last" });
    goToPage(page + by);
  };
  useEffect(() => {
    if (!turning || navigating) return;
    const landed = page === turning.page ? (turning.open === "first" ? rows[0] : rows[rows.length - 1]) : undefined;
    if (landed) setOpenOrder(landed);
    setTurning(null);
  }, [turning, navigating, page, rows]);

  const columns: DataColumn<StoreOrderRow>[] = useMemo(() => {
    const cols: DataColumn<StoreOrderRow>[] = [
      {
        key: "order_id",
        label: "Order ID",
        pinned: true,
        sortable: true,
        render: (r) => (
          // Short in practice, unbounded by type — and this cell is pinned.
          // It is also the KEYBOARD way into the panel the row click opens (a
          // row isn't focusable).
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpenOrder(r);
            }}
            id={orderButtonId(r.id)}
            className="block max-w-[12rem] truncate rounded-sm font-mono text-xs underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:max-w-none"
            aria-label={`Order ${r.orderId}: show details`}
          >
            {r.orderId}
          </button>
        ),
        csv: (r) => r.orderId,
        total: () => (
          <span className="text-ink-2">
            {int(total)} order{total === 1 ? "" : "s"}
          </span>
        ),
      },
      {
        key: "order_date",
        label: "Date",
        sortable: true,
        // The Riyadh time it was placed, muted after the day; a file-only order has none.
        render: (r) => (
          <span className="whitespace-nowrap tabular-nums">
            {isoDate(r.orderDate)}
            {r.orderTime && <span className="ml-1.5 text-ink-2">{r.orderTime}</span>}
          </span>
        ),
        defaultSortDir: "desc",
      },
      {
        key: "total_amount",
        label: "Total (SAR)",
        align: "right",
        sortable: true,
        render: (r) => <span className="tabular-nums">{sarBare(r.totalAmount)}</span>,
        defaultSortDir: "desc",
        total: () => (
          <span className="tabular-nums font-semibold">{sarBare(sumTotal)}</span>
        ),
      },
      // Only a Salla-linked brand has lines to show (uploads carry none).
      ...(showSource
        ? [
            {
              key: PRODUCTS_KEY,
              label: "Products",
              // By the first product, the one the cell shows.
              sortable: true,
              defaultSortDir: "asc",
              render: (r: StoreOrderRow) => {
                const p = productsSummary(itemsByOrder[r.id]);
                if (!p) return "—";
                return (
                  <span className="flex max-w-[16rem] items-baseline gap-1.5">
                    <span dir="auto" className="truncate" title={p.first}>
                      {p.first}
                    </span>
                    {p.more > 0 && (
                      <span className="shrink-0 tabular-nums text-ink-2">+{p.more}</span>
                    )}
                  </span>
                );
              },
            } satisfies DataColumn<StoreOrderRow>,
          ]
        : []),
      ...customCols.map((f): DataColumn<StoreOrderRow> => {
        const get = (r: StoreOrderRow) => r.attributes[f.key];
        if (f.type === "number") {
          return {
            key: f.key,
            label: f.label,
            align: "right",
            sortable: true,
            render: (r) => {
              const v = get(r);
              return v === undefined || v === null ? (
                "—"
              ) : (
                <span className="tabular-nums">{num(Number(v))}</span>
              );
            },
          };
        }
        if (f.type === "date") {
          return {
            key: f.key,
            label: f.label,
            sortable: true,
            render: (r) => {
              const v = get(r);
              return v ? <span className="tabular-nums">{isoDate(String(v))}</span> : "—";
            },
          };
        }
        if (f.key === ORDER_STATUS_FIELD_KEY) {
          // The Salla feed's status slug: Cancelled / Returned carry a tone,
          // every other status is plain text.
          return {
            key: f.key,
            label: f.label,
            sortable: true,
            defaultSortDir: "asc",
            render: (r) => {
              const v = get(r);
              if (v === undefined || v === null || v === "") return "—";
              const label = orderStatusLabel(String(v));
              return <Chip tone={orderStatusTone(String(v))}>{label}</Chip>;
            },
          };
        }
        return {
          key: f.key,
          label: f.label,
          sortable: true,
          defaultSortDir: "asc",
          render: (r) => {
            const v = get(r);
            if (v === undefined || v === null || v === "") return "—";
            const s = String(v);
            return (
              <span className="block max-w-[16rem] truncate" title={s}>
                {s}
              </span>
            );
          },
        };
      }),
    ];
    if (showSource) {
      // Salla = the feed holds the order; Upload = it came from a file only.
      cols.push({
        key: ORDER_SOURCE_COLUMN_KEY,
        label: "Source",
        sortable: true,
        defaultSortDir: "asc",
        render: (r) => orderSourceLabel(r.fromFeed),
      });
      cols.push({
        key: SYNCED_AT_KEY,
        label: "Synced at",
        sortable: true,
        render: (r) => <Stamp iso={r.connectorUpdatedAt} />,
      });
    }
    // Row bookkeeping the query already carries — offered, collapsed.
    cols.push(
      {
        key: UPLOAD_FILE_KEY,
        label: "Upload file",
        sortable: true,
        defaultSortDir: "asc",
        render: (r) =>
          r.uploadFileName === null ? (
            "—"
          ) : (
            <span className="block max-w-[16rem] truncate" title={r.uploadFileName}>
              {r.uploadFileName}
            </span>
          ),
      },
      {
        key: CREATED_AT_KEY,
        label: "Created at",
        sortable: true,
        render: (r) => <Stamp iso={r.createdAt} />,
      },
      {
        key: UPDATED_AT_KEY,
        label: "Updated at",
        sortable: true,
        render: (r) => <Stamp iso={r.updatedAt} />,
      },
    );
    return cols;
  }, [customCols, total, sumTotal, showSource, itemsByOrder]);

  const onSort = (key: string, d: "asc" | "desc") => {
    const next = new URLSearchParams(searchParams.toString());
    next.set("sort", key);
    next.set("dir", d);
    next.delete("page");
    startNav(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  };

  const goToPage = (p: number) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set("page", String(p));
    startNav(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  };

  return (
    <div className="space-y-3">
      <DataTable<StoreOrderRow>
        heading={<StoreHeading title={title} />}
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        sort={sort}
        dir={dir}
        {...cols.tableProps}
        onSort={onSort}
        onRowClick={(r) => setOpenOrder(r)}
        showTotals={rows.length > 0}
        minWidthClass="min-w-[720px]"
        empty={
          // The ONE EmptyState (R-059): first use offers the upload as the
          // house action button; otherwise the range or search hid them.
          firstUse ? (
            <EmptyState
              size="lg"
              icon={<ShoppingBag className="h-5 w-5" />}
              title="No orders yet"
              hint={
                canUpload
                  ? "Upload a Salla export to see orders."
                  : "Ask an admin to upload orders."
              }
              action={
                canUpload ? (
                  <Button asChild size="sm">
                    <Link href="/store/uploads/new">Upload orders</Link>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState size="lg" title="No orders match these filters." kind="filtered" />
          )
        }
      />

      <Pager page={page} total={total} pageSize={pageSize} onPage={(p) => goToPage(p)} />

      <OrderProductsSheet
        order={openOrder}
        items={openOrder ? (itemsByOrder[openOrder.id] ?? []) : []}
        onClose={() => {
          setOpenOrder(null);
          setTurning(null);
        }}
        onPrevious={at > 0 || (at === 0 && page > 1) ? () => step(-1) : undefined}
        onNext={at >= 0 && (at < rows.length - 1 || page < lastPage) ? () => step(1) : undefined}
        turning={turning !== null}
        buttonId={orderButtonId}
      />
    </div>
  );
}

/** The page header's CSV: the list as filtered and sorted, every page of it. */
export function StoreOrdersExport() {
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  async function run() {
    setPending(true);
    try {
      const res = await safeAction(() =>
        // Every URL param; the server resolves them (and anything remembered)
        // exactly as the page did.
        exportStoreOrders(Object.fromEntries(searchParams.entries())),
      );
      if (!res.ok || !("csv" in res) || !res.csv) {
        toastActionFailure(res, "Export failed");
        return;
      }
      downloadCsv(`store-orders-${todayStamp()}.csv`, res.csv);
      toast.success(res.truncated ? "Exported (capped at 10,000 rows)" : "Exported");
    } finally {
      setPending(false);
    }
  }
  return (
    <Button type="button" variant="outline" size="sm" onClick={run} disabled={pending}>
      <Download className="h-3.5 w-3.5" />
      {pending ? "Exporting…" : "CSV"}
    </Button>
  );
}
