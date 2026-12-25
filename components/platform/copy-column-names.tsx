"use client";

import { useTransition } from "react";
import { ChevronDown, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { copyHeaderMappings } from "@/app/actions/platform-mapping";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { int } from "@/lib/format";

/**
 * "Copy column names from…" (2026-12-25, list 1.11): the brands that know a
 * header this one doesn't, and how many. Only adds; hidden when none would.
 */
export function CopyColumnNames({
  brands,
}: {
  brands: Array<{ id: string; name: string; missing: number }>;
}) {
  const [isPending, startTransition] = useTransition();
  if (brands.length === 0) return null;

  const copy = (brand: { id: string; name: string }) =>
    startTransition(async () => {
      const res = await safeAction(() => copyHeaderMappings(brand.id));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't copy the column names");
        return;
      }
      toast.success(`Added ${int(res.added)} column ${res.added === 1 ? "name" : "names"} from ${brand.name}`);
    });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={isPending}>
          <Copy className="h-3.5 w-3.5" />
          {isPending ? "Copying…" : "Copy column names from…"}
          <ChevronDown className="h-3.5 w-3.5 text-ink-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {brands.map((b) => (
          <DropdownMenuItem key={b.id} onSelect={() => copy(b)} className="justify-between gap-6">
            <span dir="auto">{b.name}</span>
            <span className="tabular-nums text-ink-2">{int(b.missing)} new</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
