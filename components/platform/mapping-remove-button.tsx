"use client";

import { useTransition } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { removeHeaderMapping } from "@/app/actions/platform-mapping";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";

export function MappingRemoveButton({ id, headerName }: { id: string; headerName: string }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          const res = await safeAction(() => removeHeaderMapping(id));
          if (!res.ok) {
            toastActionFailure(res, "Couldn't remove");
          } else {
            toast.success("Mapping removed");
          }
        })
      }
      className="h-5 w-5 rounded-full p-0 text-ink-2 hover:text-neg"
      aria-label={`Remove “${headerName}”`}
      title="Remove"
    >
      <X className="w-3 h-3" />
    </Button>
  );
}
