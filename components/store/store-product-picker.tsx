"use client";

import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import Link from "@/components/nav/link";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

export interface StoreProductOption {
  id: string;
  name: string;
}

/**
 * Pick ONE product from Store → Products (2026-12-24): products are created
 * and named there only, and the Library, Pricing and the Ad costs view take
 * them from it. The trigger is the caller's own button; a pick closes the
 * list. The footer is the way out when the product isn't there yet.
 */
export function StoreProductPicker({
  options,
  onPick,
  emptyText = "Every Store product is already here.",
  children,
}: {
  options: readonly StoreProductOption[];
  onPick: (option: StoreProductOption) => void;
  /** What the list says when it has nothing left to offer. */
  emptyText?: string;
  /** The trigger: one button. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        {options.length === 0 ? (
          <p className="px-3 py-3 text-xs text-ink-2">{emptyText}</p>
        ) : (
          <Command filter={(v, search) => (v.toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}>
            <CommandInput placeholder="Search Store products" />
            <CommandList className="max-h-72">
              <CommandEmpty>Nothing found.</CommandEmpty>
              {options.map((o) => (
                <CommandItem
                  key={o.id}
                  value={o.name}
                  onSelect={() => {
                    setOpen(false);
                    onPick(o);
                  }}
                >
                  <span className="truncate text-xs" dir="auto">
                    {o.name}
                  </span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        )}
        <div className="border-t border-line p-1">
          <Link
            href="/store/products"
            className="flex items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-brand hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            <Plus className="size-3.5" aria-hidden />
            New product on Store → Products
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
