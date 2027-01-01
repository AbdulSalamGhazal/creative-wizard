"use client";

import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { useTableSort } from "@/components/ui/use-table-sort";
import { int, sar } from "@/lib/format";
import { CARD_TITLE } from "@/components/budget/budget-shared";
import { monthLabel } from "@/lib/budget";
import {
  COST_STATUSES,
  costFigures,
  costPaid,
  costSpan,
  costStatus,
  costTotal,
  costTotals,
  exact,
  costUsd,
  type CostMonthRow,
} from "@/lib/budget-costs";
import { TABLE_KEYS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import type { ExtraCostRow } from "@/db/queries/budget-costs";
import {
  CostPaidFrom,
  CostPlatforms,
  CostStatusChip,
  STATUS_LABEL,
  costMoney,
  paidFromText,
  spanText,
  whereText,
} from "@/components/budget/extra-cost-words";

const DASH = <span className="text-ink-3">—</span>;

/** Paid − planned. Plain ink: the direction colours mean pace, and this is a price. */
function Signed({ value, fmt }: { value: number; fmt: (usd: number) => string }) {
  if (value === 0) return DASH;
  return (
    <span className="tabular-nums text-ink">
      {value > 0 ? "+" : "−"}
      {fmt(Math.abs(value))}
    </span>
  );
}

function Heading({
  title,
  count,
  viewSwitch,
}: {
  title: string;
  count: number;
  viewSwitch: React.ReactNode;
}) {
  return (
    <>
      <h2 className={CARD_TITLE}>{title}</h2>
      <span className="text-xs tabular-nums text-ink-2">{int(count)}</span>
      <div className="ml-auto">{viewSwitch}</div>
    </>
  );
}

/** Every cost, one row each. */
export function CostsTable({
  rows,
  today,
  rate,
  fmt,
  money,
  onEdit,
  menu,
  viewSwitch,
}: {
  rows: ExtraCostRow[];
  today: string;
  rate: number;
  fmt: (usd: number) => string;
  money: (usd: number) => number;
  onEdit?: (cost: ExtraCostRow) => void;
  menu?: (cost: ExtraCostRow) => React.ReactNode;
  /** Costs · By month, drawn in the table's heading. */
  viewSwitch: React.ReactNode;
}) {
  const live = (c: ExtraCostRow) => c.cancelledAt === null;
  const planned = (c: ExtraCostRow) => costUsd(c, costTotal(c), rate);
  /** Null while nothing says it was paid: a deal still ahead, or a cancelled one. */
  const paid = (c: ExtraCostRow) =>
    !live(c) || (c.paid === null && costStatus(c, today) === "upcoming")
      ? null
      : costUsd(c, costPaid(c), rate);
  const sum = (pick: (c: ExtraCostRow) => number | null) =>
    exact(rows.filter(live).reduce((s, c) => s + (pick(c) ?? 0), 0));
  const text = (value: string | null) =>
    value ? (
      <span className="block max-w-[16rem] truncate" dir="auto" title={value}>
        {value}
      </span>
    ) : (
      DASH
    );

  const columns: DataColumn<ExtraCostRow>[] = [
    {
      key: "name",
      label: "Cost",
      pinned: true,
      sortable: true,
      defaultSortDir: "asc",
      sortValue: (c) => c.name.toLowerCase(),
      csv: (c) => c.name,
      render: (c) => (
        <span
          className={cn(
            "block max-w-[9rem] truncate font-medium text-ink sm:max-w-[16rem]",
            !live(c) && "text-ink-2 line-through",
          )}
          dir="auto"
          title={c.name}
        >
          {c.name}
        </span>
      ),
      total: () => <span className="text-ink-2">Total</span>,
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (c) => COST_STATUSES.indexOf(costStatus(c, today)),
      csv: (c) => STATUS_LABEL[costStatus(c, today)],
      render: (c) => <CostStatusChip cost={c} today={today} />,
    },
    {
      key: "days",
      label: "Days",
      sortable: true,
      sortValue: (c) => costSpan(c)?.first ?? null,
      csvColumns: [
        { label: "First day", value: (c) => costSpan(c)?.first ?? null },
        { label: "Last day", value: (c) => costSpan(c)?.last ?? null },
        { label: "Number of days", value: (c) => c.days.length },
      ],
      render: (c) => <span className="whitespace-nowrap tabular-nums">{spanText(c)}</span>,
    },
    {
      key: "platforms",
      label: "Platform",
      sortable: true,
      sortValue: whereText,
      csv: whereText,
      render: (c) => <CostPlatforms cost={c} />,
    },
    {
      key: "funding",
      label: "Paid from",
      sortable: true,
      sortValue: paidFromText,
      csv: paidFromText,
      render: (c) => <CostPaidFrom cost={c} />,
    },
    {
      key: "planned",
      label: "Planned",
      align: "right",
      sortable: true,
      sortValue: planned,
      csv: (c) => money(planned(c)),
      render: (c) => (
        <span className={cn("tabular-nums", !live(c) && "text-ink-2 line-through")}>{fmt(planned(c))}</span>
      ),
      total: () => <span className="tabular-nums">{fmt(sum(planned))}</span>,
    },
    {
      key: "paid",
      label: "Paid",
      align: "right",
      sortable: true,
      sortValue: paid,
      csv: (c) => {
        const value = paid(c);
        return value === null ? null : money(value);
      },
      render: (c) => {
        const value = paid(c);
        if (value === null) return DASH;
        return (
          <span
            className={cn("tabular-nums", c.paid === null && "text-ink-2")}
            title={c.paid === null ? "As planned" : undefined}
          >
            {fmt(value)}
          </span>
        );
      },
      total: () => <span className="tabular-nums">{fmt(sum(paid))}</span>,
    },
    {
      key: "difference",
      label: "Difference",
      align: "right",
      sortable: true,
      sortValue: (c) => costFigures(c, today, rate).difference,
      csv: (c) => money(costFigures(c, today, rate).difference),
      render: (c) => <Signed value={costFigures(c, today, rate).difference} fmt={fmt} />,
      total: () => <Signed value={costTotals(rows, today, rate).difference} fmt={fmt} />,
    },
    {
      key: "agreed",
      label: "Agreed amount",
      align: "right",
      csvColumns: [
        { label: "Agreed amount", value: (c) => costTotal(c) },
        { label: "Agreed currency", value: (c) => c.currency },
      ],
      render: (c) => <span className="tabular-nums">{costMoney(c, costTotal(c))}</span>,
    },
    {
      key: "revenue",
      label: "Adds to revenue target",
      align: "right",
      sortable: true,
      sortValue: (c) => c.revenueSar,
      csv: (c) => c.revenueSar,
      render: (c) => (c.revenueSar > 0 ? <span className="tabular-nums">{sar(c.revenueSar)}</span> : DASH),
    },
    { key: "note", label: "Note", csv: (c) => c.note, render: (c) => text(c.note) },
    {
      key: "createdBy",
      label: "Added by",
      sortable: true,
      sortValue: (c) => c.createdBy,
      csv: (c) => c.createdBy,
      render: (c) => text(c.createdBy),
    },
    {
      key: "createdAt",
      label: "Added",
      sortable: true,
      sortValue: (c) => c.createdAt,
      csv: (c) => c.createdAt.slice(0, 10),
      render: (c) => <span className="tabular-nums">{c.createdAt.slice(0, 10)}</span>,
    },
  ];
  if (menu) {
    columns.push({
      key: "actions",
      label: "Actions",
      align: "right",
      lockedVisible: true,
      csvColumns: [],
      // The menu's own clicks must not reach the row, which opens the form.
      render: (c) => <span onClick={(e) => e.stopPropagation()}>{menu(c)}</span>,
    });
  }
  const sorting = useTableSort("days", "desc");
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.BUDGET_COSTS,
    hideable: columns.filter((c) => !c.pinned && !c.lockedVisible).map((c) => c.key),
    defaults: columns.filter((c) => !c.pinned).map((c) => c.key),
    defaultHidden: ["agreed", "revenue", "note", "createdBy", "createdAt"],
  });
  return (
    <DataTable<ExtraCostRow>
      heading={<Heading title="Costs" count={rows.length} viewSwitch={viewSwitch} />}
      columns={columns}
      {...cols.tableProps}
      rows={rows}
      rowKey={(c) => c.id}
      {...sorting}
      showTotals
      onRowClick={onEdit ? (c) => live(c) && onEdit(c) : undefined}
      rowClassName={(c) => (onEdit && live(c) ? "cursor-pointer" : "")}
      minWidthClass="min-w-[860px]"
      csvFileName="extra-costs"
      pageSize={50}
      empty={<EmptyState title="No costs match these filters." size="sm" />}
    />
  );
}

/** What each month planned and paid. */
export function MonthsTable({
  rows,
  fmt,
  money,
  viewSwitch,
}: {
  rows: CostMonthRow[];
  fmt: (usd: number) => string;
  money: (usd: number) => number;
  viewSwitch: React.ReactNode;
}) {
  const amount = (
    key: "planned" | "spent" | "toCome" | "onTop" | "fromPlan",
    label: string,
  ): DataColumn<CostMonthRow> => ({
    key,
    label,
    align: "right",
    sortable: true,
    sortValue: (r) => r[key],
    csv: (r) => money(r[key]),
    render: (r) => (r[key] > 0 ? <span className="tabular-nums">{fmt(r[key])}</span> : DASH),
    total: () => (
      <span className="tabular-nums">{fmt(exact(rows.reduce((s, r) => s + r[key], 0)))}</span>
    ),
  });
  const columns: DataColumn<CostMonthRow>[] = [
    {
      key: "month",
      label: "Month",
      pinned: true,
      sortable: true,
      sortValue: (r) => r.month,
      csv: (r) => r.month,
      href: (r) => `/budget/plan?month=${r.month}`,
      render: (r) => <span className="whitespace-nowrap">{monthLabel(r.month)}</span>,
      total: () => <span className="text-ink-2">Total</span>,
    },
    {
      key: "count",
      label: "Costs",
      align: "right",
      sortable: true,
      sortValue: (r) => r.count,
      csv: (r) => r.count,
      render: (r) => <span className="tabular-nums">{r.count}</span>,
    },
    amount("planned", "Planned"),
    amount("onTop", "On top of the plan"),
    amount("fromPlan", "Taken from the plan"),
    amount("spent", "Spent so far"),
    amount("toCome", "Still to come"),
    {
      key: "difference",
      label: "Difference",
      align: "right",
      sortable: true,
      sortValue: (r) => r.difference,
      csv: (r) => money(r.difference),
      render: (r) => <Signed value={r.difference} fmt={fmt} />,
      total: () => <Signed value={exact(rows.reduce((s, r) => s + r.difference, 0))} fmt={fmt} />,
    },
  ];
  const sorting = useTableSort("month", "desc");
  const keys = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.BUDGET_COST_MONTHS, hideable: keys, defaults: keys });
  return (
    <DataTable<CostMonthRow>
      heading={<Heading title="By month" count={rows.length} viewSwitch={viewSwitch} />}
      columns={columns}
      {...cols.tableProps}
      rows={rows}
      rowKey={(r) => r.month}
      {...sorting}
      showTotals
      minWidthClass="min-w-[760px]"
      csvFileName="extra-costs-by-month"
      empty={<EmptyState title="No costs match these filters." size="sm" />}
    />
  );
}
