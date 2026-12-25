"use client";

import { useState, useTransition } from "react";
import { Check, Edit3, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { Textarea } from "@/components/ui/textarea";
import { updateCreativeNotes } from "@/app/actions/creative";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { useCan } from "@/components/auth/permissions-context";

const MAX = 5000;

/** The notes field of the creative's details card. */
export function NotesPanel({
  creativeId,
  initialNotes,
}: {
  creativeId: string;
  initialNotes: string | null;
}) {
  const canEdit = useCan("creative.edit");
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(initialNotes ?? "");
  const [saved, setSaved] = useState(initialNotes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const save = () => {
    setError(null);
    // Nothing changed: finishing just closes the editor.
    if (value === saved) {
      setEditing(false);
      return;
    }
    if (value.length > MAX) return;
    startTransition(async () => {
      const res = await safeAction(() => updateCreativeNotes(creativeId, value));
      if (!res.ok) {
        // Still editing: the typed notes stay in the box (W2-2).
        setError(res.error ?? "Couldn't save notes");
        toastActionFailure(res, "Notes not saved");
        return;
      }
      setSaved(value);
      setEditing(false);
      toast.success("Notes saved");
    });
  };

  const cancel = () => {
    setValue(saved);
    setEditing(false);
    setError(null);
  };

  if (!editing) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h2 className="text-label text-ink-2">Notes</h2>
          {canEdit && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setEditing(true)}
              className="text-ink-2 hover:text-ink"
            >
              <Edit3 className="w-3 h-3" />
              Edit
            </Button>
          )}
        </div>
        {saved ? (
          <p className="whitespace-pre-wrap break-words rounded-md bg-surface-2 px-3 py-2.5 text-sm text-ink" dir="auto">{saved}</p>
        ) : (
          <p className="text-sm text-ink-2">
            No notes yet — add hooks, variations, briefs, or links.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <h2 className="text-label text-ink-2">Edit notes</h2>
        <span
          className={
            value.length > MAX
              ? "text-[11px] text-neg tabular-nums"
              : "text-[11px] text-ink-2 tabular-nums"
          }
        >
          {value.length} / {MAX}
        </span>
      </div>
      {/* Notes save on their own when the user finishes — clicking away or
          Done (2026-12, Ads list 4.8); Escape or Cancel throws the edit away. */}
      <Textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        // Leaving the box saves; Cancel and Done keep its focus on press
        // (their onMouseDown), so a click on either does what it says.
        onBlur={() => {
          if (!isPending) save();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
        }}
        className="min-h-[160px]"
        autoFocus
        aria-label="Notes"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "notes-error" : undefined}
      />
      <FormError id="notes-error" className="text-[11px]">{error}</FormError>
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" type="button" onClick={cancel} disabled={isPending} onMouseDown={(e) => e.preventDefault()}>
          <X className="w-3 h-3" />
          Cancel
        </Button>
        <Button
          type="button"
          onClick={save}
          disabled={isPending || value.length > MAX}
          onMouseDown={(e) => e.preventDefault()}
        >
          <Check className="w-3 h-3" />
          {isPending ? "Saving…" : "Done"}
        </Button>
      </div>
    </div>
  );
}
