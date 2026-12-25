import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { crumbsFor, saidByHeader } from "@/components/layout/nav-crumbs";
import { NAV_ITEMS } from "@/components/layout/nav-items";

const words = (path: string) => {
  const { module, page, child } = crumbsFor(path);
  return [module, page?.label, child?.label].filter(Boolean).join(" > ");
};

describe("where a page sits (the header's trail)", () => {
  it("names every page in the menu, under its own group", () => {
    for (const item of NAV_ITEMS)
      for (const at of item.children ?? [item]) {
        const c = crumbsFor(at.href);
        expect([c.module, c.page?.label, c.child], at.href).toEqual([item.group, at.label, null]);
      }
    expect(crumbsFor("/")).toMatchObject({ module: "home", child: null });
  });

  it("names an entity by its name, decoded, and says it is one", () => {
    const c = crumbsFor("/library/URJ%20%D8%B9%D9%88%D8%AF");
    expect(c.child).toEqual({ label: "URJ عود", entity: true });
    expect(c.page?.href).toBe("/library");
    expect(crumbsFor("/campaigns/snapchat/Ramadan").child).toEqual({ label: "Ramadan", entity: true });
    expect(crumbsFor("/library/%E0%A4%A").child?.label).toBe("%E0%A4%A");
  });

  it("puts the pages the menu leaves out under the page that leads to them", () => {
    expect(words("/library/new")).toBe("ads > Library > New creative");
    expect(crumbsFor("/library/new").child?.entity).toBe(false);
    expect(crumbsFor("/store/uploads").module).toBe("store");
    for (const path of ["library/new", "library/bulk", "campaigns/new", "uploads/new", "uploads", "store/uploads/new", "store/uploads", "notifications", "activity", "account/api"])
      expect(existsSync(`app/[brand]/(dashboard)/${path}/page.tsx`), path).toBe(true);
  });

  it("gives a page about the person no module, and an unknown one nothing", () => {
    expect(crumbsFor("/notifications")).toMatchObject({ module: null, page: { label: "Notifications" } });
    expect(crumbsFor("/nowhere")).toEqual({ module: null, page: null, child: null });
  });

  it("hears a kicker the header already shows, and draws any other", () => {
    expect(saidByHeader("Budget")).toBe(true);
    expect(saidByHeader("Analyzers")).toBe(true);
    expect(saidByHeader("Creative")).toBe(false);
  });
});
