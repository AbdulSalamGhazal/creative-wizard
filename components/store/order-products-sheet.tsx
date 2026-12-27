"use client";

import { cn } from "@/lib/utils";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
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
import { int, isoDate, sar, sarBare } from "@/lib/format";
import type { CustomerOrder, StoreOrderItem, StoreOrderRow } from "@/db/queries/store";
import {
  ORDER_STATUS_FIELD_KEY,
  orderSourceLabel,
  orderStatusLabel,
  orderStatusTone,
} from "@/store/order-status";

const SECTION_TITLE = "mb-2 text-xs font-bold text-ink-2";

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
 * regular total struck through under it (incl. VAT, like the line). An
 * uploaded order carries no lines and says so.
 */
export function OrderProductsSheet({
  order,
  items,
  onClose,
  onPrevious,
  onNext,
  turning = false,
  buttonId,
}: {
  order: StoreOrderRow | null;
  items: StoreOrderItem[];
  onClose: () => void;
  /** The orders above and below in the list; absent at its ends. */
  onPrevious?: () => void;
  onNext?: () => void;
  /** The next page of the list is loading. */
  turning?: boolean;
  /** The id of an order's own button in the list: focus lands there on close. */
  buttonId: (rowId: string) => string;
}) {
  const status = order?.attributes[ORDER_STATUS_FIELD_KEY];
  const statusSlug = typeof status === "string" && status !== "" ? status : null;
  const linesKnown = items.every((l) => l.lineTotal !== null);
  const linesSum = items.reduce((a, l) => a + (l.lineTotal ?? 0), 0);
  const other = order && linesKnown ? Math.round((order.totalAmount - linesSum) * 100) / 100 : 0;
  const profit = orderProfit(items);
  // The order last shown, which the arrows may have moved on from the one clicked.
  const lastOpen = useRef<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const openId = order?.id;
  useEffect(() => {
    if (!openId) return;
    lastOpen.current = openId;
    panel.current?.scrollTo({ top: 0 });
  }, [openId]);

  return (
    <Sheet open={order !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        ref={panel}
        side="right"
        // The panel, not its first arrow: a ring round a dimmed control reads as a fault.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          panel.current?.focus();
        }}
        className="w-[min(32rem,100vw)] gap-0 overflow-y-auto sm:max-w-none"
        onCloseAutoFocus={(e) => {
          const el = lastOpen.current && document.getElementById(buttonId(lastOpen.current));
          if (!el) return;
          e.preventDefault();
          el.focus();
        }}
      >
        {order && (
          <>
            <div className="absolute right-12 top-3 flex">
              <StepButton label="Previous order" onClick={onPrevious} busy={turning}>
                <ChevronUp className="size-4" aria-hidden />
              </StepButton>
              <StepButton label="Next order" onClick={onNext} busy={turning}>
                <ChevronDown className="size-4" aria-hidden />
              </StepButton>
            </div>
            <SheetHeader className="gap-1 px-5 pb-3 pt-5 pr-32" aria-live="polite" aria-busy={turning}>
              <div className="flex flex-wrap items-center gap-2">
                <SheetTitle className="text-xl font-bold tracking-tight tabular-nums">
                  Order {order.orderId}
                </SheetTitle>
                {statusSlug && <Chip tone={orderStatusTone(statusSlug)}>{orderStatusLabel(statusSlug)}</Chip>}
              </div>
              <SheetDescription className="text-xs tabular-nums">
                {isoDate(order.orderDate)}
                {order.orderTime && ` ${order.orderTime}`} · {orderSourceLabel(order.fromFeed)}
              </SheetDescription>
            </SheetHeader>

            <section className="px-5 pb-4 text-sm">
              <h3 className={SECTION_TITLE}>Products</h3>
              {items.length === 0 ? (
                <p className="text-ink-2">
                  {order.fromFeed
                    ? "Salla sent no products for this order."
                    : "Uploaded orders don’t carry their products."}
                </p>
              ) : (
                <>
                  <table className="w-full tabular-nums">
                    <thead className="sr-only">
                      <tr>
                        <th>Product and quantity</th>
                        <th>Total (SAR)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((l, i) => (
                        <tr key={i} className="align-top">
                          <td className="pb-2.5 pr-3">
                            <div dir="auto" className="break-words text-left font-semibold text-ink">
                              {l.name ?? l.sku ?? "—"}
                            </div>
                            <div className="break-words text-xs text-ink-2">
                              {l.sku && l.name && `${l.sku} · `}×{l.quantity}
                            </div>
                          </td>
                          <td className="whitespace-nowrap pb-2.5 text-right font-semibold">
                            {l.lineTotal === null ? "—" : sarBare(l.lineTotal)}
                            <RegularPrice line={l} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-line">
                      {other !== 0 && (
                        <tr className="text-ink-2">
                          <td className="pt-3">Shipping, fees and discounts</td>
                          <td className="pt-3 text-right">{sarBare(other)}</td>
                        </tr>
                      )}
                      <tr className="align-baseline font-bold text-ink">
                        <td className={other !== 0 ? "pt-1.5" : "pt-3"}>Total paid</td>
                        <td className={cn("text-right text-base", other !== 0 ? "pt-1.5" : "pt-3")}>
                          {sar(order.totalAmount)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                  <ProfitLines profit={profit} />
                </>
              )}
            </section>
            <OrderFacts order={order} />
            <CustomerOrders key={order.id} order={order} onLeave={onClose} />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** One arrow of the panel. `aria-disabled` at the list's end, so focus stays on it. */
function StepButton({
  label,
  onClick,
  busy,
  children,
}: {
  label: string;
  onClick?: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const off = busy || !onClick;
  return (
    <button
      type="button"
      aria-label={label}
      title={onClick ? label : `No ${label.toLowerCase()} in this list`}
      aria-disabled={off}
      onClick={off ? undefined : onClick}
      className="inline-flex size-8 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent"
    >
      {children}
    </button>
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
  const facts: Array<[string, ReactNode]> = [
    ["Customer", text("customer_name")],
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
    ["Payment", text("payment_method")],
    ["COD or prepaid", text("payment_type")],
    ["Coupon", text("coupon_code")],
    ["Shipping", text("shipping_company")],
    ["Tracking", text("tracking_number")],
    ["Delivered", delivered && isoDate(delivered)],
    ["UTM source", text(STORE_SOURCE_FIELD_KEY)],
    ["Channel", text(STORE_CHANNEL_FIELD_KEY)],
  ];
  const shown = facts.filter(([, v]) => v !== null && v !== "");
  if (shown.length === 0) return null;
  return (
    <section className="border-t border-line px-5 py-4 text-sm">
      <h3 className={SECTION_TITLE}>Customer and delivery</h3>
      <dl className="space-y-1.5">
        {shown.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3">
            <dt className="text-ink-2">{label}</dt>
            <dd dir="auto" className="min-w-0 break-words text-left tabular-nums text-ink">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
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
    <section className="border-t border-line px-5 py-4 text-sm" aria-busy={state.at === "loading"}>
      <h3 className={SECTION_TITLE}>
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
          <ul className="space-y-2 tabular-nums">
            {state.orders.map((o) => (
              <li
                key={o.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-surface-2 px-3 py-2"
              >
                <span className="min-w-0">
                  <Link
                    prefetch="intent"
                    href={`/store/orders?q=${encodeURIComponent(o.orderId)}&from=${o.orderDate}&to=${o.orderDate}`}
                    onClick={onLeave}
                    className="block truncate font-semibold text-ink underline-offset-2 hover:underline"
                  >
                    {o.orderId}
                  </Link>
                  <span className="block text-xs text-ink-2">{isoDate(o.orderDate)}</span>
                </span>
                <span className="ml-auto flex items-center gap-3">
                  {o.status && (
                    <Chip tone={orderStatusTone(o.status)}>{orderStatusLabel(o.status)}</Chip>
                  )}
                  <span className="font-semibold">{sar(o.totalAmount)}</span>
                </span>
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
    <div className="text-xs font-normal text-ink-2">
      <span className="sr-only">Regular price </span>
      <s>{sarBare(regular)}</s>
    </div>
  );
}

function ProfitLines({ profit }: { profit: OrderProfit }) {
  if (profit.costed === 0) {
    return (
      <p className="mt-3 rounded-md bg-surface-2 px-3 py-2.5 text-ink-2">
        <Link href="/store/products" className="text-brand underline-offset-2 hover:underline">
          Add product costs
        </Link>{" "}
        to see this order&rsquo;s profit.
      </p>
    );
  }
  return (
    <dl className="mt-3 grid grid-cols-2 gap-3 rounded-md bg-pos/10 px-3.5 py-3 tabular-nums">
      <div className="min-w-0">
        <dt className="text-xs text-ink-2">
          Product cost
          {profit.costed < profit.lines && ` (${profit.costed} of ${profit.lines} products)`}
        </dt>
        <dd className="mt-0.5 text-base font-bold text-ink">{sar(profit.cost)}</dd>
      </div>
      <div className="min-w-0">
        <dt className="flex items-center gap-1 text-xs text-ink-2">
          Gross profit
          <InfoTip label="About gross profit">
            Product sales before VAT minus product cost. Shipping and COD fees are not included.
          </InfoTip>
        </dt>
        <dd className="mt-0.5 text-base font-bold text-ink">
          {profit.grossProfit === null ? (
            <Link href="/store/products" className="text-sm font-normal text-brand underline-offset-2 hover:underline">
              Add the missing costs
            </Link>
          ) : (
            sar(profit.grossProfit)
          )}
        </dd>
      </div>
    </dl>
  );
}
