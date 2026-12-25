"use client";

import { useId } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * THE type-to-confirm field — the last step of an UNRECOVERABLE delete
 * (ux-standards "Economy": preview → acknowledge → type-to-confirm). The two
 * cleanup tools typed DELETE in their own copies of this markup; deleting a
 * creative or a campaign — every one of its records goes — needed only a
 * checkbox (D23, 2026-10). Now one field: type the `phrase` (the entity's own
 * name, or DELETE) and the caller's button unlocks on `confirmMatches`.
 */
export function confirmMatches(typed: string, phrase: string, caseInsensitive = false): boolean {
  const a = typed.trim();
  const b = phrase.trim();
  return caseInsensitive ? a.toUpperCase() === b.toUpperCase() : a === b;
}

export function TypeToConfirm({
  phrase,
  value,
  onChange,
  disabled,
  className,
  inputClassName = "h-8 max-w-[220px]",
}: {
  /** What must be typed — shown in the label, and as the placeholder. */
  phrase: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
}) {
  const id = useId();
  return (
    <Field
      htmlFor={id}
      className={className}
      // One span: the label is a flex row, which would split a long name off
      // the words around it.
      label={
        <span className="leading-snug">
          Type <span className="break-all font-mono text-neg">{phrase}</span> to confirm
        </span>
      }
    >
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={phrase}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        // `Field` owns the gap; a caller's own margin would add to it.
        className={cn(inputClassName, "mt-0")}
      />
    </Field>
  );
}
