import type { ReactNode } from "react";
import { LogoMark } from "@/components/layout/logo-mark";
import { BrandWordmark } from "@/components/layout/brand-wordmark";

/**
 * The (auth) group's brand block — the Wizard mark and wordmark above the
 * card — shared by sign-in and OAuth consent (R-109): a person arriving from
 * an external MCP client needs to recognise whose app is asking, so the
 * permission screen wears the same brand as the sign-in it follows.
 */
export function AuthBrandHeader({ kicker }: { kicker?: ReactNode }) {
  return (
    <div className="space-y-3 text-center">
      <div className="flex items-center justify-center gap-3">
        <LogoMark className="h-12 w-12" />
        <BrandWordmark className="text-3xl leading-none" />
      </div>
      {kicker && <div className="text-sm text-ink-2">{kicker}</div>}
    </div>
  );
}
