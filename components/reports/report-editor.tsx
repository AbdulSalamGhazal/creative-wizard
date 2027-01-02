"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  History,
  Link2,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import Link from "@/components/nav/link";
import { useCan } from "@/components/auth/permissions-context";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Chip } from "@/components/ui/chip";
import { DisabledReason } from "@/components/ui/disabled-reason";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { InfoTip } from "@/components/ui/info-tip";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { exportReportTable, saveReport } from "@/app/actions/report";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { todayIso } from "@/lib/date-presets";
import { monthDay } from "@/lib/format";
import { dayCount, prevPeriod } from "@/lib/period";
import { afterNavigation } from "@/lib/router-queue";
import {
  REPORT_BLOCKS_MAX,
  REPORT_BLOCK_HINT,
  REPORT_BLOCK_KINDS,
  REPORT_BLOCK_LABEL,
  REPORT_COMPARES,
  REPORT_COMPARE_LABEL,
  REPORT_CURRENCIES,
  REPORT_CURRENCY_LABEL,
  REPORT_HIGHLIGHTS,
  REPORT_HIGHLIGHT_META,
  REPORT_NAME_MAX,
  REPORT_PRESETS,
  REPORT_THEMES,
  REPORT_THEME_LABEL,
  insightRequest,
  newBlock,
  periodIsFixed,
  resolveReportRange,
  type ReportBlock,
  type ReportBlockKind,
  type ReportCompare,
  type ReportCurrency,
  type ReportDoc,
  type ReportResults,
  type ReportSnapshot,
  type ReportTheme,
} from "@/lib/reports";
import { cn } from "@/lib/utils";
import type { ReportLinkRow, ReportRow, ReportVersionSummary } from "@/db/queries/reports";
import { BlockSettings, type ProductOption } from "@/components/reports/block-settings";
import { DeleteReportDialog, DeleteVersionDialog, SaveVersionDialog } from "@/components/reports/report-dialogs";
import {
  ReportBlockBody,
  ReportBlockHeading,
  ReportDocument,
  ReportHead,
  VersionChip,
} from "@/components/reports/report-view";
import { ShareDialog } from "@/components/reports/share-dialog";

type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict" | "gone";

/**
 * What decides a block's NUMBERS — its headings, words and the report's look
 * left out — so a save asks for fresh numbers only when they can have moved.
 */
function blockSignature(block: ReportBlock): string {
  if (block.kind === "text" || block.kind === "insight") return block.kind;
  const { title: _title, ...rest } = block;
  void _title;
  return JSON.stringify(rest);
}
const frameSignature = (doc: ReportDoc) =>
  `${doc.period}|${doc.compare}|${doc.compareFrom ?? ""}|${doc.includeExcluded}`;
const numbersSignature = (doc: ReportDoc) => `${frameSignature(doc)}#${doc.blocks.map(blockSignature).join("#")}`;

function SaveChip({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === "saving" || state === "dirty") {
    return (
      <Chip tone="outline" aria-live="polite">
        <Loader2 className="animate-spin" />
        Saving
      </Chip>
    );
  }
  if (state === "error") {
    return (
      <Button type="button" variant="outline" size="xs" onClick={onRetry} className="border-neg/40 text-neg">
        Not saved · retry
      </Button>
    );
  }
  if (state === "saved") {
    return (
      <Chip tone="outline" aria-live="polite">
        <Check />
        Saved
      </Chip>
    );
  }
  return null;
}

/** The report's own settings: its dates, what it counts, and how it looks. */
function ReportToolbar({ doc, onChange }: { doc: ReportDoc; onChange: (patch: Partial<ReportDoc>) => void }) {
  const periodId = useId();
  const fromId = useId();
  const toId = useId();
  const currencyId = useId();
  const compareId = useId();
  const compareFromId = useId();
  const excludedId = useId();
  const today = todayIso();
  const fixed = periodIsFixed(doc.period);
  const { range, prev } = resolveReportRange(doc, today);

  const setFixed = (from: string, to: string) => {
    // Kept in order whichever end was typed, and never past today.
    const a = from <= to ? from : to;
    const b = from <= to ? to : from;
    if (!a || !b) return;
    onChange({ period: `custom:${a}..${b > today ? today : b}` });
  };

  return (
    <Panel className="flex flex-wrap items-end gap-x-5 gap-y-3" data-print-hide>
      <Field label="Dates" htmlFor={periodId} size="sm">
        <Select
          value={fixed ? "custom" : doc.period}
          onValueChange={(v) => onChange({ period: v === "custom" ? `custom:${range.from}..${range.to}` : v })}
        >
          <SelectTrigger id={periodId} className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REPORT_PRESETS.map((p) => (
              <SelectItem key={p.key} value={p.key}>
                {p.label}
              </SelectItem>
            ))}
            <SelectItem value="custom">Fixed dates</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {fixed && (
        <>
          <Field label="From" htmlFor={fromId} size="sm">
            <Input
              id={fromId}
              type="date"
              value={range.from}
              max={today}
              onChange={(e) => setFixed(e.target.value, range.to)}
              className="w-40 tabular-nums"
            />
          </Field>
          <Field label="To" htmlFor={toId} size="sm">
            <Input
              id={toId}
              type="date"
              value={range.to}
              max={today}
              onChange={(e) => setFixed(range.from, e.target.value)}
              className="w-40 tabular-nums"
            />
          </Field>
          <div className="flex h-10 items-center">
            <Chip tone="warn">No longer refills</Chip>
          </div>
        </>
      )}
      <Field label="Compared with" htmlFor={compareId} size="sm">
        <Select
          value={doc.compare}
          onValueChange={(v) => {
            const compare = v as ReportCompare;
            // Other dates start from the period before, so the choice never opens on nothing.
            onChange(compare === "custom" ? { compare, compareFrom: doc.compareFrom ?? prevPeriod(range.from, range.to).from } : { compare });
          }}
        >
          <SelectTrigger id={compareId} className="w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REPORT_COMPARES.map((c) => (
              <SelectItem key={c} value={c}>
                {REPORT_COMPARE_LABEL[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {doc.compare === "custom" && (
        <Field
          label="Starting"
          htmlFor={compareFromId}
          size="sm"
          hint={prev ? `${dayCount(prev.from, prev.to)} days, to ${monthDay(prev.to)}` : undefined}
        >
          <Input
            id={compareFromId}
            type="date"
            value={doc.compareFrom ?? ""}
            max={today}
            onChange={(e) => e.target.value && onChange({ compareFrom: e.target.value })}
            className="w-40 tabular-nums"
          />
        </Field>
      )}
      <Field
        label="Count excluded records"
        htmlFor={excludedId}
        size="sm"
        tip={
          <InfoTip label="About excluded records">
            Only the ad blocks follow this switch. Budget pace and CML always count every record.
          </InfoTip>
        }
      >
        <div className="flex h-10 items-center">
          <Switch
            id={excludedId}
            checked={doc.includeExcluded}
            onCheckedChange={(includeExcluded) => onChange({ includeExcluded })}
          />
        </div>
      </Field>
      <Field label="Currency" htmlFor={currencyId} size="sm">
        <Select value={doc.currency} onValueChange={(v) => onChange({ currency: v as ReportCurrency })}>
          <SelectTrigger id={currencyId} className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REPORT_CURRENCIES.map((c) => (
              <SelectItem key={c} value={c}>
                {REPORT_CURRENCY_LABEL[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Theme" size="sm">
        <SegmentedControl
          ariaLabel="Theme"
          options={REPORT_THEMES.map((t) => ({ value: t, label: REPORT_THEME_LABEL[t] }))}
          value={doc.theme}
          onChange={(theme: ReportTheme) => onChange({ theme })}
        />
      </Field>
      <Field label="Highlight" size="sm">
        <div role="radiogroup" aria-label="Highlight" className="flex h-10 items-center gap-1.5">
          {REPORT_HIGHLIGHTS.map((h) => {
            const on = h === doc.highlight;
            return (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={REPORT_HIGHLIGHT_META[h].label}
                title={REPORT_HIGHLIGHT_META[h].label}
                onClick={() => onChange({ highlight: h })}
                className={cn(
                  "h-6 w-6 rounded-full transition-transform focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  on && "scale-110 ring-2 ring-ink ring-offset-2 ring-offset-surface",
                )}
                style={{ background: REPORT_HIGHLIGHT_META[h].token }}
              />
            );
          })}
        </div>
      </Field>
    </Panel>
  );
}

function AddBlockMenu({ onAdd, full }: { onAdd: (kind: ReportBlockKind) => void; full: boolean }) {
  const trigger = (
    <Button type="button" variant="secondary" disabled={full}>
      <Plus />
      Add a block
    </Button>
  );
  return (
    <div className="flex justify-center px-5 py-5" data-print-hide>
      <DropdownMenu>
        <DisabledReason disabled={full} reason={`A report holds up to ${REPORT_BLOCKS_MAX} blocks.`}>
          <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        </DisabledReason>
        <DropdownMenuContent align="center" className="w-72">
          {REPORT_BLOCK_KINDS.map((kind) => (
            <DropdownMenuItem key={kind} onSelect={() => onAdd(kind)} className="flex-col items-start gap-0">
              <span className="text-sm font-medium text-ink">{REPORT_BLOCK_LABEL[kind]}</span>
              <span className="text-xs text-ink-2">{REPORT_BLOCK_HINT[kind]}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function VersionsPanel({
  reportId,
  versions,
  openId,
  canEdit,
  onSave,
  onDelete,
}: {
  reportId: string;
  versions: readonly ReportVersionSummary[];
  openId: string | null;
  canEdit: boolean;
  onSave: () => void;
  onDelete: (version: ReportVersionSummary) => void;
}) {
  const rowClass = (on: boolean) =>
    cn(
      "flex min-w-0 flex-1 flex-col rounded-md px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
      on ? "bg-module-soft-2" : "hover:bg-surface-2",
    );
  return (
    <Panel padding="none" className="p-3" data-print-hide>
      <div className="flex items-center justify-between gap-2 px-1 pb-2">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink">
          <History className="h-4 w-4 text-ink-2" aria-hidden />
          Versions
        </h2>
        {canEdit && (
          <Button type="button" size="xs" variant="secondary" onClick={onSave}>
            <Plus />
            Save version
          </Button>
        )}
      </div>
      <ul className="space-y-1">
        <li className="flex">
          <Link
            href={`/reports/${reportId}`}
            aria-current={openId === null ? "page" : undefined}
            className={rowClass(openId === null)}
          >
            <span className="text-sm font-semibold text-ink">Live</span>
            <span className="text-xs text-ink-2">Refills every time it opens</span>
          </Link>
        </li>
        {versions.map((v) => (
          <li key={v.id} className="flex items-center gap-1">
            <Link
              href={`/reports/${reportId}?v=${v.id}`}
              prefetch="intent"
              aria-current={openId === v.id ? "page" : undefined}
              className={rowClass(openId === v.id)}
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <span className="truncate" dir="auto">
                  {v.number} · {v.label}
                </span>
                {v.liveLinks > 0 && (
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-module-ink" aria-label="Has a public link" />
                )}
              </span>
              <span className="truncate text-xs tabular-nums text-ink-2">
                Saved {monthDay(v.createdAt)}
                {v.createdByName ? ` · ${v.createdByName}` : ""}
              </span>
            </Link>
            {canEdit && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete version ${v.number}`}
                className="shrink-0 hover:bg-neg/10 hover:text-neg"
                onClick={() => onDelete(v)}
              >
                <Trash2 />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {versions.length === 0 && (
        <p className="px-3 pt-2 text-xs text-ink-2">
          {canEdit
            ? "Save a version to freeze the numbers, then share it by link."
            : "No version has been saved yet."}
        </p>
      )}
    </Panel>
  );
}

export interface OpenVersion {
  id: string;
  number: number;
  label: string;
  createdAt: string;
  snapshot: ReportSnapshot;
}

/**
 * A report's page. Live, it is the editor (or, without the grant, the same
 * document read-only) and saves itself as it changes; with `?v=` it is that
 * saved version, frozen. The page keys this component by which one is open.
 */
export function ReportEditor({
  brand,
  report,
  results: initialResults,
  versions,
  links,
  products,
  open,
}: {
  brand: { name: string; logoUrl: string | null };
  report: ReportRow;
  /** The live numbers; null while a saved version is open. */
  results: ReportResults | null;
  versions: ReportVersionSummary[];
  /** Empty for someone who may not share: a link's address is the access. */
  links: ReportLinkRow[];
  products: ProductOption[];
  open: OpenVersion | null;
}) {
  const canEdit = useCan("reports.edit");
  const canShare = useCan("reports.share");
  const editing = canEdit && open === null;

  const [name, setName] = useState(report.name);
  const [doc, setDoc] = useState<ReportDoc>(report.data);
  const [results, setResults] = useState<ReportResults | null>(initialResults);
  const [state, setState] = useState<SaveState>("saved");
  const [editingBlock, setEditingBlock] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<ReportVersionSummary | null>(null);

  // What the server holds, and what the numbers on screen were worked from.
  const saved = useRef({ name: report.name, doc: report.data, revision: report.revision });
  const current = useRef({ name, doc });
  const filled = useRef(numbersSignature(report.data));
  const [filledDoc, setFilledDoc] = useState<ReportDoc>(report.data);
  const inFlight = useRef<Promise<unknown> | null>(null);
  const stopped = useRef(false);

  useEffect(() => {
    current.current = { name, doc };
  }, [name, doc]);

  /** Write what is on screen; resolves true once the server holds it. */
  const flush = useCallback(async (): Promise<boolean> => {
    while (inFlight.current) await inFlight.current;
    for (;;) {
      const now = current.current;
      if (now.name === saved.current.name && now.doc === saved.current.doc) return true;
      if (stopped.current) return false;
      const refill = numbersSignature(now.doc) !== filled.current;
      setState("saving");
      const call = safeAction(() =>
        saveReport({
          id: report.id,
          revision: saved.current.revision,
          // An emptied name keeps the last one until something is typed.
          name: now.name.trim() || saved.current.name,
          data: now.doc,
          refill,
        }),
      );
      inFlight.current = call;
      const res = await call;
      inFlight.current = null;
      if (!res.ok) {
        const conflict = "conflict" in res && res.conflict;
        const gone = "gone" in res && res.gone;
        if (conflict || gone) stopped.current = true;
        setState(conflict ? "conflict" : gone ? "gone" : "error");
        if (!conflict && !gone) toast.error(res.error ?? "Couldn't save the report", { id: "report-save" });
        return false;
      }
      saved.current = { name: now.name, doc: now.doc, revision: res.revision };
      if (res.results) {
        filled.current = numbersSignature(now.doc);
        setResults(res.results);
        setFilledDoc(now.doc);
      }
      if (current.current.name === now.name && current.current.doc === now.doc) {
        setState("saved");
        return true;
      }
    }
  }, [report.id]);

  // Autosave: a short pause after the last change, then one write.
  useEffect(() => {
    if (!editing) return;
    if (name === saved.current.name && doc === saved.current.doc) return;
    if (stopped.current) return;
    setState((s) => (s === "saving" ? s : "dirty"));
    const timer = setTimeout(() => void flush(), 700);
    return () => clearTimeout(timer);
  }, [name, doc, editing, flush]);

  // Leaving with a change still waiting: send it behind the navigation, and
  // ask the browser to hold a real leave (reload, closing the tab).
  useEffect(() => {
    if (!editing) return;
    const hold = (e: BeforeUnloadEvent) => {
      const now = current.current;
      if (stopped.current || (now.name === saved.current.name && now.doc === saved.current.doc)) return;
      e.preventDefault();
    };
    window.addEventListener("beforeunload", hold);
    return () => {
      window.removeEventListener("beforeunload", hold);
      afterNavigation(() => void flush());
    };
  }, [editing, flush]);

  // A table as an Excel file: the server fills it again for this person, from the report as saved.
  const downloadTable = useCallback(
    async (blockId: string) => {
      if (editing && !(await flush())) {
        toast.error("The report isn't saved yet, so the file would be out of date.");
        return;
      }
      const res = await safeAction(() => exportReportTable({ reportId: report.id, versionId: open?.id, blockId }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't make the file");
        return;
      }
      const bytes = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = res.fileName;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`${res.fileName} downloaded`);
    },
    [editing, flush, report.id, open?.id],
  );

  const patchDoc = (patch: Partial<ReportDoc>) => setDoc((d) => ({ ...d, ...patch }));
  const setBlocks = (next: (blocks: ReportBlock[]) => ReportBlock[]) =>
    setDoc((d) => ({ ...d, blocks: next(d.blocks) }));

  const addBlock = (kind: ReportBlockKind) => {
    const block = newBlock(kind);
    setBlocks((blocks) => [...blocks, block]);
    setEditingBlock(block.id);
  };
  const moveBlock = (index: number, by: -1 | 1) =>
    setBlocks((blocks) => {
      const to = index + by;
      if (to < 0 || to >= blocks.length) return blocks;
      const next = [...blocks];
      [next[index], next[to]] = [next[to]!, next[index]!];
      return next;
    });
  const removeBlock = (index: number) => {
    const block = doc.blocks[index];
    if (!block) return;
    setBlocks((blocks) => blocks.filter((b) => b.id !== block.id));
    toast(`${REPORT_BLOCK_LABEL[block.kind]} block removed`, {
      action: {
        label: "Undo",
        onClick: () =>
          setBlocks((blocks) =>
            blocks.some((b) => b.id === block.id)
              ? blocks
              : [...blocks.slice(0, index), block, ...blocks.slice(index)],
          ),
      },
    });
  };

  // A block whose settings changed since the numbers came back waits, dimmed.
  const stale = useMemo(() => {
    const frameMoved = frameSignature(doc) !== frameSignature(filledDoc);
    const before = new Map(filledDoc.blocks.map((b) => [b.id, blockSignature(b)]));
    return new Set(
      doc.blocks
        .filter((b) => b.kind !== "text" && b.kind !== "insight")
        .filter((b) => frameMoved || before.get(b.id) !== blockSignature(b))
        .map((b) => b.id),
    );
  }, [doc, filledDoc]);

  const liveRange = resolveReportRange(doc, todayIso()).range;
  const defaultLabel = `${monthDay(liveRange.from)} – ${monthDay(liveRange.to)}`;
  const title = open ? open.snapshot.name : name.trim() || report.name;
  const blocked = state === "conflict" || state === "gone";

  const actions = (
    <div className="flex flex-wrap items-center gap-2" data-print-hide>
      {editing && <SaveChip state={state} onRetry={() => void flush()} />}
      <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
        <Printer />
        PDF
      </Button>
      {canShare && (
        <Button type="button" variant="outline" size="sm" onClick={() => setShareOpen(true)}>
          <Link2 />
          Share
        </Button>
      )}
      {editing && (
        <Button type="button" size="sm" onClick={() => setSaveOpen(true)} disabled={blocked}>
          Save version
        </Button>
      )}
      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="More">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setDeleteOpen(true)} className="text-neg focus:text-neg">
              <Trash2 />
              Delete report
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );

  return (
    <>
      <div data-print-hide>
        <PageHeader
          backLink={{ href: "/reports", label: "Back to Reports" }}
          title={title}
          clampTitle
          rightSlot={actions}
        />
      </div>

      {state === "conflict" && (
        <Callout tone="warn" size="md" className="flex flex-wrap items-center justify-between gap-3" data-print-hide>
          <span>Someone else changed this report while you had it open. Your last change was not saved.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </Callout>
      )}
      {state === "gone" && (
        <Callout tone="neg" size="md" className="flex flex-wrap items-center justify-between gap-3" data-print-hide>
          <span>This report was deleted while you had it open.</span>
          <Button asChild size="sm" variant="outline">
            <Link href="/reports">Back to Reports</Link>
          </Button>
        </Callout>
      )}

      {editing && !blocked && <ReportToolbar doc={doc} onChange={patchDoc} />}

      <div className="grid items-start gap-[var(--gutter)] @4xl/main:grid-cols-[minmax(0,1fr)_17rem]">
        {open ? (
          <ReportDocument
            brand={brand}
            name={open.snapshot.name}
            doc={open.snapshot.doc}
            results={open.snapshot.results}
            chip={<VersionChip number={open.number} label={open.label} savedAt={open.createdAt} />}
            onDownloadTable={downloadTable}
          />
        ) : results === null ? null : !editing || blocked ? (
          <ReportDocument
            brand={brand}
            name={title}
            doc={doc}
            results={results}
            chip={<Chip tone="brand">Live</Chip>}
            onDownloadTable={downloadTable}
          />
        ) : (
          <article data-print-root className="@container/report overflow-hidden rounded-lg bg-surface shadow-1">
            <ReportHead
              brand={brand}
              name={title}
              doc={doc}
              results={results}
              chip={<Chip tone="brand">Live</Chip>}
              nameSlot={
                <>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => !name.trim() && setName(saved.current.name)}
                    maxLength={REPORT_NAME_MAX}
                    aria-label="Report name"
                    dir="auto"
                    data-print-hide
                    className="-mx-2 w-[calc(100%+1rem)] rounded-md bg-transparent px-2 py-0.5 text-2xl font-extrabold leading-tight tracking-tight outline-none transition-colors hover:bg-current/10 focus-visible:bg-current/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-[1.75rem]"
                  />
                  {/* Paper prints the name as words, not as a field. */}
                  <p
                    data-print-only
                    className="hidden text-2xl font-extrabold leading-tight tracking-tight"
                    dir="auto"
                  >
                    {title}
                  </p>
                </>
              }
            />
            <div className="divide-y divide-line">
              {doc.blocks.map((block, index) => {
                const result = results.blocks[block.id];
                const isOpen = editingBlock === block.id;
                const words = block.kind === "text" || block.kind === "insight";
                return (
                  <section
                    key={block.id}
                    data-report-block
                    // An empty text block prints nothing: it leaves the paper too.
                    data-print-hide={words && !block.body.trim() && !block.title ? true : undefined}
                    className="space-y-3 px-5 py-5 sm:px-7"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <ReportBlockHeading block={block} result={result} />
                      </div>
                      <div className="ml-auto flex items-center gap-0.5" data-print-hide>
                        <Chip size="sm" tone="outline" className="mr-1">
                          {REPORT_BLOCK_LABEL[block.kind]}
                        </Chip>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Move up"
                          disabled={index === 0}
                          onClick={() => moveBlock(index, -1)}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Move down"
                          disabled={index === doc.blocks.length - 1}
                          onClick={() => moveBlock(index, 1)}
                        >
                          <ArrowDown />
                        </Button>
                        <Button
                          type="button"
                          variant={isOpen ? "secondary" : "ghost"}
                          size="icon-sm"
                          aria-label={isOpen ? "Close settings" : "Edit block"}
                          aria-expanded={isOpen}
                          onClick={() => setEditingBlock(isOpen ? null : block.id)}
                        >
                          {isOpen ? <Check /> : <Pencil />}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Remove block"
                          className="hover:bg-neg/10 hover:text-neg"
                          onClick={() => removeBlock(index)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>
                    {isOpen && (
                      <BlockSettings
                        block={block}
                        products={products}
                        compares={resolveReportRange(doc, todayIso()).prev !== null}
                        onChange={(next) => setBlocks((blocks) => blocks.map((b) => (b.id === next.id ? next : b)))}
                        insightRequest={insightRequest(title, brand.name, null)}
                      />
                    )}
                    {words && !block.body.trim() ? (
                      !isOpen && (
                        <button
                          type="button"
                          onClick={() => setEditingBlock(block.id)}
                          data-print-hide
                          className="w-full rounded-md border border-dashed border-line-2 px-3 py-4 text-left text-sm text-ink-2 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        >
                          {block.kind === "insight"
                            ? "No insights yet. Ask your Claude, or write your own."
                            : "Nothing written yet."}
                        </button>
                      )
                    ) : (
                      <div
                        className={cn("transition-opacity", stale.has(block.id) && "opacity-50")}
                        aria-busy={stale.has(block.id) || undefined}
                      >
                        <ReportBlockBody
                          block={block}
                          result={result}
                          results={results}
                          doc={doc}
                          onDownloadTable={stale.has(block.id) ? undefined : downloadTable}
                        />
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
            {doc.blocks.length === 0 && (
              <p className="px-5 pt-10 text-center text-sm text-ink-2 sm:px-7" data-print-hide>
                An empty report. Add its first block.
              </p>
            )}
            <AddBlockMenu onAdd={addBlock} full={doc.blocks.length >= REPORT_BLOCKS_MAX} />
          </article>
        )}

        <VersionsPanel
          reportId={report.id}
          versions={versions}
          openId={open?.id ?? null}
          canEdit={canEdit && !blocked}
          onSave={() => setSaveOpen(true)}
          onDelete={setDeleting}
        />
      </div>

      {canShare && (
        <ShareDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          reportId={report.id}
          versions={versions}
          links={links}
          defaultVersionId={open?.id ?? versions[0]?.id ?? null}
        />
      )}
      {canEdit && (
        <>
          <SaveVersionDialog
            open={saveOpen}
            onOpenChange={setSaveOpen}
            reportId={report.id}
            defaultLabel={defaultLabel}
            beforeSave={() => (editing ? flush() : Promise.resolve(true))}
          />
          <DeleteVersionDialog
            version={deleting}
            onClose={() => setDeleting(null)}
            reportId={report.id}
            links={links}
            viewing={deleting !== null && deleting.id === open?.id}
          />
          <DeleteReportDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            reportId={report.id}
            reportName={open ? report.name : title}
            versions={versions.length}
            links={links}
            beforeDelete={() => {
              stopped.current = true;
            }}
            onFailed={() => {
              stopped.current = false;
            }}
          />
        </>
      )}
    </>
  );
}
