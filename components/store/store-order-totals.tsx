"use client";

import { Coins, PackageCheck, Receipt, ShoppingBag } from "lucide-react";
import { MetricCard } from "@/components/overview/metric-card";
import { int, pct1, sar, sar0 } from "@/lib/format";
import { aov, deliveryRate } from "@/lib/store-insights";
import type { OrderStage } from "@/store/order-status";

/**
 * Orders' totals, over what the list shows (every page of it). The delivery
 * rate needs every status, so an open status tab doesn't narrow it.
 */
export function StoreOrderTotals({
  orders,
  revenue,
  stage,
  counts,
}: {
  orders: number;
  revenue: number;
  stage: OrderStage | null;
  counts: Record<OrderStage, number>;
}) {
  const empty = orders === 0;
  const average = aov(revenue, orders);
  return (
    <div className="grid grid-cols-2 gap-3 @3xl/main:grid-cols-4">
      <MetricCard label="Orders" value={int(orders)} icon={ShoppingBag} hideBreakdown />
      <MetricCard
        label="Revenue"
        value={sar0(revenue)}
        valueTitle={sar(revenue)}
        explain={{ k: "store.revenue" }}
        icon={Coins}
        hideBreakdown
      />
      <MetricCard
        label="Average order"
        value={empty ? "—" : sar0(average)}
        explain={{
          k: "store.averageOrder",
          steps: empty
            ? undefined
            : [
                { label: "Revenue", value: sar0(revenue) },
                { label: "Orders", value: int(orders) },
              ],
        }}
        icon={Receipt}
        hideBreakdown
      />
      <MetricCard
        label="Delivery rate"
        value={pct1(
          deliveryRate({
            delivered: counts.delivered,
            lost: counts.cancelled + counts.refunded,
            onTheWay: counts.on_the_way,
          }),
        )}
        explain={{
          k: "store.deliveryRate",
          steps: empty
            ? undefined
            : [
                { label: "Delivered", value: int(counts.delivered) },
                { label: "Cancelled", value: int(counts.cancelled) },
                { label: "Returned", value: int(counts.refunded) },
                { label: "On the way", value: int(counts.on_the_way) },
              ],
        }}
        icon={PackageCheck}
        hideBreakdown
        caption={stage ? "Across every status" : undefined}
      />
    </div>
  );
}
