"use client";

import { useId, useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { addHeaderMapping } from "@/app/actions/platform-mapping";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import {
  FIELD_LIST,
  isFieldUnavailableOn,
  type InternalField,
  type Platform,
} from "@/csv/platforms/types";

export function MappingAddForm({
  platform,
}: {
  platform: Platform;
}) {
  const [field, setField] = useState<InternalField>("creative_name");
  const [headerName, setHeaderName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const fieldId = useId();
  const headerId = useId();
  const [isPending, startTransition] = useTransition();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const trimmed = headerName.trim();
    if (!trimmed) return;
    startTransition(async () => {
      const res = await safeAction(() =>
        addHeaderMapping({
          platform,
          internalField: field,
          headerName: trimmed,
        }),
      );
      if (!res.ok) {
        setError(res.error ?? "Couldn't add mapping");
        toastActionFailure(res, "Couldn't add mapping");
        return;
      }
      toast.success(`Added “${trimmed}”`);
      setHeaderName("");
    });
  };

  return (
    <form
      onSubmit={submit}
      className="grid grid-cols-1 items-end gap-3 @2xl/main:grid-cols-[12rem_minmax(0,1fr)_auto] @2xl/main:gap-4"
    >
      <Field label="Internal field" htmlFor={fieldId}>
        <Select value={field} onValueChange={(v) => setField(v as InternalField)}>
          <SelectTrigger id={fieldId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {/* A field the platform can't report isn't offered — mapping a
                header for it would be silently ignored by the pipeline. */}
            {FIELD_LIST.filter((f) => !isFieldUnavailableOn(f.key, platform)).map(
              (f) => (
                <SelectItem key={f.key} value={f.key}>
                  {f.label}
                </SelectItem>
              ),
            )}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Header" htmlFor={headerId}>
        <Input
          id={headerId}
          value={headerName}
          onChange={(e) => setHeaderName(e.target.value)}
          placeholder='Header from your CSV, e.g. "Amount spent (USD)"'
          maxLength={255}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </Field>
      <DisabledReason disabled={!headerName.trim()} reason="Type the header first.">
        <Button type="submit" disabled={isPending || !headerName.trim()}>
          <Plus className="w-4 h-4" />
          Add
        </Button>
      </DisabledReason>
      <FormError id={errorId} className="text-xs @2xl/main:col-span-3">
        {error}
      </FormError>
    </form>
  );
}
