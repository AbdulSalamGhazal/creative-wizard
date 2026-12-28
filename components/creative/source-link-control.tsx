"use client";

import { useState } from "react";
import { Check, ExternalLink, Link2, Pencil, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/ui/form-error";
import { SOURCE_LINK_PATTERN } from "@/lib/creative-fields";
import { useCan } from "@/components/auth/permissions-context";

/**
 * Compact source-link control for the detail header (below the thumbnail).
 * View = a small "Source" button that opens the link (+ an edit pencil), or an
 * "Add source link" affordance when empty. Editing reveals a small inline
 * input. The link is a field of the card's DRAFT (2026-12-28): Enter, the
 * check or leaving the box puts it in the draft; the card's one Save writes it.
 */
export function SourceLinkControl({
  value,
  onChange,
  error,
}: {
  /** The draft's link ("" or null = none). */
  value: string | null;
  onChange: (next: string | null) => void;
  /** The server's refusal of this link, from the last Save. */
  error?: string | null;
}) {
  const canEdit = useCan("creative.edit");
  const saved = value ?? "";
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(saved);
  const [invalid, setInvalid] = useState(false);

  const open = () => {
    setText(saved);
    setInvalid(false);
    setEditing(true);
  };

  /** Put the typed link in the draft — or say what is wrong and stay open. */
  const commit = () => {
    const cleaned = text.trim();
    if (cleaned !== "" && !SOURCE_LINK_PATTERN.test(cleaned)) {
      setInvalid(true);
      return;
    }
    if (cleaned !== saved) onChange(cleaned || null);
    setEditing(false);
  };

  const cancel = () => {
    setText(saved);
    setInvalid(false);
    setEditing(false);
  };

  // Read-only viewers: show the link if present, no add/edit affordances.
  if (!canEdit) {
    if (!saved) return null;
    return (
      <a
        href={saved}
        target="_blank"
        rel="noopener noreferrer"
        title={saved}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-line bg-surface text-xs text-ink hover:bg-surface-2 transition-colors"
      >
        <ExternalLink className="w-3.5 h-3.5 shrink-0 text-ink-3" />
        Source
      </a>
    );
  }

  if (editing) {
    return (
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <Input
            type="url"
            inputMode="url"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setInvalid(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") cancel();
            }}
            // Leaving the box keeps what was typed (in the draft, not saved);
            // the buttons keep its focus on press, so a click does what it says.
            onBlur={commit}
            placeholder="https://…"
            maxLength={2048}
            autoFocus
            aria-label="Source link"
            aria-invalid={invalid || undefined}
            className="h-8 text-xs"
          />
          <button
            type="button"
            onClick={commit}
            onMouseDown={(e) => e.preventDefault()}
            aria-label="Keep this link"
            className="inline-flex items-center justify-center h-8 w-8 shrink-0 rounded-md border border-line text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={cancel}
            onMouseDown={(e) => e.preventDefault()}
            aria-label="Cancel"
            className="inline-flex items-center justify-center h-8 w-8 shrink-0 rounded-md border border-line text-ink-3 hover:text-neg transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <FormError className="text-[11px]">
          {invalid ? "Must start with http:// or https://" : null}
        </FormError>
      </div>
    );
  }

  if (!saved) {
    return (
      <button
        type="button"
        onClick={open}
        className="inline-flex items-center gap-1.5 text-xs text-ink-3 hover:text-ink transition-colors"
      >
        <Link2 className="w-3.5 h-3.5" />
        Add source link
      </button>
    );
  }

  return (
    <div className="space-y-1">
    <div className="flex items-center gap-1">
      <a
        href={saved}
        target="_blank"
        rel="noopener noreferrer"
        title={saved}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-line bg-surface text-xs text-ink hover:bg-surface-2 transition-colors"
      >
        <ExternalLink className="w-3.5 h-3.5 shrink-0 text-ink-3" />
        Source
      </a>
      <button
        type="button"
        onClick={open}
        aria-label="Edit source link"
        className="inline-flex items-center justify-center h-8 w-8 rounded-md text-ink-3 hover:text-ink hover:bg-surface-2 transition-colors"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
    </div>
    <FormError className="text-[11px]">{error}</FormError>
    </div>
  );
}
