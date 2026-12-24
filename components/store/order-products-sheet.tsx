"use client";

import { useEffect, useState, type ReactNode, type RefObject } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Chip } from "@/components/ui/chip";
import { InfoTip } from "@/components/ui/info-tip";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { loadCustomerOrders } from "@/app/actions/store-customer";
import { safeAction } from "@/lib/action-failure";
import Link from "@/components/nav/link";
import { orderProfit, type OrderProfit } from "@/store/order-profit";
import { regularLineTotal } from "@/store/sale-price";
import { STORE_SOURCE_FIELD_KEY } from "@/store/fields";
import { STORE_CHANNEL_FIELD_KEY } from "@/store/channels";
import { int, isoDate, sarBare } from "@/lib/format";
import type { CustomerOrder, StoreOrderItem, StoreOrderRow } from "@/db/queries/store";
import {
  ORDER_STATUS_FIELD_KEY,
  orderStatusLabel,
  orderStatusTone,
} from "@/store/order-status";

/** "Ultra 3 ×1" + how many more lines — the Orders table's Products cell. */
export function productsSummary(items: StoreOrderItem[] | undefined): {
  first: string;
  more: number;
} | null {
  const head = items?.[0];
  if (!items || !head) return null;
  return { first: `${head.name ?? head.sku ?? "Product"} ×${head.quantity}`, more: items.length - 1 };
}

/**
 * One order in full — the panel a row of the Orders table opens: its products
 * and money, who bought it, how it was paid and shipped, where it came from,
 * and the same customer's other orders (1.12, 1.13). Lines as
 * the Salla feed last sent them (incl. VAT, SAR); what the lines don't cover
 * (shipping, COD fee, discounts) is the difference to the total paid, shown
 * only when there is one. A line sold below its regular price shows the
 * regular total struck through above it (incl. VAT, like the line). An
 * uploaded order carries no lines and says so.
 */
export function OrderProductsSheet({
  order,
  items,
  onClose,
  returnFocus,
}: {
  order: StoreOrderRow | null;
  items: StoreOrderItem[];
  onClose: () => void;
  /** Where focus goes on close (the control that opened it); else Radix's default. */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const status = order?.attributes[ORDER_STATUS_FIELD_KEY];
  const statusSlug = typeof status === "string" && status !== "" ? status : null;
  const linesKnown = items.every((l) => l.lineTotal !== null);
  const linesSum = items.reduce((a, l) => a + (l.lineTotal ?? 0), 0);
  const other = order && linesKnown ? Math.round((order.totalAmount - linesSum) * 100) / 100 : 0;
  const profit = orderProfit(items);

  return (
    <Sheet open={order !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-[min(32rem,100vw)] gap-0 overflow-y-auto sm:max-w-none"
        onCloseAutoFocus={(e) => {
          const el = returnFocus?.current;
          if (!el) return;
          e.preventDefault();
          el.focus();
          returnFocus.current = null;
        }}
      >
        {order && (
          <>
            <SheetHeader className="border-b border-line pr-12">
              <SheetTitle className="font-mono">Order {order.orderId}</SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-2 tabular-nums">
                <span>
                  {isoDate(order.orderDate)}
                  {order.orderTime && ` ${order.orderTime}`}
                </span>
                {statusSlug && <Chip tone={orderStatusTone(statusSlug)}>{orderStatusLabel(statusSlug)}</Chip>}
              </SheetDescription>
            </SheetHeader>

            <div className="px-4 py-3">
              {items.length === 0 ? (
                <p className="text-sm text-ink-2">
                  {order.fromFeed
                    ? "Salla sent no products for this order."
                    : "Uploaded orders don’t carry their products."}
                </p>
              ) : (
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="text-xs text-ink-2">
                      <th className="py-1 text-left font-normal">Product</th>
                      <th className="py-1 text-right font-normal">Qty</th>
                      <th className="py-1 pl-3 text-right font-normal">Total (SAR)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((l, i) => (
                      <tr key={i} className="border-t border-line align-top">
                        <td className="py-2 pr-3">
                          <div dir="auto" className="break-words">
                            {l.name ?? l.sku ?? "—"}
                          </div>
                          {l.sku && l.name && (
                            <div className="font-mono text-xs text-ink-2">{l.sku}</div>
                          )}
                        </td>
                        <td className="py-2 text-right">{l.quantity}</td>
                        <td className="py-2 text-right">
                          <RegularPrice line={l} />
                          {l.lineTotal === null ? "—" : sarBare(l.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {other !== 0 && (
                      <tr className="border-t border-line-2 text-ink-2">
                        <td className="py-2" colSpan={2}>
                          Shipping, fees and discounts
                        </td>
                        <td className="py-2 text-right">{sarBare(other)}</td>
                      </tr>
                    )}
                    <tr className={other !== 0 ? "" : "border-t border-line-2"}>
                      <td className="py-2 font-semibold" colSpan={2}>
                        Total paid
                      </td>
                      <td className="py-2 text-right font-semibold">{sarBare(order.totalAmount)}</td>
                    </tr>
                  </tfoot>
                </table>
              )}
              {items.length > 0 && <ProfitLines profit={profit} />}
            </div>
            <OrderFacts order={order} />
            <CustomerOrders key={order.id} order={order} onLeave={onClose} />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** What the order carries beyond its products; a fact it doesn't hold is left out. */
function OrderFacts({ order }: { order: StoreOrderRow }) {
  const text = (key: string): string | null => {
    const v = order.attributes[key];
    const s = v === undefined || v === null ? "" : String(v).trim();
    return s === "" ? null : s;
  };
  const phone = text("phone");
  const email = text("email");
  const delivered = text("delivered_date");
  const link = "text-brand underline-offset-2 hover:underline";
  const groups: Array<{ title: string; facts: Array<[string, ReactNode]> }> = [
    {
      title: "Customer",
      facts: [
        ["Name", text("customer_name")],
        [
          "Phone",
          phone && (
            <a href={`tel:${phone}`} className={link} dir="ltr">
              {phone}
            </a>
          ),
        ],
        [
          "Email",
          email && (
            <a href={`mailto:${email}`} className={link}>
              {email}
            </a>
          ),
        ],
        ["City", text("city")],
        ["Country", text("country")],
      ],
    },
    {
      title: "Payment",
      facts: [
        ["Method", text("payment_method")],
        ["COD or prepaid", text("payment_type")],
        ["Coupon", text("coupon_code")],
      ],
    },
    {
      title: "Shipping",
      facts: [
        ["Company", text("shipping_company")],
        ["Tracking", text("tracking_number")],
        ["Delivered", delivered && isoDate(delivered)],
      ],
    },
    {
      title: "Source",
      facts: [
        ["UTM source", text(STORE_SOURCE_FIELD_KEY)],
        ["Channel", text(STORE_CHANNEL_FIELD_KEY)],
      ],
    },
  ];
  const shown = groups
    .map((g) => ({ ...g, facts: g.facts.filter(([, v]) => v !== null && v !== "") }))
    .filter((g) => g.facts.length > 0);
  if (shown.length === 0) return null;
  return (
    <div className="grid gap-x-6 gap-y-4 border-t border-line px-4 py-3 text-sm sm:grid-cols-2">
      {shown.map((g) => (
        <section key={g.title} className="min-w-0">
          <h3 className="mb-1.5 font-medium text-ink">{g.title}</h3>
          <dl className="space-y-1">
            {g.facts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-2">{label}</dt>
                <dd dir="auto" className="min-w-0 break-words text-right tabular-nums">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

type CustomerOrdersState =
  | { at: "loading" }
  | { at: "failed"; error: string }
  | { at: "ready"; orders: CustomerOrder[]; total: number };

/** The same customer's other orders — asked for when the panel opens. */
function CustomerOrders({ order, onLeave }: { order: StoreOrderRow; onLeave: () => void }) {
  const [state, setState] = useState<CustomerOrdersState>({ at: "loading" });
  const [attempt, setAttempt] = useState(0);
  const known = ["phone", "salla_customer_id"].some((k) => Boolean(order.attributes[k]));

  useEffect(() => {
    if (!known) return;
    let live = true;
    setState({ at: "loading" });
    void safeAction(() => loadCustomerOrders(order.id)).then((res) => {
      if (!live) return;
      if (res.ok && "orders" in res) setState({ at: "ready", orders: res.orders, total: res.total });
      else setState({ at: "failed", error: ("error" in res && res.error) || "Couldn’t load them." });
    });
    return () => {
      live = false;
    };
  }, [order.id, known, attempt]);

  // Nothing says who placed it, so there is nothing to look for.
  if (!known) return null;
  return (
    <section className="border-t border-line px-4 py-3 text-sm" aria-busy={state.at === "loading"}>
      <h3 className="mb-1.5 font-medium text-ink">
        Customer&rsquo;s other orders
        {state.at === "ready" && state.total > 0 && (
          <span className="ml-1.5 font-normal tabular-nums text-ink-2">{int(state.total)}</span>
        )}
      </h3>
      {state.at === "loading" ? (
        <Skeleton className="h-12 w-full" />
      ) : state.at === "failed" ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-ink-2">
          {state.error}
          <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </p>
      ) : state.orders.length === 0 ? (
        <p className="text-ink-2">This is their only order.</p>
      ) : (
        <>
          <ul className="divide-y divide-line tabular-nums">
            {state.orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <Link
                  prefetch="intent"
                  href={`/store/orders?q=${encodeURIComponent(o.orderId)}&from=${o.orderDate}&to=${o.orderDate}`}
                  onClick={onLeave}
                  className="text-brand underline-offset-2 hover:underline"
                  title={`Order ${o.orderId}`}
                >
                  {isoDate(o.orderDate)}
                </Link>
                {o.status && (
                  <Chip tone={orderStatusTone(o.status)}>{orderStatusLabel(o.status)}</Chip>
                )}
                <span className="ml-auto">SAR {sarBare(o.totalAmount)}</span>
              </li>
            ))}
          </ul>
          {state.total > state.orders.length && (
            <p className="mt-1.5 text-xs text-ink-2">
              The latest {int(state.orders.length)} are listed.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** The regular line total, struck through — only for a line sold below it. */
function RegularPrice({ line }: { line: StoreOrderItem }) {
  const regular = regularLineTotal(line);
  if (regular === null) return null;
  return (
    <div className="text-xs text-ink-2">
      <span className="sr-only">Regular price </span>
      <s>{sarBare(regular)}</s>
      <span className="sr-only">, sold at </span>
    </div>
  );
}

function ProfitLines({ profit }: { profit: OrderProfit }) {
  if (profit.costed === 0) {
    return (
      <p className="mt-3 border-t border-line pt-3 text-sm text-ink-2">
        <Link href="/store/products" className="text-brand underline-offset-2 hover:underline">
          Add product costs
        </Link>{" "}
        to see this order&rsquo;s profit.
      </p>
    );
  }
  return (
    <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm tabular-nums">
      <div className="flex justify-between gap-3 text-ink-2">
        <dt>
          Product cost
          {profit.costed < profit.lines && (
            <span>
              {" "}
              ({profit.costed} of {profit.lines} products)
            </span>
          )}
        </dt>
        <dd>{sarBare(profit.cost)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="inline-flex items-center gap-1 font-semibold">
          Gross profit
          <InfoTip label="About gross profit">
            Product sales before VAT minus product cost. Shipping and COD fees are not included.
          </InfoTip>
        </dt>
        <dd className="font-semibold">
          {profit.grossProfit === null ? (
            <Link href="/store/products" className="font-normal text-brand underline-offset-2 hover:underline">
              Add the missing costs
            </Link>
          ) : (
            sarBare(profit.grossProfit)
          )}
        </dd>
      </div>
    </dl>
  );
}
