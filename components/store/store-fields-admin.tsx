"use client";

import { useState } from "react";
import { Check, Lock, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useNavTransition } from "@/lib/nav-progress";
import {
  createStoreField,
  updateStoreField,
  deleteStoreField,
} from "@/app/actions/store-field";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { StoreField, StoreFieldType } from "@/store/fields";
import { Chip } from "@/components/ui/chip";
import { Callout } from "@/components/ui/callout";
import { STORE_CARD_TITLE } from "@/components/store/store-card";
import { panelClass } from "@/components/ui/panel";

/**
 * Admin config for the Store module's order fields — THREE tiers, and the UI
 * has to show all three or it offers controls the server refuses:
 *
 *  - CORE (the 3 identity columns): locked; only label + headers are editable.
 *  - SYSTEM-REQUIRED (`utm_source`, `channel`): can't be deleted or
 *    un-required, but their values live in `attributes` like any custom field.
 *    Label + headers stay editable.
 *  - CUSTOM: fully editable and deletable (deleting keeps existing data).
 *
 * The tier comes off `field.systemRequired` / `field.core`, both derived in the
 * query layer from `store/fields.ts` — nothing here re-lists the keys.
 */
export function StoreFieldsAdmin({ fields }: { fields: StoreField[] }) {
  // Tier order: core, then system-required, then custom. `sort_order` can't be
  // relied on — a field PROMOTED into the system tier by migration 0046 kept
  // whatever order it already had. Stable within each tier.
  const tier = (f: StoreField) => (f.core ? 0 : f.systemRequired ? 1 : 2);
  const ordered = [...fields].sort((a, b) => tier(a) - tier(b));

  return (
    <div className="max-w-3xl space-y-4">
      <div className={panelClass()}>
        <NewFieldForm />
      </div>
      <div className="divide-y divide-line rounded-lg bg-surface px-1 shadow-1">
        {ordered.map((f) => (
          <FieldRow key={f.id} field={f} />
        ))}
      </div>
      <p className="px-1 text-xs text-ink-2">
        Headers are matched case-insensitively (after trimming). Mapping is
        explicit — a required field with no matching header fails the upload.
        Every field is available in the Orders table&rsquo;s Columns menu, where
        each viewer chooses what to show.
      </p>
    </div>
  );
}

function HeadersEditor({
  headers,
  onChange,
  disabled,
}: {
  headers: string[];
  onChange: (h: string[]) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    if (!headers.some((h) => h.toLowerCase() === v.toLowerCase())) {
      onChange([...headers, v]);
    }
    setDraft("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {headers.map((h) => (
        <span
          key={h}
          className="inline-flex h-6 items-center gap-1 rounded-sm border border-line bg-surface-2 pl-2 pr-1 text-[11px]"
        >
          <span className="font-mono text-ink">{h}</span>
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange(headers.filter((x) => x !== h))}
              className="text-ink-3 hover:text-neg"
              aria-label={`Remove header ${h}`}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      {!disabled && (
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
          placeholder="Add header…"
          className="h-6 w-28 rounded-sm border border-line bg-transparent px-2 text-[11px] focus:border-brand focus:outline-none"
        />
      )}
    </div>
  );
}

function FieldRow({ field }: { field: StoreField }) {
  // Locked tiers: no delete, no Required toggle. The server enforces both
  // (app/actions/store-field.ts) — this is the UI telling the same truth.
  const locked = field.core || field.systemRequired;
  const [isPending, startTransition] = useNavTransition();
  const [label, setLabel] = useState(field.label);
  const [required, setRequired] = useState(field.required);
  const [headers, setHeaders] = useState<string[]>(field.headers);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const dirty =
    label !== field.label ||
    required !== field.required ||
    JSON.stringify(headers) !== JSON.stringify(field.headers);

  function save() {
    startTransition(async () => {
      const res = await safeAction(() =>
        updateStoreField({
          id: field.id,
          label: label.trim(),
          required,
          headers,
        }),
      );
      if (!res.ok) {
        toastActionFailure(res, "Couldn't save");
        return;
      }
      // The action revalidated: the saved field arrived in its response.
      toast.success("Saved");
    });
  }

  function remove() {
    startTransition(async () => {
      const res = await safeAction(() => deleteStoreField(field.id));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't delete");
        return;
      }
      toast.success(`Deleted “${field.label}”`);
      setConfirmDelete(false);
    });
  }

  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          disabled={isPending}
          className="h-7 min-w-0 flex-1 rounded-sm border-b border-transparent bg-transparent text-sm font-medium text-ink hover:border-line focus:border-brand focus:outline-none"
        />
        <span className="font-mono text-xs text-ink-2">{field.key}</span>
        <Chip className="capitalize">{field.type}</Chip>
        {locked ? (
          <Chip
            title={
              field.core
                ? "One of the three core identity columns."
                : "Required in every upload file; can't be deleted."
            }
          >
            <Lock />
            {field.core ? "System field" : "System field — required in uploads"}
          </Chip>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            disabled={isPending}
            className="text-ink-3 hover:text-neg"
            aria-label={`Delete ${field.label}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <span className="text-xs text-ink-2">Headers:</span>
        <HeadersEditor headers={headers} onChange={setHeaders} disabled={isPending} />
      </div>

      {!locked && (
        <div className="flex flex-wrap items-center gap-4 text-xs text-ink-2">
          <Toggle label="Required" on={required} onToggle={() => setRequired((v) => !v)} disabled={isPending} />
        </div>
      )}
      {field.core && (
        <p className="text-xs text-ink-2">
          Always required. Only the label + headers are editable.
        </p>
      )}
      {field.systemRequired && (
        <p className="text-xs text-ink-2">
          Always in the upload file — blank values are allowed and counted. Only
          the label + headers are editable.
        </p>
      )}

      {dirty && (
        <div className="flex items-center gap-2">
          <Button type="button" size="xs" onClick={save} disabled={isPending}>
            Save
          </Button>
        </div>
      )}

      <Dialog open={confirmDelete} onOpenChange={(o) => !isPending && setConfirmDelete(o)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete field</DialogTitle>
            <DialogDescription>
              &ldquo;{field.label}&rdquo; will stop validating and displaying. Values
              already stored on existing orders are KEPT (just no longer shown). You
              can re-add a field with the same name later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={remove} disabled={isPending}>
              Delete field
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Toggle({
  label,
  on,
  onToggle,
  disabled,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onToggle}
      disabled={disabled}
      className="flex items-center gap-1.5 hover:text-ink disabled:opacity-60"
    >
      <span
        className={cn(
          "flex size-[18px] shrink-0 items-center justify-center rounded-xs border-[1.5px]",
          on ? "border-transparent bg-primary text-primary-foreground" : "border-line-2",
        )}
        aria-hidden
      >
        {on && <Check className="size-3" />}
      </span>
      {label}
    </button>
  );
}

function NewFieldForm() {
  const [isPending, startTransition] = useNavTransition();
  const [label, setLabel] = useState("");
  const [type, setType] = useState<StoreFieldType>("text");
  const [required, setRequired] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await safeAction(() =>
        createStoreField({ label: label.trim(), type, required, headers }),
      );
      if (!res.ok) {
        // The form keeps the typed label, type and headers, and says why
        // inline — where the person is looking (ui-system).
        toastActionFailure(res, "Couldn't create field", { inline: setError });
        return;
      }
      toast.success(`Added “${label.trim()}”`);
      setLabel("");
      setType("text");
      setRequired(false);
      setHeaders([]);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <h2 className={STORE_CARD_TITLE}>Add a custom field</h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
        <div className="space-y-1.5">
          <Label htmlFor="new-field-label">Label</Label>
          <Input
            id="new-field-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Status"
            maxLength={64}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="new-field-type">Type</Label>
          <Select value={type} onValueChange={(v) => setType(v as StoreFieldType)}>
            <SelectTrigger id="new-field-type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="text">Text</SelectItem>
              <SelectItem value="number">Number</SelectItem>
              <SelectItem value="date">Date</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1.5" role="group" aria-labelledby="new-field-headers">
        <Label id="new-field-headers">Accepted file headers</Label>
        <HeadersEditor headers={headers} onChange={setHeaders} />
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-ink-2">
        <Toggle label="Required" on={required} onToggle={() => setRequired((v) => !v)} />
      </div>
      <Button type="submit" size="sm" disabled={isPending || !label.trim()}>
        <Plus className="h-3.5 w-3.5" />
        Add field
      </Button>
      {error && <Callout role="alert">{error}</Callout>}
    </form>
  );
}
