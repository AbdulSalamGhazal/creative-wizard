"use client";

import { useRef, useState, useTransition } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { ToneDialogTitle } from "@/components/ui/dialog-tone";
import { isoDate } from "@/lib/format";
import { createAngle, deleteAngle, renameAngle } from "@/app/actions/angle";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { AngleRow } from "@/db/queries/angles";
import { EmptyState } from "@/components/ui/empty-state";
import { panelClass } from "@/components/ui/panel";

/**
 * Angle vocabulary admin. Add an angle, rename it inline (cascades to every
 * creative carrying it), or delete it (removes the assignment everywhere).
 */
export function AnglesTable({ rows }: { rows: AngleRow[] }) {
  const [isPending, startTransition] = useTransition();

  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [deleting, setDeleting] = useState<AngleRow | null>(null);

  const add = () => {
    const name = newName.trim();
    if (!name) return;
    startTransition(async () => {
      const res = await safeAction(() => createAngle({ name }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't add angle");
        return;
      }
      // The action revalidated: the list arrived re-rendered in its response.
      toast.success(`Added “${name}”`);
      setNewName("");
    });
  };

  const beginEdit = (row: AngleRow) => {
    setEditingId(row.id);
    setEditValue(row.name);
  };
  const cancelEdit = () => {
    setEditingId(null);
    setEditValue("");
  };
  const renaming = useRef(false);
  const saveEdit = (id: string) => {
    const next = editValue.trim();
    // An in-flight guard (W1-13): the Enter key bypassed the disabled button,
    // so a second Enter before the first answer saved twice (a duplicate rename).
    if (!next || renaming.current) return;
    renaming.current = true;
    startTransition(async () => {
      try {
        const res = await safeAction(() => renameAngle(id, next));
        if (!res.ok) {
          toastActionFailure(res, "Couldn't rename angle");
          return;
        }
        toast.success(`Renamed to “${next}”`);
        cancelEdit();
      } finally {
        renaming.current = false;
      }
    });
  };

  const confirmDelete = () => {
    const row = deleting;
    if (!row) return;
    startTransition(async () => {
      const res = await safeAction(() => deleteAngle(row.id));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't delete angle");
        return;
      }
      toast.success(`Deleted “${row.name}”`);
      setDeleting(null);
    });
  };

  return (
    <div className="space-y-6">
      <div className={panelClass()}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className="flex items-start gap-2"
        >
          <div className="flex-1">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New angle name"
              maxLength={64}
            />
          </div>
          <Button type="submit" disabled={isPending || !newName.trim()}>
            <Plus className="w-4 h-4" />
            Add angle
          </Button>
        </form>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No angles yet."
          hint="Add one above, or angles get created when you assign one to a creative."
        />
      ) : (
        <div className="relative overflow-x-auto rounded-lg bg-surface shadow-1">
          <table className="soft-table w-full text-[13px] tabular-nums">
            <thead>
              <tr className="text-left text-label text-ink-2">
                <th className="px-4 py-2.5">Angle</th>
                <th className="px-4 py-2.5 text-right">Creatives</th>
                <th className="px-4 py-2.5">Added</th>
                <th className="px-4 py-2.5 text-right"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const editing = editingId === r.id;
                return (
                  <tr key={r.id}>
                    <td className="px-4 py-2">
                      {editing ? (
                        <Input
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              saveEdit(r.id);
                            } else if (e.key === "Escape") {
                              cancelEdit();
                            }
                          }}
                          maxLength={64}
                          autoFocus
                          className="h-7 w-full min-w-[10rem] max-w-[220px]"
                        />
                      ) : (
                        <span
                          className="block w-max max-w-[10rem] truncate font-semibold text-ink sm:max-w-[22rem]"
                          dir="auto"
                          title={r.name}
                        >
                          {r.name}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right text-ink-2">{r.usage}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-ink-2">{isoDate(r.createdAt)}</td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {editing ? (
                        <span className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => saveEdit(r.id)}
                            disabled={isPending || !editValue.trim()}
                            className="text-pos hover:text-pos"
                          >
                            <Check className="w-3 h-3" />
                            Save
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            aria-label="Cancel rename"
                            onClick={cancelEdit}
                            disabled={isPending}
                            className="text-ink-3 hover:text-ink"
                          >
                            <X className="w-3 h-3" />
                          </Button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => beginEdit(r)}
                            disabled={isPending}
                            className="text-ink-3 hover:text-ink"
                          >
                            <Pencil className="w-3 h-3" />
                            Rename
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            aria-label={`Delete angle ${r.name}`}
                            onClick={() => setDeleting(r)}
                            disabled={isPending}
                            className="text-ink-3 hover:text-neg"
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={deleting !== null}
        onOpenChange={(o) => {
          if (isPending) return; // don't close mid-delete
          if (!o) setDeleting(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <ToneDialogTitle tone="destructive">Delete this angle?</ToneDialogTitle>
            <DialogDescription>
              {deleting && deleting.usage > 0 ? (
                <>
                  <span className="font-medium text-ink">{deleting.name}</span>{" "}
                  will be removed from {deleting.usage} creative
                  {deleting.usage === 1 ? "" : "s"}. This can&apos;t be undone.
                </>
              ) : (
                <>
                  <span className="font-medium text-ink">{deleting?.name}</span>{" "}
                  will be removed. This can&apos;t be undone.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" size="sm" disabled={isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              size="sm"
              onClick={confirmDelete}
              disabled={isPending}
            >
              {isPending ? "Deleting…" : "Delete angle"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
