import { LogoMark } from "@/components/layout/logo-mark";
import { BrandWordmark } from "@/components/layout/brand-wordmark";

/**
 * The (auth) group's brand row — the Wizard mark and wordmark at the top of the
 * card — shared by sign-in and OAuth consent (R-109): a person arriving from
 * an external MCP client needs to recognise whose app is asking, so the
 * permission screen wears the same brand as the sign-in it follows.
 */
export function AuthBrandHeader() {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark className="h-10 w-10" />
      <BrandWordmark className="text-xl leading-none" />
    </div>
  );
}
