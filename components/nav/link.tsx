"use client";

import NextLink from "next/link";
import { useState, type ComponentProps } from "react";
import { withBrand } from "@/lib/brand-path";
import { useBrandSlug } from "@/lib/brand-nav";

type Props = Omit<ComponentProps<typeof NextLink>, "prefetch"> & {
  /**
   * `"intent"` prepares the page when someone points at, touches or tabs to
   * the link, instead of when it scrolls into view. For every link that
   * REPEATS — a table row, a card in a grid: one request and three queries per
   * creative made scrolling the Ads table a 93-request burst (2026-12-14).
   * A one-off link (the sidebar, a header button) keeps Next's default.
   */
  prefetch?: ComponentProps<typeof NextLink>["prefetch"] | "intent";
};

/**
 * `next/link`, put under this tab's brand (2026-11, lib/brand-path.ts). An
 * app path (`/library`) becomes `/urjwan/library`; anything else — another
 * brand's link, an API or auth path, an external URL — passes untouched.
 * Import it in place of `next/link` (`app/brand-nav.test.ts` insists).
 */
export default function Link({ href, prefetch, onPointerEnter, onFocus, ...rest }: Props) {
  const slug = useBrandSlug();
  const onIntent = prefetch === "intent";
  const [wanted, setWanted] = useState(false);
  const branded =
    typeof href === "string"
      ? withBrand(slug, href)
      : href.pathname
        ? { ...href, pathname: withBrand(slug, href.pathname) }
        : href;
  return (
    <NextLink
      href={branded}
      {...rest}
      // `false` switches Next's own hover prefetch off too, so intent flips the
      // link back to the default, which prepares it at once (it is in view).
      prefetch={onIntent ? (wanted ? null : false) : prefetch}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        if (onIntent) setWanted(true);
      }}
      onFocus={(e) => {
        onFocus?.(e);
        if (onIntent) setWanted(true);
      }}
    />
  );
}
