import { afterEach, describe, expect, it, vi } from "vitest";
import {
  guardedDestination,
  leaveBlocked,
  leaveFreely,
  setLeaveGate,
  staysOnPage,
  type GuardedClick,
} from "./unsaved-guard";

const HERE = "https://creative.urjwan.com/library/Creative%20A?sort=name";

const click = (over: Partial<GuardedClick> = {}): GuardedClick => ({
  href: "https://creative.urjwan.com/library",
  target: "",
  download: false,
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  defaultPrevented: false,
  ...over,
});

describe("guardedDestination — which clicks the unsaved-changes guard stops", () => {
  it("an in-app link to another page is guarded, and the destination keeps its query and hash", () => {
    expect(guardedDestination(click(), HERE)).toBe("/library");
    expect(
      guardedDestination(
        click({ href: "https://creative.urjwan.com/library/Creative%20B?sort=name#notes" }),
        HERE,
      ),
    ).toBe("/library/Creative%20B?sort=name#notes");
  });

  it("passes when nothing navigable was clicked", () => {
    expect(guardedDestination(click({ href: null }), HERE)).toBeNull();
    expect(guardedDestination(click({ defaultPrevented: true }), HERE)).toBeNull();
  });

  it("passes a click that opens a new tab or window — the page stays", () => {
    expect(guardedDestination(click({ metaKey: true }), HERE)).toBeNull();
    expect(guardedDestination(click({ ctrlKey: true }), HERE)).toBeNull();
    expect(guardedDestination(click({ shiftKey: true }), HERE)).toBeNull();
    expect(guardedDestination(click({ altKey: true }), HERE)).toBeNull();
    expect(guardedDestination(click({ button: 1 }), HERE)).toBeNull();
    expect(guardedDestination(click({ target: "_blank" }), HERE)).toBeNull();
    expect(guardedDestination(click({ target: "_self" }), HERE)).toBe("/library");
    expect(guardedDestination(click({ download: true }), HERE)).toBeNull();
  });

  it("passes a cross-origin link (beforeunload covers a real leave) and a malformed one", () => {
    expect(guardedDestination(click({ href: "https://example.com/x" }), HERE)).toBeNull();
    expect(guardedDestination(click({ href: "mailto:a@b.c" }), HERE)).toBeNull();
    expect(guardedDestination(click(), "not a url")).toBeNull();
  });

  it("passes a link to the page we are on — a hash jump or a self link", () => {
    expect(
      guardedDestination(
        click({ href: "https://creative.urjwan.com/library/Creative%20A?sort=name#records" }),
        HERE,
      ),
    ).toBeNull();
    expect(
      guardedDestination(click({ href: "https://creative.urjwan.com/library/Creative%20A?sort=name" }), HERE),
    ).toBeNull();
  });

  it("a different query on the same path is a navigation (a filter change re-renders)", () => {
    expect(
      guardedDestination(
        click({ href: "https://creative.urjwan.com/library/Creative%20A?sort=spend" }),
        HERE,
      ),
    ).toBe("/library/Creative%20A?sort=spend");
  });
});

describe("a strict guard — the page keeps its draft across its own query changes", () => {
  it("a link that only changes the query passes (the dates, a sort); another page is still guarded", () => {
    const sameQuery = click({ href: "https://creative.urjwan.com/library/Creative%20A?from=2026-12-01" });
    expect(guardedDestination(sameQuery, HERE)).toBe("/library/Creative%20A?from=2026-12-01");
    expect(guardedDestination(sameQuery, HERE, true)).toBeNull();
    expect(guardedDestination(click(), HERE, true)).toBe("/library");
  });

  it("staysOnPage: same path whatever the query or hash; another path, origin or junk does not", () => {
    expect(staysOnPage("/library/Creative%20A?from=2026-12-01#x", HERE)).toBe(true);
    expect(staysOnPage("/library", HERE)).toBe(false);
    expect(staysOnPage("/library/Creative%20B", HERE)).toBe(false);
    expect(staysOnPage("https://example.com/library/Creative%20A", HERE)).toBe(false);
    expect(staysOnPage("http://[bad", "nope")).toBe(false);
  });
});

describe("the leave gate — navigations no link click announces (⌘K, the brand switch, a shortcut)", () => {
  afterEach(() => setLeaveGate(null));

  it("with no dirty page nothing is blocked", () => {
    expect(leaveBlocked("/library")).toBe(false);
  });

  it("a registered gate decides, and is told where the navigation was going", () => {
    const gate = vi.fn((href: string) => href !== "/stay");
    setLeaveGate(gate);
    expect(leaveBlocked("/urjwan/library")).toBe(true);
    expect(gate).toHaveBeenCalledWith("/urjwan/library");
    expect(leaveBlocked("/stay")).toBe(false);
  });

  it("leaveFreely passes the gate once — the guard's own navigation, a rename, a delete — then it guards again", () => {
    const gate = vi.fn(() => true);
    setLeaveGate(gate);
    let blocked: boolean | null = null;
    leaveFreely(() => {
      blocked = leaveBlocked("/library");
    });
    expect(blocked).toBe(false);
    expect(gate).not.toHaveBeenCalled();
    expect(leaveBlocked("/library")).toBe(true);
  });

  it("a navigation that throws does not leave the gate open", () => {
    setLeaveGate(() => true);
    expect(() =>
      leaveFreely(() => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(leaveBlocked("/library")).toBe(true);
  });
});
