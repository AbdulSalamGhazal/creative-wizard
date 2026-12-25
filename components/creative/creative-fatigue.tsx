"use client";

import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/info-tip";
import { Chip } from "@/components/ui/chip";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";
import { isoDate } from "@/lib/format";
import {
  FATIGUE_WINDOWS,
  windowState,
  type FatigueAssessment,
} from "@/lib/launch-fatigue";
import {
  RecentCell,
  TrendBadge,
  WindowCell,
} from "@/components/trends/launch-fatigue";

export interface CreativeFatigueRow {
  platform: PlatformKey;
  launchDate: string;
  derived: boolean;
  daysSinceLaunch: number;
  assessment: FatigueAssessment;
}

/** The all-platforms line: the same shape, no platform. */
export type CreativeFatigueTotal = Omit<CreativeFatigueRow, "platform">;

const COLUMN_KEYS = ["verdict", "launched", "w1", "w2", "w3", "recent"] as const;

/**
 * A creative's fatigue (2026-12, Ads list 4.16 / 4.16a): one row per platform
 * it ran on — judged exactly as the Fatigue page judges that row — and the
 * footer row for all its platforms together (each platform's windows added
 * up, `combinePlatformFatigue`). The windows count from the launch, so the
 * dates picked above don't move them; the Excluded switch does.
 */
export function CreativeFatigue({
  rows,
  total,
}: {
  rows: CreativeFatigueRow[];
  total: CreativeFatigueTotal | null;
}) {
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.CREATIVE_FATIGUE,
    hideable: COLUMN_KEYS,
    defaults: COLUMN_KEYS,
  });

  const launched = (r: CreativeFatigueTotal) => (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {isoDate(r.launchDate)}
      {r.derived && (
        <Chip size="sm" tone="warn" title="Estimated from the first day with spend">
          est.
        </Chip>
      )}
    </span>
  );

  const windowCols: DataColumn<CreativeFatigueRow>[] = FATIGUE_WINDOWS.map((w) => {
    const cell = (r: CreativeFatigueTotal) => (
      <WindowCell
        label={w.label}
        metrics={r.assessment[w.key]}
        state={windowState(r.daysSinceLaunch, w.startDay, w.endDay)}
        daysSinceLaunch={r.daysSinceLaunch}
        w1Roas={w.key === "w1" ? null : r.assessment.w1.roas}
      />
    );
    return {
      key: w.key,
      label: w.label,
      align: "right" as const,
      render: cell,
      csvColumns: [
        { label: `${w.label} ROAS`, value: (r: CreativeFatigueRow) => r.assessment[w.key].roas },
        { label: `${w.label} spend`, value: (r: CreativeFatigueRow) => r.assessment[w.key].spend },
        { label: `${w.label} CTR`, value: (r: CreativeFatigueRow) => r.assessment[w.key].ctr },
        { label: `${w.label} CPA`, value: (r: CreativeFatigueRow) => r.assessment[w.key].cpa },
      ],
      total: total ? () => cell(total) : undefined,
    };
  });

  const columns: DataColumn<CreativeFatigueRow>[] = [
    {
      key: "platform",
      label: "Platform",
      pinned: true,
      render: (r) => (
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
          <PlatformLogo platform={r.platform} />
          {PLATFORM_LABEL[r.platform]}
        </span>
      ),
      csv: (r) => PLATFORM_LABEL[r.platform],
      total: () => (
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          All platforms
          <InfoTip label="How all platforms are judged">
            Each platform&apos;s windows, counted from its own launch there,
            added together — then judged the same way.
          </InfoTip>
        </span>
      ),
    },
    {
      key: "verdict",
      label: "Verdict",
      csv: (r) => r.assessment.tier,
      render: (r) => (
        <TrendBadge
          tier={r.assessment.tier}
          daysSinceLaunch={r.daysSinceLaunch}
          caughtBy={r.assessment.caughtBy}
        />
      ),
      total: total
        ? () => (
            <TrendBadge
              tier={total.assessment.tier}
              daysSinceLaunch={total.daysSinceLaunch}
              caughtBy={total.assessment.caughtBy}
            />
          )
        : undefined,
    },
    {
      key: "launched",
      label: "Launched",
      csv: (r) => r.launchDate,
      render: launched,
      total: total ? () => launched(total) : undefined,
    },
    ...windowCols,
    {
      key: "recent",
      label: "Last 7 days",
      align: "right",
      csvColumns: [
        { label: "Last 7 days ROAS", value: (r: CreativeFatigueRow) => r.assessment.recent.roas },
        { label: "Last 7 days spend", value: (r: CreativeFatigueRow) => r.assessment.recent.spend },
      ],
      render: (r) => <RecentCell a={r.assessment} />,
      total: total ? () => <RecentCell a={total.assessment} /> : undefined,
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(r) => r.platform}
      {...cols.tableProps}
      showTotals={rows.length > 1 && total !== null}
      csvFileName="creative-fatigue"
      empty={
        <EmptyState
          title="No spend since launch to judge."
          hint="Fatigue reads days 1–7, 8–30 and 31–90 after the launch on each platform."
        />
      }
    />
  );
}
