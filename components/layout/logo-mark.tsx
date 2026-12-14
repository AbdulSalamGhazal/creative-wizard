import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * WIZARD brand logomark — the full-colour `public/logo.webp` (transparent
 * background, trimmed to the artwork; intrinsic 300×165, 2.6× its largest use),
 * shown at its original colours. `unoptimized` is deliberate — the file is
 * already cut to size, and it loads first on every page, so keep it small (the
 * 385 px PNG it replaced was 108 KB, 2026-12-14). Callers size it by HEIGHT (`h-10 w-auto` in the top bar, `h-16` on
 * sign-in); `object-contain` keeps the aspect so it never distorts.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <Image
      src="/logo.webp"
      alt=""
      width={300}
      height={165}
      priority
      unoptimized
      className={cn("object-contain", className)}
    />
  );
}
