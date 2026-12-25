"use client";

import Link from "@/components/nav/link";
import { usePathname } from "@/lib/brand-nav";
import { homeNavItem, visibleNavItems } from "@/components/layout/nav-items";
import { crumbsFor, moduleHue, moduleIcon, moduleLabel } from "@/components/layout/nav-crumbs";
import { cn } from "@/lib/utils";

/**
 * Where you are, in the header: Module › Page › the thing on it. The page is a
 * link while you are on something below it. On a phone the module is its icon
 * alone, and an entity's name is left to the page's own title. Below `lg` the
 * logo and the brand switcher share the row, so an entity's module is its icon
 * there too, and every label can shorten: the row never runs under the buttons.
 */
export function HeaderTitle({ granted }: { granted: string[] }) {
  const pathname = usePathname();
  const { module, page, child } = crumbsFor(pathname);
  if (!page) return null;
  const Icon = module ? moduleIcon(module) : null;
  const canOpen =
    homeNavItem(granted)?.href === page.href ||
    visibleNavItems(granted).some(
      (i) => i.href === page.href || i.children?.some((c) => c.href === page.href),
    );
  const separator = (
    <span aria-hidden className="shrink-0 text-ink-3 max-sm:hidden">
      ›
    </span>
  );

  return (
    <nav
      aria-label="You are here"
      className="flex min-w-0 items-center gap-2 whitespace-nowrap text-sm font-bold"
    >
      {module && Icon && (
        <span className="flex shrink-0 items-center gap-2 text-module-ink" style={moduleHue(module)}>
          <span className="flex h-6.5 w-6.5 items-center justify-center rounded-sm bg-(--mc) text-on-module">
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className={cn(module !== "home" && (child?.entity ? "max-lg:sr-only" : "max-sm:sr-only"))}>{moduleLabel(module)}</span>
        </span>
      )}
      {module !== "home" && (
        <>
          {module && separator}
          {child && canOpen ? (
            <Link
              href={page.href}
              className={cn(
                "truncate text-ink-2 transition-colors hover:text-ink",
                child.entity && "shrink-0 max-sm:sr-only",
              )}
            >
              {page.label}
            </Link>
          ) : (
            <span
              aria-current={child ? undefined : "page"}
              className={cn("truncate", child && "text-ink-2", child?.entity && "max-sm:sr-only")}
            >
              {page.label}
            </span>
          )}
        </>
      )}
      {child && (
        <>
          {separator}
          {/* A name may be Arabic beside Latin labels: its own direction. */}
          <bdi
            dir="auto"
            aria-current="page"
            title={child.label}
            className="min-w-0 truncate max-sm:hidden"
          >
            {child.label}
          </bdi>
        </>
      )}
    </nav>
  );
}
