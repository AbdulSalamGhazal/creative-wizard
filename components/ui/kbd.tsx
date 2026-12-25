import { cn } from "@/lib/utils";

/**
 * A keyboard key, printed — ONE look for every place a key is shown (the ⌘K
 * trigger, the shortcut hint strip, the "?" list). Pass the key's text:
 * `<Kbd>B</Kbd>`. Decorative to a screen reader only where the sentence
 * around it already says the key.
 */
export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex min-w-5 items-center justify-center rounded-xs bg-surface-3 px-1.5 py-1 text-[11px] font-semibold leading-none text-ink-2",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
