import { describe, expect, it } from "vitest";
import { COMMENT_ANCHOR_TYPES } from "@/lib/comments";
import {
  ACTIVITY_WHO,
  ACTIVITY_WHO_LABEL,
  ANCHOR_FALLBACK_LABEL,
  ANCHOR_TYPE_LABEL,
  activityHref,
  activityQuery,
  activityCommentHref,
  isActivityFiltered,
  type ActivityParams,
} from "@/lib/activity";
import { LIVE_ANCHOR_TYPES } from "@/lib/comments";
import {
  ANCHOR_GATES,
  HOME_GATE,
  PAGE_REFUSAL_GATES,
  firstOpenPage,
  pathGate,
  refusedRoutes,
  viewAnchorRefused,
} from "@/lib/page-gates";
import { activityParamsSchema } from "@/validators/activity";

const DEFAULT: ActivityParams = { who: "all", types: [], q: "", page: 1, comment: null };

describe("labels derive from the vocabulary", () => {
  it("every anchor type has a chip label and a fallback; every who a label", () => {
    for (const type of COMMENT_ANCHOR_TYPES) {
      expect(ANCHOR_TYPE_LABEL[type]).toBeTruthy();
      expect(ANCHOR_FALLBACK_LABEL[type]).toBeTruthy();
    }
    for (const who of ACTIVITY_WHO) expect(ACTIVITY_WHO_LABEL[who]).toBeTruthy();
  });
});

describe("the URL is the state", () => {
  it("the default view is the bare path", () => {
    expect(activityQuery(DEFAULT)).toBe("");
    expect(activityHref(DEFAULT)).toBe("/activity");
  });

  it("writes only what differs from the default, and the schema reads it back", () => {
    const params: ActivityParams = {
      who: "me",
      types: ["creative", "view"],
      q: "hook",
      page: 3,
      comment: null,
    };
    const query = activityQuery(params);
    expect(query).toBe("who=me&types=creative%2Cview&q=hook&page=3");
    expect(
      activityParamsSchema.parse(Object.fromEntries(new URLSearchParams(query))),
    ).toEqual(params);
  });

  it("the schema falls back field by field — never throws, never empties the lot", () => {
    expect(
      activityParamsSchema.parse({
        who: "them",
        types: "creative,bogus",
        page: "x",
        q: ["a", "b"],
      }),
    ).toEqual({ who: "all", types: ["creative"], page: 1, q: "", comment: null });
    expect(activityParamsSchema.parse({})).toEqual(DEFAULT);
    expect(activityParamsSchema.parse({ q: "  needle " }).q).toBe("needle");
  });

  it("Everyone/Mine is not a filter; a type or a search is", () => {
    expect(isActivityFiltered(DEFAULT)).toBe(false);
    expect(isActivityFiltered({ ...DEFAULT, who: "me" })).toBe(false);
    expect(isActivityFiltered({ ...DEFAULT, types: ["view"] })).toBe(true);
    expect(isActivityFiltered({ ...DEFAULT, q: "x" })).toBe(true);
  });
});

describe("refusedRoutes — the pages whose PAGE refuses, not the sidebar's gate", () => {
  it("a member holding nothing is refused every gated page", () => {
    expect(refusedRoutes(() => false)).toEqual(Object.keys(PAGE_REFUSAL_GATES));
  });

  it("users.manage opens Team only", () => {
    expect(refusedRoutes((p) => p === "users.manage")).toEqual(
      Object.keys(PAGE_REFUSAL_GATES).filter((r) => r !== "/admin/users"),
    );
  });

  it("ANY Ads settings tab opens Ads settings (Exclusions left Configuration)", () => {
    expect(refusedRoutes((p) => p === "record.exclude")).toEqual(
      Object.keys(PAGE_REFUSAL_GATES).filter((r) => r !== "/ads-settings"),
    );
  });

  it("an admin — every permission — is refused nowhere", () => {
    expect(refusedRoutes(() => true)).toEqual([]);
  });

  it("the upload pages open to whoever opens what they feed, or can act on them", () => {
    expect(refusedRoutes((p) => p === "open.ads")).not.toContain("/uploads");
    expect(refusedRoutes((p) => p === "upload.import")).not.toContain("/uploads");
    expect(refusedRoutes((p) => p === "open.orders")).not.toContain("/store/uploads");
    expect(refusedRoutes((p) => p === "open.budget_plan")).toEqual(expect.arrayContaining(["/uploads", "/store/uploads", "/budget"]));
  });

  it("the first page someone can open, in menu order", () => {
    expect(firstOpenPage(() => true)).toBe("/");
    // Home opens to whoever could read one of its numbers.
    expect(firstOpenPage((p) => p === "open.insights" || p === "open.price_lab")).toBe("/");
    expect(firstOpenPage((p) => p === "open.library" || p === "open.price_lab")).toBe("/library");
    expect(firstOpenPage((p) => p === "audit.view")).toBe("/admin/audit");
    expect(firstOpenPage(() => false)).toBe("/notifications");
  });

  it("a path is gated by its longest page", () => {
    expect(pathGate("/budget/plan?month=2026-12")).toEqual(["open.budget_plan"]);
    expect(pathGate("/budget")).toEqual(["open.budget_daily"]);
    expect(pathGate("/library/new")).toEqual(["open.library"]);
    expect(pathGate("/overview?dim=creative")).toEqual(["open.overview"]);
    expect(pathGate("/")).toEqual([...HOME_GATE]);
    expect(pathGate("/notifications")).toBeNull();
  });
});

describe("viewAnchorRefused — a refused page's THREAD is refused too", () => {
  // The /api/comments thread and the post path used to answer any brand
  // member for /admin/users — /activity hid it, a direct GET did not.
  it("refuses a view anchor on a page that refuses the holder", () => {
    expect(viewAnchorRefused("view", "/admin/users", () => false)).toBe(true);
    expect(viewAnchorRefused("view", "/admin/audit", (p) => p === "users.manage")).toBe(true);
  });

  it("passes the page's own holders, admins, and every page that doesn't refuse", () => {
    expect(viewAnchorRefused("view", "/admin/users", (p) => p === "users.manage")).toBe(false);
    expect(viewAnchorRefused("view", "/admin/users", () => true)).toBe(false);
    expect(viewAnchorRefused("view", "/notifications", () => false)).toBe(false);
    // A Pricing setup: any one of the module's three pages opens it.
    expect(viewAnchorRefused("ps_version", "v1", () => false)).toBe(true);
    expect(viewAnchorRefused("ps_version", "v1", (p) => p === "open.price_plan")).toBe(false);
    expect(viewAnchorRefused("ps_version", "v1", (p) => p === "price_structure.edit")).toBe(true);
  });

  it("an entity's thread follows its own page", () => {
    expect(viewAnchorRefused("creative", "c1", () => false)).toBe(true);
    expect(viewAnchorRefused("creative", "c1", (p) => p === "open.library")).toBe(false);
    expect(viewAnchorRefused("campaign", "c1", (p) => p === "open.library")).toBe(true);
    expect(viewAnchorRefused("budget_month", "2026-12", (p) => p === "open.budget_plan")).toBe(false);
    // Not an anchor at all (an upload's notification): nothing to refuse.
    expect(viewAnchorRefused("upload_batch", "u1", () => false)).toBe(false);
  });

  it("an old comment on \"/\" was written on the Overview, so it follows the Overview", () => {
    expect(viewAnchorRefused("view", "/", (p) => p === "open.budget_daily")).toBe(true);
    expect(viewAnchorRefused("view", "/", (p) => p === "open.overview")).toBe(false);
  });

  it("every live anchor type has its page", () => {
    expect(Object.keys(ANCHOR_GATES).sort()).toEqual([...LIVE_ANCHOR_TYPES].sort());
  });
});

describe("one comment on its own (?comment=)", () => {
  it("round-trips the id and drops a malformed one", () => {
    const id = "6f1c3c2e-9a7b-4d2e-8f00-1234567890ab";
    expect(activityCommentHref(id)).toBe(`/activity?comment=${id}`);
    expect(activityParamsSchema.parse({ comment: id }).comment).toBe(id);
    expect(activityParamsSchema.parse({ comment: "nope" }).comment).toBeNull();
  });
});
