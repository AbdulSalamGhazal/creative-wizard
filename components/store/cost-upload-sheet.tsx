"use client";

import { useState, useTransition } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Chip, type ChipTone } from "@/components/ui/chip";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { InfoTip } from "@/components/ui/info-tip";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dropzone } from "@/components/upload/dropzone";
import { int, sarBare } from "@/lib/format";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { cn } from "@/lib/utils";
import { applyCostFile, previewCostFile, type CostFileLine, type CostFilePreview } from "@/app/actions/store-costs";
import type { StoreValidationError } from "@/store/errors";

/** How many rows of a group show before "Show all". */
const CAP = 5;

/**
 * Upload costs (2026-12-28, user: "column 1 the SKU, column 2 the cost"): a
 * file is checked the moment it is chosen — three counts, then the rows in
 * three short lists — and saved whole or not at all. A SKU nobody ordered yet
 * is kept, not refused: its cost waits for the SKU's first order.
 */
export function CostUploadSheet({
  open,
  onClose,
  onDownload,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onDownload: () => void;
  /** What a save wrote, so the page can show where the costs went. */
  onSaved: (saved: { applied: number; waiting: number }) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CostFilePreview | null>(null);
  const [pending, start] = useTransition();

  const payload = (f: File) => {
    const fd = new FormData();
    fd.append("file", f);
    return fd;
  };
  const choose = (f: File | null) => {
    setFile(f);
    setPreview(null);
    if (!f) return;
    start(async () => {
      const res = await safeAction(() => previewCostFile(payload(f)));
      if (!("apply" in res)) return toastActionFailure(res, "Couldn't read the file");
      setPreview(res);
    });
  };
  const close = () => {
    setFile(null);
    setPreview(null);
    onClose();
  };
  const save = () => {
    if (!file) return;
    start(async () => {
      const res = await safeAction(() => applyCostFile(payload(file)));
      if (!res.ok) return toastActionFailure(res, "Couldn't save the costs");
      const applied = res.applied ?? 0;
      const waiting = res.waiting ?? 0;
      toast.success(
        applied + waiting === 0
          ? "Nothing to change"
          : [applied > 0 && `${int(applied)} ${applied === 1 ? "cost" : "costs"} saved`, waiting > 0 && `${int(waiting)} waiting`].filter(Boolean).join(" · "),
      );
      onSaved({ applied, waiting });
      close();
    });
  };

  const p = preview?.ok ? preview : null;
  const writes = p ? p.apply.length + p.wait.length : 0;
  const blocked = p !== null && p.errors.length > 0;
  const idle = p !== null && !blocked && writes === 0;

  return (
    <Sheet open={open} onOpenChange={(o) => !o && !pending && close()}>
      <SheetContent side="right" className="w-[min(30rem,100vw)] gap-0 overflow-y-auto sm:max-w-none">
        <SheetHeader className="border-b border-line pr-12">
          <SheetTitle className="flex items-center gap-2">
            Upload costs
            <InfoTip label="How a cost file is read">
              A cost covers every order of that SKU, past and future, and replaces the cost saved for it. A blank cost cell changes nothing. A SKU nobody
              ordered yet keeps its cost until its first order.
            </InfoTip>
          </SheetTitle>
          <SheetDescription>Column 1 the SKU, column 2 its cost in SAR.</SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4 py-4">
          <Dropzone file={file} onFile={choose} disabled={pending} />
          <Button type="button" variant="ghost" size="sm" onClick={onDownload} className="-ml-2">
            <Download className="size-3.5" />
            Download every SKU with its cost
          </Button>

          {pending && !preview && <p className="text-sm text-ink-2" role="status">Checking the file…</p>}
          {preview && !preview.ok && <Callout tone="neg">{preview.error ?? "Couldn't read the file."}</Callout>}

          {p && (
            <section aria-label="What the file would do" className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <Count n={p.apply.length} label="apply now" className="bg-pos/10" numberClass="text-pos" />
                <Count n={p.wait.length} label="wait for their first order" className="bg-ahead/10" numberClass="text-ahead" />
                <Count n={p.errors.length} label="refused" className={p.errors.length > 0 ? "bg-neg/10" : "bg-surface-2"} numberClass={p.errors.length > 0 ? "text-neg" : undefined} />
              </div>
              {p.notices.map((n) => (
                <Callout key={n} tone="info">{n}</Callout>
              ))}
              {blocked && (
                <Callout tone="neg">
                  {int(p.errors.length)} {p.errors.length === 1 ? "row needs" : "rows need"} fixing. Nothing is saved until the file is clean: fix it and choose it again.
                </Callout>
              )}
              {idle && <p className="text-sm text-ink-2">Nothing to change: every row matches what is saved.</p>}
              <Problems title="Refused" tone="neg" items={p.errors} />
              <Lines title="Apply now" tone="pos" lines={p.apply} />
              <Lines title="Wait for their first order" tone="info" lines={p.wait} notes={p.warnings} />
              {(p.same > 0 || p.blank > 0) && (
                <p className="text-xs text-ink-2 tabular-nums">
                  {[p.same > 0 && `${int(p.same)} same as saved`, p.blank > 0 && `${int(p.blank)} with no cost in the file`].filter(Boolean).join(" · ")}
                </p>
              )}
            </section>
          )}
        </div>
        <SheetFooter className="mt-auto flex-row justify-end gap-2 border-t border-line">
          <Button type="button" variant="ghost" size="sm" onClick={close} disabled={pending}>
            Cancel
          </Button>
          <DisabledReason
            disabled={!pending && (!p || blocked || idle)}
            reason={!p ? "Choose a file first" : blocked ? "Fix the refused rows first" : "Nothing in the file changes a cost"}
          >
            <Button type="button" size="sm" onClick={save} disabled={pending || !p?.canApply}>
              {pending && p ? "Saving…" : writes > 0 ? `Save ${int(writes)} ${writes === 1 ? "cost" : "costs"}` : "Save"}
            </Button>
          </DisabledReason>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Count({ n, label, className, numberClass }: { n: number; label: string; className: string; numberClass?: string }) {
  return (
    <div className={cn("rounded-md px-3 py-2", className)}>
      <div className={cn("text-xl font-semibold tabular-nums", numberClass)}>{int(n)}</div>
      <div className="text-xs text-ink-2">{label}</div>
    </div>
  );
}

function Group({ title, tone, count, children }: { title: string; tone: ChipTone; count: number; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 flex items-center gap-2 text-sm font-medium">
        <Chip tone={tone} size="sm" className="tabular-nums">{int(count)}</Chip>
        {title}
      </h3>
      {children}
    </div>
  );
}

function Problems({ title, tone, items }: { title: string; tone: ChipTone; items: StoreValidationError[] }) {
  if (items.length === 0) return null;
  return (
    <Group title={title} tone={tone} count={items.length}>
      <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
        {items.map((e, i) => (
          <li key={i} className="flex gap-2">
            <span className="font-mono text-xs leading-5 text-neg">{e.code}</span>
            <span dir="auto">{e.message}</span>
          </li>
        ))}
      </ul>
    </Group>
  );
}

function Lines({ title, tone, lines, notes = [] }: { title: string; tone: ChipTone; lines: CostFileLine[]; notes?: StoreValidationError[] }) {
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  const noteOf = new Map(notes.map((n) => [n.row, n]));
  const shown = all ? lines : lines.slice(0, CAP);
  return (
    <Group title={title} tone={tone} count={lines.length}>
      <ul className="divide-y divide-line text-sm">
        {shown.map((l) => {
          const note = noteOf.get(l.row);
          return (
            <li key={l.sku} className="flex items-start gap-3 py-1.5">
              <span className="w-8 shrink-0 pt-0.5 text-right text-xs text-ink-2 tabular-nums" title={`Row ${l.row} of the file`}>
                {l.row}
              </span>
              <span className="min-w-0 flex-1">
                <bdi className="block truncate font-mono text-xs leading-5">{l.sku}</bdi>
                {l.product && <bdi className="block truncate text-xs text-ink-2">{l.product}</bdi>}
                {note && (
                  <span className="block text-xs text-warn" dir="auto">
                    <span className="font-mono">{note.code}</span> {note.message.replace(/^Row \d+: /, "")}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-right tabular-nums">
                {l.was !== null && <s className="mr-2 text-xs text-ink-2">{sarBare(l.was)}</s>}
                <span className="font-medium">{l.cost}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {lines.length > CAP && (
        <Button type="button" variant="ghost" size="xs" onClick={() => setAll((v) => !v)} className="mt-1">
          {all ? "Show fewer" : `Show all ${int(lines.length)}`}
        </Button>
      )}
    </Group>
  );
}
