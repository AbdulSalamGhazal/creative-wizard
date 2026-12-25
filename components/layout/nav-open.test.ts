import { describe, expect, it } from "vitest";
import {
  initialOpen,
  navOpenCookie,
  navOpenCookieName,
  openOnArrival,
  parseNavOpen,
  toggleGroup,
} from "@/components/layout/nav-open";

describe("the menu's open groups (Studio, 2026-12-25)", () => {
  it("open and close independently", () => {
    expect(toggleGroup(["ads"], "store")).toEqual(["ads", "store"]);
    expect(toggleGroup(["ads", "store"], "ads")).toEqual(["store"]);
  });

  it("round-trip through the person's own cookie, every group closed included", () => {
    const value = (cookie: string) => cookie.split(";")[0]!.split("=")[1];
    expect(navOpenCookie("u1", ["ads", "store"])).toMatch(
      new RegExp(`^${navOpenCookieName("u1")}=ads\\.store; path=/;`),
    );
    expect(parseNavOpen(value(navOpenCookie("u1", ["ads", "store"])))).toEqual(["ads", "store"]);
    expect(parseNavOpen(value(navOpenCookie("u1", [])))).toEqual([]);
    expect(navOpenCookieName("u1")).not.toBe(navOpenCookieName("u2"));
  });

  it("read an unknown or missing cookie as no choice", () => {
    expect(parseNavOpen(undefined)).toBeNull();
    expect(parseNavOpen("")).toBeNull();
    expect(parseNavOpen("gone.<b>")).toBeNull();
    expect(parseNavOpen("gone.budget")).toEqual(["budget"]);
  });

  it("arriving on a page opens its group and closes none", () => {
    expect(openOnArrival(["store"], "ads")).toEqual(["store", "ads"]);
    const same = ["store"] as const;
    expect(openOnArrival(same, "store")).toBe(same);
    expect(openOnArrival(same, null)).toBe(same);
  });

  it("a first visit opens the page's group, or the first on a page of none", () => {
    expect(initialOpen(null, "budget", "ads")).toEqual(["budget"]);
    expect(initialOpen(null, null, "ads")).toEqual(["ads"]);
    expect(initialOpen(null, null, null)).toEqual([]);
    expect(initialOpen([], null, "ads")).toEqual([]);
    expect(initialOpen(["store"], "ads", "ads")).toEqual(["store", "ads"]);
  });
});
