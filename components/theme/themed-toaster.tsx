"use client";

import { Toaster } from "sonner";
import { useTheme } from "next-themes";

/**
 * Sonner toaster, driven by the active theme so its base surface matches. The
 * custom
 * classNames use our semantic tokens, which re-tone automatically; the base
 * `theme` still matters for sonner's own defaults (close button, shadows).
 */
export function ThemedToaster() {
  // The RESOLVED theme: `theme` may say "system" (Auto).
  const { resolvedTheme } = useTheme();
  const sonnerTheme = resolvedTheme === "dark" ? "dark" : "light";
  return (
    <Toaster
      theme={sonnerTheme}
      position="top-center"
      // Under the header, never over it.
      offset={{ top: 72 }}
      mobileOffset={{ top: 64 }}
      toastOptions={{
        classNames: {
          toast: "!rounded-xl !border-transparent !bg-ink !text-surface !shadow-2",
          title: "!font-semibold !text-surface",
          description: "!text-surface/75",
          actionButton: "!h-7 !rounded-full !bg-surface/20 !px-3 !font-semibold !text-surface",
          cancelButton: "!h-7 !rounded-full !bg-transparent !px-3 !text-surface/75",
        },
      }}
    />
  );
}
