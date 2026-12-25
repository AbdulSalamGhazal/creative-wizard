"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ToneDialogTitle } from "@/components/ui/dialog-tone";
import { FormError } from "@/components/ui/form-error";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Textarea } from "@/components/ui/textarea";
import { TypeToConfirm, confirmMatches } from "@/components/ui/type-to-confirm";
import { useTableColumns } from "@/components/ui/use-table-columns";
import type { VersionRow } from "@/db/queries/price-structure";
import { toastActionFailure } from "@/lib/action-toast";
import { TABLE_KEYS } from "@/lib/table-columns";
import { describeChanges, type Change } from "@/price-structure/changes";
import { comparedProducts, setupFigures, type SetupFigures } from "@/price-structure/compare";
import { VERSION_NAME_MAX, VERSION_NOTES_MAX } from "@/price-structure/limits";
import { SAVE_CONFLICT_MESSAGE } from "@/price-structure/messages";
import { DASH, int0, money0, money2, pct1, usd0 } from "@/price-structure/format";
import { ChangesList } from "./changes-list";
import { Field, TextField } from "./fields";
import { useVersion } from "./version-provider";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function Busy({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <>
      {on && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </>
  );
}

type StartFrom = "live" | "open" | "blank";

/** "New scenario", and "Save as scenario" for the changes on screen: a name, a note, and where it starts. */
export function NewScenarioDialog({ open: shown, onOpenChange, fromTrial = false }: DialogProps & { fromTrial?: boolean }) {
  return (
    <Dialog open={shown} onOpenChange={onOpenChange}>
      <DialogContent>{shown && <NewScenarioForm fromTrial={fromTrial} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  );
}

function NewScenarioForm({ fromTrial, onClose }: { fromTrial: boolean; onClose: () => void }) {
  const { open, live, create, saveTrialAs, switchTo } = useVersion();
  const ids = { name: useId(), notes: useId() };
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const openIsScenario = open !== null && open.id !== live?.id;
  const [from, setFrom] = useState<StartFrom>(live ? "live" : "blank");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!name.trim()) {
      setError("Give it a name.");
      return;
    }
    setBusy(true);
    setError(null);
    const input = { name: name.trim(), notes: notes.trim() };
    const source = from === "live" ? live : open;
    const res = fromTrial
      ? await saveTrialAs(input)
      : await create({ ...input, from: from === "blank" || !source ? { kind: "blank" } : { kind: "copy", id: source.id } });
    setBusy(false);
    if (!res.ok) {
      toastActionFailure(res, "Couldn't save the scenario", { inline: setError });
      return;
    }
    if (!fromTrial) switchTo(res.version.id);
    toast.success(`Saved “${res.version.name}”`);
    onClose();
  };

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{fromTrial ? "Save as scenario" : "New scenario"}</DialogTitle>
        <DialogDescription>
          {fromTrial ? "Your changes move to the scenario. The live setup stays as it is." : "The live setup stays as it is."}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <Field label="Name" htmlFor={ids.name}>
          <TextField id={ids.name} value={name} onChange={(v) => setName(v.slice(0, VERSION_NAME_MAX))} placeholder="Ramadan prices" />
        </Field>
        <Field label="Note" htmlFor={ids.notes}>
          <Textarea id={ids.notes} dir="auto" rows={2} value={notes} maxLength={VERSION_NOTES_MAX} onChange={(e) => setNotes(e.target.value)} className="text-sm" />
        </Field>
        {!fromTrial && (
          <Field label="Start from">
            <SegmentedControl<StartFrom>
              ariaLabel="Start from"
              value={from}
              onChange={setFrom}
              options={[
                ...(live ? [{ value: "live" as const, label: "Live setup" }] : []),
                ...(openIsScenario ? [{ value: "open" as const, label: "This scenario" }] : []),
                { value: "blank", label: "Empty" },
              ]}
            />
          </Field>
        )}
        <FormError>{error}</FormError>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          <Busy on={busy}>Save scenario</Busy>
        </Button>
      </DialogFooter>
    </form>
  );
}

/** The open setup's name and note. */
export function RenameDialog({ open: shown, onOpenChange }: DialogProps) {
  const { open } = useVersion();
  return (
    <Dialog open={shown} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">{shown && open && <RenameForm row={open} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  );
}

function RenameForm({ row, onClose }: { row: VersionRow; onClose: () => void }) {
  const { rename } = useVersion();
  const ids = { name: useId(), notes: useId() };
  const [name, setName] = useState(row.name);
  const [notes, setNotes] = useState(row.notes);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) {
          setError("Give it a name.");
          return;
        }
        // Saved like every edit here: the status beside the menu says so, and retries.
        void rename({ name: name.trim(), notes: notes.trim() });
        onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Name and note</DialogTitle>
      </DialogHeader>
      <div className="space-y-3">
        <Field label="Name" htmlFor={ids.name}>
          <TextField id={ids.name} value={name} onChange={(v) => setName(v.slice(0, VERSION_NAME_MAX))} />
        </Field>
        <Field label="Note" htmlFor={ids.notes}>
          <Textarea id={ids.notes} dir="auto" rows={3} value={notes} maxLength={VERSION_NOTES_MAX} onChange={(e) => setNotes(e.target.value)} className="text-sm" />
        </Field>
        <FormError>{error}</FormError>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">Save</Button>
      </DialogFooter>
    </form>
  );
}

/** Deleting a scenario can't be undone: its name is typed first. */
export function DeleteScenarioDialog({ open: shown, onOpenChange }: DialogProps) {
  const { open, remove } = useVersion();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  if (!open) return null;
  const close = (next: boolean) => {
    if (busy) return;
    setTyped("");
    onOpenChange(next);
  };
  const confirm = async () => {
    setBusy(true);
    const name = open.name;
    const ok = await remove(open.id);
    setBusy(false);
    if (!ok) return;
    toast.success(`Deleted “${name}”`);
    setTyped("");
    onOpenChange(false);
  };
  return (
    <Dialog open={shown} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <ToneDialogTitle tone="destructive">
            Delete &ldquo;<span dir="auto">{open.name}</span>&rdquo;?
          </ToneDialogTitle>
          <DialogDescription>Its prices, offers, targets and plans go for everyone, and can&rsquo;t be brought back. The live setup is not touched.</DialogDescription>
        </DialogHeader>
        <TypeToConfirm phrase={open.name} value={typed} onChange={setTyped} disabled={busy} inputClassName="mt-1 h-8" />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => close(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={busy || !confirmMatches(typed, open.name)} onClick={() => void confirm()}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />}
            Delete scenario
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A window that shows what changes, and (with `onConfirm`) applies it. The refusal shows inline, over the refreshed list. */
export function ChangesDialog({
  open,
  onOpenChange,
  title,
  description,
  changes,
  fromLabel,
  toLabel,
  confirmLabel,
  onConfirm,
}: DialogProps & {
  title: string;
  description?: ReactNode;
  changes: readonly Change[];
  fromLabel: string;
  toLabel: string;
  confirmLabel?: string;
  /** Answers the reason it couldn't, or null. */
  onConfirm?: () => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = (next: boolean) => {
    if (busy) return;
    setError(null);
    onOpenChange(next);
  };
  const confirm = async () => {
    if (!onConfirm) return;
    setBusy(true);
    setError(null);
    const refused = await onConfirm();
    setBusy(false);
    if (refused) setError(refused);
    else onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <ChangesList changes={changes} fromLabel={fromLabel} toLabel={toLabel} />
        <FormError>{error}</FormError>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => close(false)} disabled={busy}>
            {onConfirm ? "Cancel" : "Close"}
          </Button>
          {onConfirm && (
            <Button type="button" onClick={() => void confirm()} disabled={busy}>
              <Busy on={busy}>{confirmLabel}</Busy>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "Make live": what changes for everyone, before it does. */
export function MakeLiveDialog({ open: shown, onOpenChange }: DialogProps) {
  const { stored, live, makeLive } = useVersion();
  const changes = useMemo(() => (shown && live && stored ? describeChanges(live.data, stored.data) : []), [shown, live, stored]);
  if (!stored) return null;
  return (
    <ChangesDialog
      open={shown}
      onOpenChange={onOpenChange}
      title={`Make “${stored.name}” live?`}
      description={
        live && live.id !== stored.id ? (
          <>
            &ldquo;<span dir="auto">{live.name}</span>&rdquo; stays as a scenario.
          </>
        ) : undefined
      }
      changes={changes}
      fromLabel="Live now"
      toLabel="Becomes"
      confirmLabel="Make live"
      onConfirm={async () => {
        const refused = await makeLive(stored.id);
        if (!refused) toast.success(`“${stored.name}” is live`);
        return refused;
      }}
    />
  );
}

/** Two people changed the same thing: nothing is saved until one is chosen. */
export function ClashDialog() {
  const { clash, resolveClash } = useVersion();
  const changes = useMemo<Change[]>(() => {
    if (!clash) return [];
    const { server, mine } = clash;
    const own: Change[] = [];
    if (server.name !== mine.name) own.push({ key: "name", where: "Scenario", what: "Name", from: server.name, to: mine.name });
    if (server.notes !== mine.notes) own.push({ key: "notes", where: "Scenario", what: "Note", from: server.notes || DASH, to: mine.notes || DASH });
    return [...own, ...describeChanges(server.data, mine.data)];
  }, [clash]);
  if (!clash) return null;
  const who = clash.server.updatedByName;
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{SAVE_CONFLICT_MESSAGE}</DialogTitle>
          <DialogDescription>
            Which one stays? {who ? <span dir="auto">{who}&rsquo;s</span> : "Theirs"} is on the left, yours on the right.
          </DialogDescription>
        </DialogHeader>
        <ChangesList changes={changes} fromLabel="Theirs" toLabel="Yours" />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => resolveClash("theirs")}>
            Keep theirs
          </Button>
          <Button type="button" onClick={() => resolveClash("mine")}>
            Keep mine
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface CompareRow {
  key: string;
  name: string;
  live: boolean;
  trial: boolean;
  figures: SetupFigures;
  index: number;
}

/** Every setup side by side: what its plan makes in a month, and its price per product. */
export function CompareDialog({ open: shown, onOpenChange }: DialogProps) {
  return (
    <Dialog open={shown} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Compare setups</DialogTitle>
          <DialogDescription>Each setup&rsquo;s own plan over 30 days, and its price for one unit in SAR.</DialogDescription>
        </DialogHeader>
        {/* A grid item's own minimum is its content: without `min-w-0` the wide
            table made the WINDOW scroll sideways on a phone, title and all. */}
        {shown && (
          <div className="min-w-0">
            <CompareTable />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CompareTable() {
  const { versions, open, isTrial, extras } = useVersion();
  const setups = useMemo(() => {
    const list = [...versions]
      .sort((a, b) => Number(b.liveSince !== null) - Number(a.liveSince !== null))
      .map((v) => ({ key: v.id, name: v.name, live: v.liveSince !== null, trial: false, data: v.data }));
    if (isTrial && open) {
      const at = list.findIndex((s) => s.key === open.id);
      list.splice(at + 1, 0, { key: `${open.id}:trial`, name: open.name, live: false, trial: true, data: open.data });
    }
    return list;
  }, [versions, open, isTrial]);
  const products = useMemo(() => comparedProducts(setups.map((s) => s.data)), [setups]);
  const rows = useMemo<CompareRow[]>(
    () => setups.map((s, index) => ({ key: s.key, name: s.name, live: s.live, trial: s.trial, figures: setupFigures(s.data, extras), index })),
    [setups, extras],
  );
  const num = (v: string) => <span className="tabular-nums">{v}</span>;
  // A setup whose plan sells nothing yet has no month to show: "—", not zero.
  const planned = (r: CompareRow, v: string) => (r.figures.margin === null ? DASH : v);
  const columns: DataColumn<CompareRow>[] = [
    {
      key: "setup",
      label: "Setup",
      pinned: true,
      render: (r) => (
        <span className="flex max-w-full items-center gap-2">
          <span className="truncate" dir="auto" title={r.name}>
            {r.name}
          </span>
          {r.live && <Chip tone="pos">Live</Chip>}
          {r.trial && <Chip tone="warn">Your changes</Chip>}
        </span>
      ),
    },
    { key: "margin", label: "CML %", align: "right", render: (r) => num(pct1(r.figures.margin)) },
    { key: "orders", label: "Orders", align: "right", render: (r) => num(planned(r, int0(r.figures.orders))) },
    { key: "revenue", label: "Net revenue SAR", align: "right", render: (r) => num(planned(r, money0(r.figures.revenue))) },
    {
      key: "adSpend",
      label: "Ad spend",
      align: "right",
      render: (r) => (
        <span className="tabular-nums" title={planned(r, `${money0(r.figures.adSpendSar)} SAR`)}>
          {planned(r, usd0(r.figures.adSpendUsd))}
        </span>
      ),
    },
    ...products.map((p): DataColumn<CompareRow> => ({
      key: `price:${p.key}`,
      label: p.name,
      align: "right",
      render: (r) => num(money2(p.prices[r.index] ?? null)),
    })),
  ];
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_COMPARE, hideable, defaults: hideable });
  return <DataTable<CompareRow> columns={columns} rows={rows} rowKey={(r) => r.key} minWidthClass="min-w-[640px]" {...cols.tableProps} />;
}
