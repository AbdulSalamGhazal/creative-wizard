"use server";

import { requirePermission } from "@/lib/auth";
import { storeOrdersForExport, listStoreFields } from "@/db/queries/store";
import { storeConnectionStatus } from "@/db/queries/store-connector";
import { ORDER_SOURCE_COLUMN_KEY, orderSourceLabel } from "@/store/order-status";
import { storeOrdersExportParamsSchema as exportParamsSchema } from "@/validators/store";
import { resolveStoreOrderFilters } from "@/lib/store-order-filters";
import { rowsToCsv, type CsvColumn } from "@/lib/csv-export";
import type { StoreOrderRow } from "@/db/queries/store";
import { actionError } from "@/lib/action-error";
import { resolvePreferredRange } from "@/db/queries/user-prefs";
import { defaultDateRange } from "@/lib/date-presets";

/**
 * Build the CSV for the currently-filtered orders (capped at 10k rows). Runs on
 * the server so we never ship the whole table to the client. Columns = core +
 * every custom field (not just show-in-table ones — an export should be full).
 *
 * The range resolves EXACTLY as the page's (URL → the user's saved range →
 * last 7 days), server-side. The button sends the raw URL params, which are
 * absent on a paramless visit — and a missing bound read as unbounded, so the
 * file held every order ever while the page said "Last 7 days" (W1-5).
 */
export async function exportStoreOrders(
  input: unknown,
): Promise<{ ok: boolean; csv?: string; truncated?: boolean; error?: string }> {
  try {
    await requirePermission("open.orders"); // brand scoping happens in the queries
    // The page's own resolution (URL → remembered → none): a remembered
    // filter the button's params don't carry still narrows the file.
    const params = exportParamsSchema.parse(input ?? {});
    const { f } = await resolveStoreOrderFilters((k) => params[k]);
    const range = await resolvePreferredRange(f.from, f.to, defaultDateRange());
    const [fields, { rows, truncated }, connection] = await Promise.all([
      listStoreFields(),
      // Every filter the page applies — the tab, the search, the dialog's
      // lists — so the file is exactly the listing (W1-5's rule, extended).
      storeOrdersForExport({
        from: range.from,
        to: range.to,
        q: f.q,
        sort: f.sort,
        dir: f.dir,
        stage: f.stage,
        payments: f.payments,
        paymentTypes: f.paymentTypes,
        utmSources: f.utmSources,
        channels: f.channels,
        skus: f.skus,
        coupons: f.coupons,
        offers: f.offers,
        countries: f.countries,
      }),
      storeConnectionStatus(),
    ]);

    const custom = fields.filter((fl) => !fl.core);
    const columns: CsvColumn<StoreOrderRow>[] = [
      { key: "order_id", label: "Order ID", value: (r) => r.orderId },
      { key: "order_date", label: "Order date", value: (r) => r.orderDate },
      { key: "total_amount", label: "Total (SAR)", value: (r) => r.totalAmount },
      ...custom.map((fl) => ({
        key: fl.key,
        label: fl.label,
        value: (r: StoreOrderRow) => {
          const v = r.attributes[fl.key];
          return v === undefined || v === null ? "" : String(v);
        },
      })),
      // Same rule as the table: only a brand linked to Salla has the column.
      ...(connection
        ? [
            {
              key: ORDER_SOURCE_COLUMN_KEY,
              label: "Source",
              value: (r: StoreOrderRow) => orderSourceLabel(r.fromFeed),
            },
            {
              key: "_synced_at",
              label: "Synced at",
              value: (r: StoreOrderRow) => r.connectorUpdatedAt ?? "",
            },
          ]
        : []),
      { key: "_upload_file", label: "Upload file", value: (r) => r.uploadFileName ?? "" },
      { key: "_created_at", label: "Created at", value: (r) => r.createdAt },
      { key: "_updated_at", label: "Updated at", value: (r) => r.updatedAt },
    ];

    return { ok: true, csv: rowsToCsv(rows, columns), truncated };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_export") };
  }
}
