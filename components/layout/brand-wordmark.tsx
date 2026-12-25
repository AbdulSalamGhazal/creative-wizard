import { cn } from "@/lib/utils";

/** The "wizard" wordmark: lowercase, extrabold, tight. Sized by the caller. */
export function BrandWordmark({ className }: { className?: string }) {
  return (
    <span className={cn("select-none font-sans font-extrabold tracking-[-0.03em] text-ink", className)}>
      wizard
    </span>
  );
}
