"use client";

import { keepSwitchFocus } from "@/lib/switch-focus";
import { useMemo, useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_ANCHOR, TABLE_FRAME, TABLE_HEADING, TABLE_SCROLLER, TableColumnsControl, TableCorner } from "@/components/ui/table-columns-control";
import { TABLE_KEYS } from "@/lib/table-columns";
import {
  DataTable,
  compareSortValues,
  type DataColumn,
} from "@/components/ui/data-table";
import { StoreHeading } from "@/components/store/store-card";
import { Button } from "@/components/ui/button";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { ALL_PLATFORMS, PLATFORM_COLOR, PLATFORM_LABEL } from "@/lib/palette";
import { usd, isoDate, int, intCompact, pct1, signedPct, sarBare } from "@/lib/format";
import { downloadCsv, todayStamp, matrixToCsv } from "@/lib/csv-export";
import {
  reconDelta,
  reconDeltaPct,
  reconDeltaTone,
  reconPctReadable,
  isWithinAttributionLag,
  unattributedShare,
  sumPlatformDays,
} from "@/lib/reconciliation";
import { cn } from "@/lib/utils";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { ChannelDay, PlatformDay } from "@/lib/store-attribution";
import { CHANNEL_LABEL, channelDeltas, sumChannelDays } from "@/store/channels";
import { EmptyState } from "@/components/ui/empty-state";
import { TotalLabel } from "@/components/ui/total-label";
import { Explain } from "@/components/explain/explain";

type Mode = "channel" | "platform";
type PlatformKey = keyof typeof PLATFORM_COLOR;
type ChannelRow = ChannelDay;

/** Signed integer with a real minus sign, e.g. +3 / −4 / 0. */
function signed(n: number): string {
  if (n > 0) return `+${int(n)}`;
  if (n < 0) return `−${int(Math.abs(n))}`;
  return "0";
}
/** Same, compacted (12.3k) — for the dense Platforms grid. */
function signedCompact(n: number): string {
  if (n > 0) return `+${intCompact(n)}`;
  if (n < 0) return `−${intCompact(Math.abs(n))}`;
  return "0";
}
const pctText = (pct: number | null) => signedPct(pct);
const csvPct = (pct: number | null) => (pct === null ? "" : (pct * 100).toFixed(1));
/** A channel's share of the day's store orders (null on a day with none). */
const ofStore = (part: number, storeOrders: number) => (storeOrders > 0 ? part / storeOrders : null);
const csvShare = (share: number | null) => (share === null ? "" : (share * 100).toFixed(1));

/**
 * The day table (list 3.17–3.20): ONE table, read by channel or by platform —
 * the page's numbers per day, for checking. Counts only; the two money columns
 * are context and never compared.
 */
export function DayTable({
  byChannel: channelRows,
  byPlatform,
  maxHorizon,
}: {
  byChannel: ChannelDay[];
  byPlatform: PlatformDay[];
  /** Latest ads data day across platforms, for the "still counting" mark. */
  maxHorizon: string | null;
}) {
  const platforms = ALL_PLATFORMS;
  const [mode, setMode] = useState<Mode>("channel");
  /** Channels' hideable columns, in display order (`day` is the pinned one). */
  const CHANNEL_HIDEABLE = [
    "store_orders",
    "website",
    "application",
    "unmapped",
    "claimed",
    "delta_incl",
    "delta_incl_pct",
    "delta_excl",
    "delta_excl_pct",
    "store_revenue",
    "spend",
    "website_share",
    "application_share",
  ];
  const CHANNEL_DEFAULT_HIDDEN = ["store_revenue", "spend", "website_share", "application_share"];
  /** The Platforms view's leading context columns (Day is its pinned one). */
  const PLATFORM_LEADING_KEYS = ["store_total", "unattributed", "unattributed_pct"];

  /**
   * BY CHANNEL columns — remembered per user per brand. The two money context
   * columns stay hidden by default: this page compares counts only.
   *
   * The two views get SEPARATE keys: they are different column universes
   * (Channels is flat; Platforms is a per-platform group of four), so one
   * remembered set could never describe both. The MODE toggle itself stays
   * page state — a view switch is not a column.
   */
  const channelCols = useTableColumns({
    tableKey: TABLE_KEYS.RECON_CHANNELS,
    hideable: CHANNEL_HIDEABLE,
    defaults: CHANNEL_HIDEABLE,
    defaultHidden: CHANNEL_DEFAULT_HIDDEN,
  });
  const hidden = useMemo(() => new Set(channelCols.hidden), [channelCols.hidden]);

  /**
   * PLATFORMS columns — its own key and its own universe: the three leading
   * context columns hide, and the per-platform GROUPS reorder. The four
   * sub-columns inside a group (Store · Claim · Δ · Δ%) are the comparison
   * itself, so they are not hideable — there would be nothing left to read.
   */
  const platformCols = useTableColumns({
    tableKey: TABLE_KEYS.RECON_PLATFORMS,
    hideable: PLATFORM_LEADING_KEYS,
    defaults: [...platforms],
  });

  const lag = (day: string) => isWithinAttributionLag(day, maxHorizon);

  // Per-platform range totals, for the platform view's footer.
  // Sums per component; the footer's Δ/Δ% are derived FROM these sums.
  const bpTotals = useMemo(
    () => sumPlatformDays(byPlatform, platforms),
    [byPlatform, platforms],
  );

  /** Range totals: component sums. Every delta in the footer comes from THESE,
   *  never from averaging the per-day deltas. */
  const channelTotals = useMemo(() => sumChannelDays(channelRows), [channelRows]);

  /** The Unmapped column only exists when there's something in it. */
  const showUnmappedChannel = channelTotals.unmapped > 0;

  const channelColumns: DataColumn<ChannelRow>[] = useMemo(() => {
    const t = channelTotals;
    const td = channelDeltas(t);
    const num = (v: number) => <span className="tabular-nums">{int(v)}</span>;
    const tot = (v: string) => (
      <span className="tabular-nums font-semibold">{v}</span>
    );
    const pctCell = (pct: number | null, store: number, bold = false) => {
      // Too few store orders to read a % of (R-080): shown, but greyed.
      const readable = reconPctReadable(store);
      return (
        <span
          className={cn(
            "tabular-nums",
            bold && "font-semibold",
            readable && reconDeltaTone(pct) === "warn" ? "text-warn" : "text-ink-2",
          )}
          title={readable ? undefined : `Only ${store} store orders — too few to read a % of`}
        >
          {pctText(pct)}
        </span>
      );
    };
    const cols: DataColumn<ChannelRow>[] = [
      {
        key: "day",
        label: "Day",
        pinned: true,
        sortable: true,
        render: (r) => <DayCell day={r.day} isLag={lag(r.day)} />,
        sortValue: (r) => r.day,
        csv: (r) => r.day,
        total: () => (
          <TotalLabel className="text-ink-2" suffix={`${int(channelRows.length)} days`} />
        ),
      },
      {
        key: "store_orders",
        label: "Store total",
        align: "right",
        sortable: true,
        render: (r) => num(r.storeOrders),
        sortValue: (r) => r.storeOrders,
        total: () => tot(int(t.storeOrders)),
      },
      {
        key: "website",
        label: CHANNEL_LABEL.website,
        align: "right",
        sortable: true,
        render: (r) => num(r.website),
        sortValue: (r) => r.website,
        total: () => tot(int(t.website)),
      },
      {
        key: "application",
        label: CHANNEL_LABEL.application,
        align: "right",
        sortable: true,
        render: (r) => num(r.application),
        sortValue: (r) => r.application,
        total: () => tot(int(t.application)),
      },
    ];
    if (showUnmappedChannel) {
      cols.push({
        key: "unmapped",
        label: "Unmapped",
        align: "right",
        sortable: true,
        render: (r) => <span className="tabular-nums text-ink-2">{int(r.unmapped)}</span>,
        sortValue: (r) => r.unmapped,
        total: () => <span className="tabular-nums font-semibold text-ink-2">{int(t.unmapped)}</span>,
      });
    }
    cols.push(
      {
        key: "claimed",
        label: "Claimed",
        align: "right",
        sortable: true,
        render: (r) => num(r.claimed),
        sortValue: (r) => r.claimed,
        total: () => tot(int(t.claimed)),
      },
      {
        key: "delta_incl",
        explain: "store.deltaApp",
        label: "Δ incl. app",
        align: "right",
        sortable: true,
        render: (r) => (
          <span className="tabular-nums">
            {signed(channelDeltas(r).inclApp)}
          </span>
        ),
        sortValue: (r) => channelDeltas(r).inclApp,
        total: () => tot(signed(td.inclApp)),
      },
      {
        key: "delta_incl_pct",
        label: "Δ incl. app %",
        align: "right",
        sortable: true,
        render: (r) => pctCell(reconDeltaPct(r.website + r.application, r.claimed), r.website + r.application),
        sortValue: (r) => reconDeltaPct(r.website + r.application, r.claimed),
        csv: (r) => csvPct(reconDeltaPct(r.website + r.application, r.claimed)),
        total: () => pctCell(reconDeltaPct(t.website + t.application, t.claimed), t.website + t.application, true),
      },
      {
        key: "delta_excl",
        explain: "store.deltaApp",
        label: "Δ excl. app",
        align: "right",
        sortable: true,
        render: (r) => (
          <span className="tabular-nums">
            {signed(channelDeltas(r).exclApp)}
          </span>
        ),
        sortValue: (r) => channelDeltas(r).exclApp,
        total: () => tot(signed(td.exclApp)),
      },
      {
        key: "delta_excl_pct",
        label: "Δ excl. app %",
        align: "right",
        sortable: true,
        render: (r) => pctCell(reconDeltaPct(r.website, r.claimed), r.website),
        sortValue: (r) => reconDeltaPct(r.website, r.claimed),
        csv: (r) => csvPct(reconDeltaPct(r.website, r.claimed)),
        total: () => pctCell(reconDeltaPct(t.website, t.claimed), t.website, true),
      },
      // Context, hidden by default: the only money on this page, and it is
      // never differenced against anything.
      {
        key: "store_revenue",
        label: "Revenue (SAR)",
        align: "right",
        sortable: true,
        render: (r) => <span className="tabular-nums text-ink-2">{sarBare(r.revenue)}</span>,
        sortValue: (r) => r.revenue,
        total: () => tot(sarBare(t.revenue)),
      },
      {
        key: "spend",
        label: "Spend (USD)",
        align: "right",
        sortable: true,
        render: (r) => <span className="tabular-nums text-ink-2">{usd(r.spend)}</span>,
        sortValue: (r) => r.spend,
        total: () => tot(usd(t.spend)),
      },
      // Optional, hidden by default: each channel's share of the store's
      // orders that day — counts over counts, nothing compared.
      {
        key: "website_share",
        label: `${CHANNEL_LABEL.website} %`,
        align: "right",
        sortable: true,
        render: (r) => (
          <span className="tabular-nums text-ink-2">{pct1(ofStore(r.website, r.storeOrders))}</span>
        ),
        sortValue: (r) => ofStore(r.website, r.storeOrders),
        csv: (r) => csvShare(ofStore(r.website, r.storeOrders)),
        total: () => tot(pct1(ofStore(t.website, t.storeOrders))),
      },
      {
        key: "application_share",
        label: `${CHANNEL_LABEL.application} %`,
        align: "right",
        sortable: true,
        render: (r) => (
          <span className="tabular-nums text-ink-2">{pct1(ofStore(r.application, r.storeOrders))}</span>
        ),
        sortValue: (r) => ofStore(r.application, r.storeOrders),
        csv: (r) => csvShare(ofStore(r.application, r.storeOrders)),
        total: () => tot(pct1(ofStore(t.application, t.storeOrders))),
      },
    );
    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelRows, channelTotals, showUnmappedChannel, maxHorizon]);

  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({
    key: "day",
    dir: "desc",
  });
  /** Sorted here (not only inside DataTable) so the CSV exports the order the
   *  reader is looking at. */
  const sortedChannelRows = useMemo(() => {
    const col = channelColumns.find((c) => c.key === sort.key);
    if (!col?.sortValue) return channelRows;
    const sv = col.sortValue;
    return [...channelRows].sort((a, b) => compareSortValues(sv(a), sv(b), sort.dir));
  }, [channelRows, channelColumns, sort]);

  function exportCsv() {
    if (mode === "channel") {
      // Exactly the visible columns, in the order and sort on screen.
      const cols = channelColumns.filter((c) => !hidden.has(c.key));
      const head = cols.map((c) => c.label);
      const lines = sortedChannelRows.map((r) =>
        cols.map((c) => {
          const v = c.csv ? c.csv(r) : c.sortValue ? c.sortValue(r) : null;
          return v ?? "";
        }),
      );
      downloadCsv(`attribution-days-by-channel-${todayStamp()}.csv`, matrixToCsv(head, lines));
      return;
    }
    const head = ["Day", "Store total", "Unattributed", "Unattributed %"];
    for (const p of platforms) {
      head.push(
        `${PLATFORM_LABEL[p]} UTM orders`,
        `${PLATFORM_LABEL[p]} claimed`,
        `${PLATFORM_LABEL[p]} Δ`,
        `${PLATFORM_LABEL[p]} Δ%`,
      );
    }
    const lines = byPlatform.map((r) => {
      const cells: (string | number)[] = [
        r.day,
        r.storeOrders,
        r.unattributed,
        csvPct(unattributedShare(r.unattributed, r.storeOrders)),
      ];
      for (const p of platforms) {
        const o = r.storeByPlatform[p] ?? 0;
        const c = r.claimedByPlatform[p] ?? 0;
        cells.push(o, c, reconDelta(o, c), csvPct(reconDeltaPct(o, c)));
      }
      return cells;
    });
    downloadCsv(`attribution-days-by-platform-${todayStamp()}.csv`, matrixToCsv(head, lines));
  }

  const empty = mode === "channel" ? channelRows.length === 0 : byPlatform.length === 0;

  const heading = (
    <>
      <StoreHeading
        title="Day by day"
        info="Δ is claimed minus store orders. A dot marks a day the platforms are still adding claims to. A percentage over fewer than 5 orders is greyed. The app keeps few UTMs and platforms mostly see the website, so Δ excl. app is the fairer gap."
      />
      <SegmentedControl<Mode>
        ariaLabel="Day table view"
        value={mode}
        onChange={(m) => {
          // Each mode is its own table, so the switch is redrawn with it.
          keepSwitchFocus("Day table view");
          setMode(m);
        }}
        options={[
          { value: "channel", label: "By channel" },
          { value: "platform", label: "By platform" },
        ]}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="ml-auto"
        onClick={exportCsv}
        disabled={empty}
      >
        <Download className="h-3.5 w-3.5" />
        CSV
      </Button>
    </>
  );

  return (
    <section>
      {mode === "channel" ? (
        <DataTable<ChannelRow>
          heading={heading}
          columns={channelColumns}
          rows={sortedChannelRows}
          rowKey={(r) => r.day}
          sort={sort.key}
          dir={sort.dir}
          {...channelCols.tableProps}
          onSort={(key, dir) => setSort({ key, dir })}
          showTotals={channelRows.length > 0}
          evenColumns
          minWidthClass="min-w-[880px]"
          empty={<NoDataInRange />}
        />
      ) : byPlatform.length === 0 ? (
        <div className={cn(TABLE_FRAME, "[&_[data-slot=empty-state]]:shadow-none")}>
          <div className={TABLE_HEADING}>{heading}</div>
          <NoDataInRange />
        </div>
      ) : (
        <ByPlatformTable
          heading={heading}
          rows={byPlatform}
          platforms={platforms}
          cols={platformCols}
          lag={lag}
          totals={bpTotals}
        />
      )}
    </section>
  );
}

function DayCell({ day, isLag }: { day: string; isLag: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="tabular-nums">{isoDate(day)}</span>
      {isLag && (
        <span
          className="h-1.5 w-1.5 rounded-full bg-ink-3/60"
          role="img"
          aria-label="Still attributing — within 7 days of the latest ads data, so a negative Δ (claimed under store) here may not be a real discrepancy."
          title="Platform data may still be attributing (within 7 days of the latest ads data) — claimed runs low, so a negative Δ here may not be a real discrepancy."
        />
      )}
    </span>
  );
}

/**
 * One Δ% cell in the Platforms grid: warn-tinted by MAGNITUDE (never
 * good/bad — both directions are discrepancies), "—" when the store side is 0.
 */
function PctCell({
  pct,
  store,
  className,
}: {
  pct: number | null;
  /** The base's store orders — under the floor the % is greyed (R-080). */
  store?: number;
  className?: string;
}) {
  const readable = store === undefined || reconPctReadable(store);
  return (
    <span
      className={cn(
        readable && reconDeltaTone(pct) === "warn" ? "text-warn" : "text-ink-2",
        className,
      )}
      title={readable ? undefined : `Only ${store} store orders — too few to read a % of`}
    >
      {pct === null ? "—" : signedPct(pct)}
    </span>
  );
}

function NoDataInRange() {
  return <EmptyState title="No data in this range." kind="range" />;
}

// ── Platforms: grouped table (summary-table visual language) ─────────────────
/**
 * The SECOND sanctioned grouped-header table (the Summary table is the first):
 * every platform is a GROUP of four columns — Store · Claim · Δ · Δ% — which
 * DataTable's flat column model cannot express. Deliberately dense (text-xs,
 * `py-1.5 px-1.5`, compact counts) so 4 platforms × 4 + 4 leading columns fit a
 * 1366px desktop without horizontal scroll.
 */
const CELL = "px-1.5 py-1.5 text-right tabular-nums";
const SUB = "px-1.5 py-1 text-right text-label";

function ByPlatformTable({
  heading,
  rows,
  platforms,
  cols,
  lag,
  totals,
}: {
  /** The card's title and tools, above the table. */
  heading: ReactNode;
  rows: PlatformDay[];
  platforms: readonly PlatformKey[];
  /** The columns control's state — groups reorder, leading columns hide. */
  cols: ReturnType<typeof useTableColumns>;
  lag: (day: string) => boolean;
  /** Range totals (computed once by the parent, shared with the KPI tiles). */
  totals: { store: Record<string, number>; claimed: Record<string, number>; unattributed: number; storeOrders: number };
}) {
  const hiddenSet = new Set(cols.hidden);
  const show = (key: string) => !hiddenSet.has(key);
  // The group order the control holds; platforms it doesn't know append.
  const leadingCount = [
    show("store_total"),
    show("unattributed"),
    show("unattributed_pct"),
  ].filter(Boolean).length;
  const ordered: PlatformKey[] = [
    ...cols.order.filter((p): p is PlatformKey => (platforms as string[]).includes(p)),
    ...platforms.filter((p) => !cols.order.includes(p)),
  ];

  const control = (
    <TableColumnsControl
        columnsKey={TABLE_KEYS.RECON_PLATFORMS}
        items={[
          { key: "day", label: "Day", section: "Columns", pinned: true },
          { key: "store_total", label: "Store total", section: "Columns", reorderable: false },
          { key: "unattributed", label: "Unattributed", section: "Columns", reorderable: false },
          {
            key: "unattributed_pct",
            label: "Unattributed %",
            section: "Columns",
            reorderable: false,
          },
          ...ordered.map((p) => ({
            key: p as string,
            label: PLATFORM_LABEL[p],
            icon: <PlatformLogo platform={p} />,
            section: "Platform groups",
            // A platform group exists because that platform has data; the
            // control orders them, it doesn't invent or remove them.
            hideable: false,
          })),
        ]}
        hidden={cols.hidden}
        dirty={cols.tableProps.columnsDirty}
        onToggle={cols.tableProps.onToggleColumn}
        onMove={cols.tableProps.onMoveColumn}
        onReset={cols.tableProps.onResetColumns}
      />
  );

  return (
    <div className="relative isolate">
      {/* The house frame (R-079): a vertical scroller too, so the grouped
        header and the totals footer actually stick on a long range. */}
      <div className={TABLE_FRAME}>
        <div className={TABLE_HEADING}>{heading}</div>
        <div className={TABLE_ANCHOR}>
          <div className={TABLE_SCROLLER}>
            <table className="w-full soft-table min-w-[720px] text-[13px] tabular-nums">
              <thead className="sticky top-0 z-20 bg-surface">
                {/* Group banners */}
                <tr>
                  <th
              rowSpan={2}
              className="sticky left-0 z-30 bg-surface px-1.5 py-1.5 text-left text-label text-ink-2"
            >
                    Day
                  </th>
                  {leadingCount > 0 && (
                  <th
                colSpan={leadingCount}
                className="border-l border-line px-1.5 py-1.5 text-center text-label text-ink-2"
              >
                    Store
                  </th>
            )}
                  {ordered.map((p) => (
                    <th
                key={p}
                colSpan={4}
                // The banner row hosts the corner control (see TableCorner).
                className="border-l border-line px-1.5 py-1.5 text-center text-label"
                style={{ color: PLATFORM_COLOR[p] }}
              >
                      <span className="inline-flex items-center gap-1">
                        <PlatformLogo platform={p} />
                        {PLATFORM_LABEL[p]}
                      </span>
                    </th>
            ))}
                </tr>
                {/* Sub-labels */}
                <tr className="text-ink-2">
                  {show("store_total") && (
                  <th className={cn(SUB, "border-l border-line")}>Total</th>
            )}
                  {show("unattributed") && (
                    <th className={SUB}>
                      <Explain k="store.unattributed">Unattr.</Explain>
                    </th>
                  )}
                  {show("unattributed_pct") && (
                  <th className={SUB} title="Unattributed ÷ store total">%</th>
            )}
                  {ordered.map((p) => (
                    <SubHead key={p} />
            ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.day} className="group">
                    <td className="sticky left-0 z-10 bg-surface group-hover:bg-surface-2 px-1.5 py-1.5 text-left">
                      <DayCell day={r.day} isLag={lag(r.day)} />
                    </td>
                    {show("store_total") && (
                    <td className={cn(CELL, "border-l border-line")}>
                      {intCompact(r.storeOrders)}
                    </td>
              )}
                    {show("unattributed") && (
                    <td className={cn(CELL, "text-ink-2")}>{intCompact(r.unattributed)}</td>
              )}
                    {show("unattributed_pct") && (
                    <td className={CELL}>
                      <span className="text-ink-2">{pct1(unattributedShare(r.unattributed, r.storeOrders))}</span>
                    </td>
              )}
                    {ordered.map((p) => (
                      <GroupCells
                  key={p}
                  store={r.storeByPlatform[p] ?? 0}
                  claimed={r.claimedByPlatform[p] ?? 0}
                />
              ))}
                  </tr>
          ))}
              </tbody>
              <tfoot className="sticky bottom-0 z-20">
                <tr>
                  <td className="sticky left-0 z-30 px-1.5 py-1.5 text-left text-ink-2">
                    <TotalLabel />
                  </td>
                  {/* Every footer figure below is computed from the range SUMS, not
                from averaging the per-day numbers. */}
                  {show("store_total") && (
                  <td className={cn(CELL, "border-l border-line")}>
                    {intCompact(totals.storeOrders)}
                  </td>
            )}
                  {show("unattributed") && (
                  <td className={cn(CELL, "text-ink-2")}>{intCompact(totals.unattributed)}</td>
            )}
                  {show("unattributed_pct") && (
                  <td className={CELL}>
                    <span className="text-ink-2">{pct1(unattributedShare(totals.unattributed, totals.storeOrders))}</span>
                  </td>
            )}
                  {ordered.map((p) => (
                    <GroupCells
                key={p}
                store={totals.store[p] ?? 0}
                claimed={totals.claimed[p] ?? 0}
              />
            ))}
                </tr>
              </tfoot>
            </table>
          </div>
          {/* In the header's FIRST row (the group banners), not a row of its own. */}
          <TableCorner>{control}</TableCorner>
        </div>
      </div>
    </div>
  );
}

function SubHead() {
  return (
    <>
      <th className={cn(SUB, "border-l border-line")}>UTM</th>
      <th className={SUB}>Claim</th>
      <th className={SUB}>Δ</th>
      <th className={SUB}>Δ%</th>
    </>
  );
}

function GroupCells({ store, claimed }: { store: number; claimed: number }) {
  return (
    <>
      <td className={cn(CELL, "border-l border-line")}>{intCompact(store)}</td>
      <td className={CELL}>{intCompact(claimed)}</td>
      <td className={cn(CELL, "text-ink-2")}>{signedCompact(reconDelta(store, claimed))}</td>
      <td className={CELL}>
        <PctCell pct={reconDeltaPct(store, claimed)} store={store} />
      </td>
    </>
  );
}
