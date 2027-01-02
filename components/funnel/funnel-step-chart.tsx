"use client";

import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { areaFill, areaFills, useFillId } from "@/components/charts/area-fill";
import { ChartHeader, ChartShell, ExpandButton, plotClass } from "@/components/charts/chart-shell";
import { CHART_CURSOR, CHART_STROKE, ChartTooltip } from "@/components/charts/chart-tooltip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { int, monthDay, pct1, ratePct, weekday } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface StepPoint {
  date: string;
  rate: number | null;
  arrived: number | null;
  /** The same day of the dates compared with. */
  beforeDate: string | null;
  beforeRate: number | null;
  beforeArrived: number | null;
}

const NOW = "var(--module)";
const BEFORE = "var(--ink-3)";
const MARGIN = { top: 8, right: 8, left: 0, bottom: 0 };
const AXIS = { fill: "var(--ink-3)", fontSize: 11 };
const SYNC = "funnel-step";

/**
 * ONE rate on its own scale, so a move of two points is visible, with the
 * people who arrived at the step drawn under it: a rate that jumps on a day
 * with forty visitors explains itself. The two plots share one cursor.
 */
export function FunnelStepChart({
  points,
  step,
  options,
  onStep,
  rateLabel,
  arrivedLabel,
  nowLabel,
  beforeLabel,
  shade,
  against,
}: {
  points: readonly StepPoint[];
  step: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onStep: (key: string) => void;
  rateLabel: string;
  arrivedLabel: string;
  nowLabel: string;
  /** NULL when nothing is compared, or the chart shows its own two weeks. */
  beforeLabel: string | null;
  /** The chosen days, when the chart draws more than them. */
  shade: { from: string; to: string } | null;
  /** The compared dates, marked when they are among the days drawn. */
  against: { from: string; to: string } | null;
}) {
  const fillId = useFillId();
  const data = points as StepPoint[];
  const rates = points.flatMap((p) => [p.rate, p.beforeRate]).filter((v): v is number => v !== null);
  const spread = rates.length ? Math.max(...rates) - Math.min(...rates) : 0;
  const digits = spread < 0.01 ? 2 : spread < 0.15 ? 1 : 0;
  // A lone day between two empty ones is a point, not a line: dots show it.
  const dots = points.length <= 31;

  const tip = (
    <Tooltip
      cursor={CHART_CURSOR}
      content={<StepTip rateLabel={rateLabel} arrivedLabel={arrivedLabel} compared={beforeLabel !== null} />}
    />
  );
  const first = points[0]?.date ?? "";
  const last = points.at(-1)?.date ?? "";
  const area = (r: { from: string; to: string } | null, fill: string, name: string, named: boolean) => {
    const from = r && r.from > first ? r.from : first;
    const to = r && r.to < last ? r.to : last;
    if (!r || from > to) return null;
    return (
      <ReferenceArea
        x1={from}
        x2={to}
        fill={fill}
        fillOpacity={0.14}
        label={named ? { value: name, position: "insideTop", fill: "var(--ink-2)", fontSize: 11, fontWeight: 700 } : undefined}
      />
    );
  };
  // The same A and B the day table's buttons name.
  const shading = (named: boolean) => [
    area(against, BEFORE, "B", named),
    area(shade, NOW, "A", named),
  ];

  return (
    <ChartShell
      ariaLabel={`${rateLabel} by day`}
      summary={`${rateLabel} per day, ${nowLabel}${beforeLabel ? `, against ${beforeLabel}` : ""}, with the ${arrivedLabel.toLowerCase()} of each day under it`}
      legend={
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-medium text-ink-2">
          <Key className="h-[3px] w-4 rounded-full bg-module">{nowLabel}</Key>
          {beforeLabel && <Key className="w-4 border-t-2 border-dashed border-ink-3">{beforeLabel}</Key>}
          <Key className="h-3 w-2.5 rounded-xs bg-module/30">{arrivedLabel}</Key>
        </div>
      }
    >
      {({ inFull, toggleExpand }) => (
        <>
          <ChartHeader
            title={`${rateLabel} by day`}
            picker={
              <SegmentedControl ariaLabel="Step" options={options} value={step} onChange={onStep} />
            }
            controls={<ExpandButton inFull={inFull} onClick={toggleExpand} />}
          />
          <div className={cn(plotClass(inFull), "flex flex-col")}>
            {rates.length === 0 ? (
              <p className="flex flex-1 items-center justify-center text-sm text-ink-2">
                No {rateLabel} on these days.
              </p>
            ) : (
              <>
                <div className="min-h-0 flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart accessibilityLayer data={data} margin={{ ...MARGIN, bottom: 8 }} syncId={SYNC}>
                      <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                      <XAxis dataKey="date" hide scale="band" />
                      <YAxis
                        domain={["auto", "auto"]}
                        tickFormatter={(v: number) => pct1(v, digits)}
                        tick={AXIS}
                        axisLine={false}
                        tickLine={false}
                        width={48}
                        tickCount={4}
                      />
                      {tip}
                      {shading(true)}
                      {areaFills(fillId, [NOW])}
                      {beforeLabel && (
                        <Line
                          dataKey="beforeRate"
                          stroke={BEFORE}
                          strokeWidth={CHART_STROKE.secondary}
                          strokeDasharray="5 4"
                          dot={false}
                          isAnimationActive={false}
                        />
                      )}
                      {/* No connectNulls: the line breaks on a day with no results. */}
                      <Area
                        dataKey="rate"
                        stroke={NOW}
                        strokeWidth={CHART_STROKE.primary}
                        fill={areaFill(fillId, 0)}
                        dot={dots ? { r: 3, fill: "var(--surface)", stroke: NOW, strokeWidth: 2, fillOpacity: 1 } : false}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <div className={inFull ? "h-32" : "h-20"}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data} margin={MARGIN} syncId={SYNC}>
                      {/* Its own axis, so the day before sits behind the day, not beside it. */}
                      <XAxis xAxisId="before" dataKey="date" hide />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(d: string) => monthDay(d)}
                        tick={AXIS}
                        axisLine={false}
                        tickLine={false}
                        tickMargin={6}
                        minTickGap={24}
                      />
                      <YAxis hide={false} width={48} tick={false} axisLine={false} tickLine={false} domain={[0, "dataMax"]} />
                      <Tooltip cursor={{ fill: "var(--surface-2)" }} content={() => null} />
                      {shading(false)}
                      {beforeLabel && (
                        <Bar
                          xAxisId="before"
                          dataKey="beforeArrived"
                          fill="none"
                          stroke={BEFORE}
                          strokeDasharray="2 2"
                          maxBarSize={28}
                          isAnimationActive={false}
                        />
                      )}
                      <Bar
                        dataKey="arrived"
                        fill={NOW}
                        fillOpacity={0.3}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={28}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </ChartShell>
  );
}

function Key({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("shrink-0", className)} aria-hidden />
      {children}
    </span>
  );
}

function StepTip({
  active,
  payload,
  rateLabel,
  arrivedLabel,
  compared,
}: {
  active?: boolean;
  payload?: Array<{ payload: StepPoint }>;
  rateLabel: string;
  arrivedLabel: string;
  compared: boolean;
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  const line = (label: string, value: string, swatch?: string) => (
    <div className="flex min-w-40 items-center gap-2">
      <span className={cn("size-2 shrink-0 rounded-xs", swatch)} aria-hidden />
      <span className="text-ink-2">{label}</span>
      <span className="ml-auto pl-3 font-semibold tabular-nums text-ink">{value}</span>
    </div>
  );
  return (
    <ChartTooltip>
      <div className="mb-1.5 font-semibold text-ink">
        {weekday(p.date)}, {monthDay(p.date)}
      </div>
      <div className="space-y-1">
        {p.rate === null && p.arrived === null ? (
          <div className="text-ink-2">No results</div>
        ) : (
          <>
            {line(rateLabel, ratePct(p.rate), "bg-module")}
            {line(arrivedLabel, int(p.arrived), "bg-module/30")}
          </>
        )}
        {compared && p.beforeDate && line(`${weekday(p.beforeDate)}, ${monthDay(p.beforeDate)}`, ratePct(p.beforeRate), "bg-ink-3")}
      </div>
    </ChartTooltip>
  );
}
