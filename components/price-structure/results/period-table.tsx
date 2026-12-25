"use client";

import { useMemo } from "react";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { PERIOD_BREAKDOWNS, periodLabel, periodStart, ROW_BREAKDOWN_LABEL, type PeriodBreakdown } from "@/lib/row-breakdown";
import { TABLE_KEYS } from "@/lib/table-columns";
import { sumDays, type PeriodSum, type ResultDay, type ResultsModel } from "@/price-structure/actual/results";
import { int0, money0, pct1 } from "@/price-structure/format";
import { PART_LABEL } from "../palette";
import { SectionCard } from "../section-card";
import { useViewPref } from "../view-prefs";
import { GapPts } from "./gap";

interface Row {
  key: string;
  s: PeriodSum;
}

const num = (v: string, muted = false) => <span className={muted ? "tabular-nums text-ink-2" : "tabular-nums"}>{v}</span>;

/** The range by day, week or month, newest first. Money and shares are the days that have their ads. */
export function PeriodTable({ model }: { model: ResultsModel }) {
  const [by, setBy] = useViewPref<PeriodBreakdown>("results.by", "week", PERIOD_BREAKDOWNS);
  const rows = useMemo<Row[]>(() => {
    const groups = new Map<string, ResultDay[]>();
    for (const d of model.days) {
      const k = periodStart(by, d.day);
      groups.set(k, [...(groups.get(k) ?? []), d]);
    }
    return [...groups].map(([key, days]) => ({ key, s: sumDays(days) })).reverse();
  }, [model.days, by]);
  const total = useMemo(() => sumDays(model.days), [model.days]);

  const columns = useMemo<DataColumn<Row>[]>(() => {
    const share = (s: PeriodSum, part: "cogs" | "adSpend" | "extraCosts" | "cml") =>
      s.complete && s.judged && s.judged.netRevenue > 0 ? s.judged[part] / s.judged.netRevenue : null;
    const planShare = (s: PeriodSum) => (s.plan && s.plan.netRevenue > 0 ? s.plan.cml / s.plan.netRevenue : null);
    const gap = (s: PeriodSum) => {
      const a = share(s, "cml");
      const p = planShare(s);
      return a === null || p === null ? null : a - p;
    };
    const col = (key: string, label: string, cell: (s: PeriodSum) => React.ReactNode, csv: (s: PeriodSum) => number | null): DataColumn<Row> => ({
      key,
      label,
      align: "right",
      render: (r) => cell(r.s),
      total: () => cell(total),
      csv: (r) => csv(r.s),
    });
    return [
      {
        key: "period",
        label: ROW_BREAKDOWN_LABEL[by],
        pinned: true,
        render: (r) => (
          <span className="block max-w-[11rem] truncate tabular-nums sm:max-w-none">
            {periodLabel(by, r.key)}
            {r.s.partial && (
              <span className="text-warn" title={r.s.judged ? "Some days have no ads uploaded: CML and the shares leave them out" : "No ads uploaded yet"}>
                {" "}
                · {r.s.judged ? "some ads missing" : "no ads"}
              </span>
            )}
          </span>
        ),
        total: () => "Total",
        csv: (r) => periodLabel(by, r.key),
      },
      col("orders", "Orders", (s) => num(int0(s.orders)), (s) => s.orders),
      col("netRevenue", "Net revenue", (s) => num(money0(s.netRevenue)), (s) => s.netRevenue),
      col("cogs", PART_LABEL.cogs, (s) => num(pct1(share(s, "cogs")), true), (s) => share(s, "cogs")),
      col("ads", PART_LABEL.marketing, (s) => num(pct1(share(s, "adSpend")), true), (s) => share(s, "adSpend")),
      col("extra", "Extra costs", (s) => num(pct1(share(s, "extraCosts")), true), (s) => share(s, "extraCosts")),
      col("cmlPct", "CML %", (s) => <span className="font-medium tabular-nums">{pct1(share(s, "cml"))}</span>, (s) => share(s, "cml")),
      col("planCml", "Plan CML %", (s) => num(pct1(planShare(s)), true), planShare),
      col("vsPlan", "vs plan", (s) => <GapPts v={gap(s)} />, gap),
      col("cml", "CML", (s) => num(money0(s.complete && s.judged ? s.judged.cml : null)), (s) => (s.complete && s.judged ? s.judged.cml : null)),
    ];
  }, [by, total]);
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_RESULTS_PERIODS, hideable, defaults: hideable, defaultHidden: ["extra", "planCml"] });

  return (
    <SectionCard
      title="Over time"
      subtitle="SAR before VAT"
      actions={
        <SegmentedControl<PeriodBreakdown>
          ariaLabel="Break down by"
          value={by}
          onChange={setBy}
          options={PERIOD_BREAKDOWNS.map((value) => ({ value, label: ROW_BREAKDOWN_LABEL[value] }))}
        />
      }
      contentClassName="px-0"
    >
      <DataTable<Row>
        columns={columns}
        rows={rows}
        rowKey={(r) => r.key}
        showTotals={rows.length > 1}
        minWidthClass="min-w-[640px]"
        csvFileName={`results-by-${by}`}
        pageSize={31}
        empty={<span className="text-xs text-ink-2">These dates haven&rsquo;t come yet.</span>}
        {...cols.tableProps}
      />
    </SectionCard>
  );
}
