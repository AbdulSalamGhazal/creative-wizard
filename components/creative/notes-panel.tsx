"use client";

import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { NOTES_MAX } from "@/lib/creative-fields";

/**
 * The notes field of the creative's details card. It is a field of the card's
 * draft (2026-12-28): typing changes the draft, the card's one Save writes it.
 * A viewer who cannot edit reads the notes as text.
 */
export function NotesPanel({
  value,
  onChange,
  canEdit,
  tip,
  error,
}: {
  value: string;
  onChange: (next: string) => void;
  canEdit: boolean;
  /** Beside the label — the card's "not saved yet" dot. */
  tip?: React.ReactNode;
  error?: string | null;
}) {
  if (!canEdit) {
    return (
      <div className="space-y-1.5">
        <h2 className="text-xs font-semibold text-ink-2">Notes</h2>
        {value ? (
          <p className="whitespace-pre-wrap break-words rounded-md bg-surface-2 px-3 py-2.5 text-sm text-ink" dir="auto">
            {value}
          </p>
        ) : (
          <p className="text-sm text-ink-2">No notes yet.</p>
        )}
      </div>
    );
  }

  const over = value.length > NOTES_MAX;
  return (
    <Field
      label="Notes"
      tip={tip}
      // The count appears only near the limit: until then it is noise.
      aside={
        value.length > NOTES_MAX * 0.9 ? (
          <span className={over ? "text-[11px] text-neg tabular-nums" : "text-[11px] text-ink-2 tabular-nums"}>
            {value.length} / {NOTES_MAX}
          </span>
        ) : undefined
      }
      error={over ? `Notes too long (${NOTES_MAX} characters at most).` : error}
    >
      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Hooks, variations, briefs, links"
        dir="auto"
        className="min-h-[72px]"
      />
    </Field>
  );
}
