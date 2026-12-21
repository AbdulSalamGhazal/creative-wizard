import { describe, expect, it } from "vitest";
import {
  canModerateComments,
  LEGACY_VIEW_PAGES,
  COMMENT_PARAM,
  COMMENT_REACTIONS,
  COMMENT_REACTION_KEYS,
  MENTION_QUERY_MAX,
  activeMentions,
  anchorPathFor,
  buildCommentTarget,
  composerStateAfterSubmit,
  detectMentionQuery,
  insertMentionToken,
  isCommentReaction,
  matchMembers,
  reactionEmoji,
  reactionTooltip,
  highlightMentions,
  isEntityRoute,
  entityShareHref,
  isLegacyViewPage,
  monthAnchorLabel,
  normalizeQuery,
  resolveCommentAnchor,
  rootParentId,
  showViewChip,
  splitCommentRecipients,
  viewLabel,
} from "@/lib/comments";
import { NAV_ITEMS } from "@/components/layout/nav-items";

describe("flat threads", () => {
  it("re-parents a reply-to-a-reply onto the thread's root", () => {
    const root = { id: "root-1", parentId: null };
    const reply = { id: "reply-1", parentId: "root-1" };
    expect(rootParentId(root)).toBe("root-1");
    // The second level never appears: replying to a reply joins its thread.
    expect(rootParentId(reply)).toBe("root-1");
  });
});

describe("who a comment notifies", () => {
  const actor = "u-actor";

  it("mentions win — nobody gets two notifications for one comment", () => {
    const split = splitCommentRecipients({
      actorUserId: actor,
      mentioned: ["u-b"],
      participants: ["u-b", "u-c"],
    });
    expect(split.mention).toEqual(["u-b"]);
    expect(split.reply).toEqual(["u-c"]); // u-b is NOT told twice
  });

  it("never notifies the actor, in either flavour", () => {
    const split = splitCommentRecipients({
      actorUserId: actor,
      mentioned: [actor, "u-b"],
      participants: [actor, "u-c"],
    });
    expect(split.mention).toEqual(["u-b"]);
    expect(split.reply).toEqual(["u-c"]);
  });

  it("a top-level comment with no mentions reaches nobody", () => {
    const split = splitCommentRecipients({
      actorUserId: actor,
      mentioned: [],
      participants: [], // no thread yet
    });
    expect(split.mention).toEqual([]);
    expect(split.reply).toEqual([]);
  });

  it("dedupes repeated ids on both sides", () => {
    const split = splitCommentRecipients({
      actorUserId: actor,
      mentioned: ["u-b", "u-b"],
      participants: ["u-c", "u-c", "u-c"],
    });
    expect(split.mention).toEqual(["u-b"]);
    expect(split.reply).toEqual(["u-c"]);
  });
});

describe("the captured view", () => {
  it("treats two spellings of the same query as one view", () => {
    expect(normalizeQuery("b=2&a=1")).toBe(normalizeQuery("a=1&b=2"));
    expect(normalizeQuery("?a=1")).toBe("a=1");
    expect(normalizeQuery("")).toBe("");
    expect(normalizeQuery(null)).toBe("");
    // An empty value carries no view information.
    expect(normalizeQuery("a=&b=2")).toBe("b=2");
  });

  it("offers the chip only when the stored view differs from the current one", () => {
    expect(showViewChip("from=2026-01-01&to=2026-01-31", "")).toBe(true);
    expect(showViewChip("a=1&b=2", "b=2&a=1")).toBe(false); // the same view
    expect(showViewChip("", "a=1")).toBe(false); // nothing captured
    expect(showViewChip(null, "a=1")).toBe(false);
    expect(showViewChip("a=1", "a=2")).toBe(true);
  });

  it("builds a deep link from the CURRENT path, the captured view and ?comment", () => {
    // A query param, not a hash: the drawer has to READ it to open itself on
    // the comment, and a hash never reaches the router.
    expect(buildCommentTarget("/library/Ad-One", "from=2026-01-01", "c1")).toBe(
      `/library/Ad-One?from=2026-01-01&${COMMENT_PARAM}=c1`,
    );
    expect(buildCommentTarget("/summary", null, "c2")).toBe(`/summary?${COMMENT_PARAM}=c2`);
    // A path with its own query keeps it, and the captured view wins a clash.
    expect(buildCommentTarget("/budget?month=2026-09", "month=2026-08", "c3")).toBe(
      `/budget?month=2026-08&${COMMENT_PARAM}=c3`,
    );
    expect(buildCommentTarget("/budget?month=2026-09", "", "c4")).toBe(
      `/budget?month=2026-09&${COMMENT_PARAM}=c4`,
    );
    // An href is data: anything that isn't an in-app path resolves to nothing.
    expect(buildCommentTarget("https://example.com/evil", "", "c5")).toBeNull();
    expect(buildCommentTarget("//example.com", "", "c6")).toBeNull();
  });
});

describe("old page comments keep their page's name", () => {
  it("labels every nav-listed page, derived from the nav", () => {
    for (const view of LEGACY_VIEW_PAGES) {
      expect(isLegacyViewPage(view.path)).toBe(true);
      expect(viewLabel(view.path)).toBe(view.label);
    }
    for (const item of NAV_ITEMS) {
      const paths = item.children ? item.children.map((c) => c.href) : [item.href];
      for (const path of paths) expect(isLegacyViewPage(path)).toBe(true);
    }
  });

  it("names nothing the nav doesn't offer", () => {
    expect(isLegacyViewPage("/library/Some-Creative")).toBe(false);
    expect(isLegacyViewPage("/notifications")).toBe(false);
    expect(isLegacyViewPage("/activity")).toBe(false);
    expect(viewLabel("/nope")).toBeNull();
  });
});

describe("an entity gets comments only on its own page (2026-11-07)", () => {
  it("knows the entity routes by their path", () => {
    expect(isEntityRoute("/library/Ad-One")).toBe(true);
    expect(isEntityRoute(`/library/${encodeURIComponent("Hero v2 / UGC")}`)).toBe(true);
    // Two levels (2026-11): an ad set's page, and a campaign's (network + name).
    expect(isEntityRoute("/ad-sets/Camp-One")).toBe(true);
    expect(isEntityRoute("/campaigns/meta/Camp-One")).toBe(true);
    expect(isEntityRoute("/budget")).toBe(true);
    expect(isEntityRoute("/landing-pages/ramadan")).toBe(true);
    // A Price Structure version, on every page of the module (2026-11-07).
    for (const page of ["", "/overview", "/plan", "/products", "/targets"]) {
      expect(isEntityRoute(`/price-structure${page}`)).toBe(true);
    }
  });

  it("refuses every list, flow step and other page", () => {
    for (const path of [
      "/library",
      "/library/new",
      "/library/bulk",
      "/campaigns",
      "/campaigns/new",
      // An old ad-set link (one segment) is a redirect, never an entity page.
      "/campaigns/Camp-One",
      "/ad-sets",
      "/budget/plan",
      "/summary",
      "/trends/breakdown",
      "/uploads",
      "/activity",
      "/library/Ad-One/extra",
      "/price-structure/versions",
      "/landing-pages",
      "/landing-pages/ramadan/extra",
    ]) {
      expect(isEntityRoute(path)).toBe(false);
    }
  });
});

describe("which anchor the panel points at", () => {
  const creative = { type: "creative" as const, id: "cr-1" };

  it("is the ENTITY registered on this path", () => {
    expect(
      resolveCommentAnchor({
        pathname: "/library/Ad-One",
        entity: { path: "/library/Ad-One", anchor: creative },
      }),
    ).toEqual(creative);
  });

  it("is nothing for a stale registration or any other page — pages take no comments", () => {
    expect(
      resolveCommentAnchor({
        pathname: "/summary",
        entity: { path: "/library/Ad-One", anchor: creative },
      }),
    ).toBeNull();
    expect(resolveCommentAnchor({ pathname: "/campaigns" })).toBeNull();
    expect(resolveCommentAnchor({ pathname: "/summary" })).toBeNull();
  });
});

describe("anchorPathFor — the one place an anchor becomes a path", () => {
  it("names address creatives and campaigns; a month is its own path", () => {
    expect(anchorPathFor("creative", "id", "Hero v2 / UGC")).toBe("/library/Hero%20v2%20%2F%20UGC");
    // `campaign` is the AD SET (the stored key predates the two levels)…
    expect(anchorPathFor("campaign", "id", "Camp One ➤ Broad (IG)")).toBe(
      `/ad-sets/${encodeURIComponent("Camp One ➤ Broad (IG)")}`,
    );
    // …and `parent_campaign` the CAMPAIGN: network + name, never a guess.
    expect(anchorPathFor("parent_campaign", "id", "Camp One", "meta")).toBe(
      "/campaigns/meta/Camp%20One",
    );
    expect(anchorPathFor("parent_campaign", "id", "Camp One")).toBeNull();
    expect(anchorPathFor("parent_campaign", "id", null, "meta")).toBeNull();
    expect(anchorPathFor("budget_month", "2026-10", null)).toBe("/budget?month=2026-10");
    // A landing page is addressed by its CODE, passed as the name.
    expect(anchorPathFor("landing_page", "id", "lp-2")).toBe("/landing-pages/lp-2");
    expect(anchorPathFor("landing_page", "id", null)).toBeNull();
    // An old page comment leads nowhere — it is read in "All comments".
    expect(anchorPathFor("view", "/summary", null)).toBeNull();
  });

  it("is null when the thing is gone, or the page is no longer one the nav offers", () => {
    expect(anchorPathFor("creative", "id", null)).toBeNull();
    expect(anchorPathFor("campaign", "id", null)).toBeNull();
    expect(anchorPathFor("view", "/no-such-page", null)).toBeNull();
    expect(anchorPathFor("view", "/activity", null)).toBeNull();
  });
});

describe("rendering mentions", () => {
  it("highlights only names that were actually mentioned", () => {
    const segments = highlightMentions("Hey @Ann, ask @Nobody about this", ["Ann"]);
    expect(segments).toEqual([
      { text: "Hey ", mention: false },
      { text: "@Ann", mention: true },
      // A typed "@Nobody" never went through the picker, so it stays plain —
      // which is honest: it notified nobody.
      { text: ", ask @Nobody about this", mention: false },
    ]);
  });

  it("prefers the longest matching name", () => {
    const segments = highlightMentions("cc @Ann Lee please", ["Ann", "Ann Lee"]);
    expect(segments[1]).toEqual({ text: "@Ann Lee", mention: true });
  });

  it("passes a body through untouched when nothing is mentioned", () => {
    expect(highlightMentions("plain text", [])).toEqual([
      { text: "plain text", mention: false },
    ]);
  });
});

describe("anchor labels", () => {
  it("names a budget month the way people say it", () => {
    expect(monthAnchorLabel("2026-09")).toBe("September 2026");
    expect(monthAnchorLabel("nonsense")).toBe("nonsense");
  });
});

describe("inline @ — when the picker opens", () => {
  it("opens at the start of the text and after whitespace", () => {
    expect(detectMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(detectMentionQuery("@an", 3)).toEqual({ start: 0, query: "an" });
    expect(detectMentionQuery("hey @bo", 7)).toEqual({ start: 4, query: "bo" });
    expect(detectMentionQuery("line one\n@ca", 12)).toEqual({ start: 9, query: "ca" });
  });

  it("does NOT open mid-word or inside email-like text", () => {
    expect(detectMentionQuery("abc@", 4)).toBeNull();
    expect(detectMentionQuery("salam@urjwan.com", 16)).toBeNull();
    expect(detectMentionQuery("mail salam@urj", 14)).toBeNull();
  });

  it("closes once the token is left: a space, a caret before the @, or nothing typed", () => {
    expect(detectMentionQuery("@ann ", 5)).toBeNull(); // typed a space
    expect(detectMentionQuery("hi @ann", 2)).toBeNull(); // caret before the @
    expect(detectMentionQuery("", 0)).toBeNull();
    expect(detectMentionQuery("no mention", 10)).toBeNull();
    expect(detectMentionQuery(`@${"a".repeat(MENTION_QUERY_MAX + 1)}`, MENTION_QUERY_MAX + 2)).toBeNull();
  });

  it("reads the token under the CARET, not the end of the text", () => {
    // Editing in the middle of a draft: "@bo" is where the caret is.
    expect(detectMentionQuery("cc @bo and more", 6)).toEqual({ start: 3, query: "bo" });
  });
});

describe("inline @ — inserting and filtering", () => {
  it("replaces the typed @query with the full @Name and a trailing space", () => {
    const text = "hey @an please";
    const token = detectMentionQuery(text, 7)!;
    expect(insertMentionToken(text, token, 7, "Ann Lee")).toEqual({
      text: "hey @Ann Lee  please",
      caret: 13,
    });
  });

  it("matches on name or email, case-insensitively", () => {
    const members = [
      { id: "1", name: "Ann Lee", email: "ann@urjwan.com" },
      { id: "2", name: "Bob", email: "robert@urjwan.com" },
    ];
    expect(matchMembers(members, "ANN").map((m) => m.id)).toEqual(["1"]);
    expect(matchMembers(members, "robert").map((m) => m.id)).toEqual(["2"]);
    expect(matchMembers(members, "").map((m) => m.id)).toEqual(["1", "2"]);
    expect(matchMembers(members, "zed")).toEqual([]);
  });

  it("un-mentions someone whose @Name was deleted before posting", () => {
    const picked = [
      { id: "1", name: "Ann" },
      { id: "2", name: "Bob" },
    ];
    // Both were picked; Bob's token was then deleted from the draft.
    expect(activeMentions("@Ann thoughts?", picked).map((m) => m.id)).toEqual(["1"]);
    expect(activeMentions("no tokens left", picked)).toEqual([]);
  });
});

describe("the reaction vocabulary", () => {
  // The KEYS are stored in `comment_reactions`, so they are effectively schema:
  // renaming one orphans every row that carries it. The emoji is presentation.
  it("is the user's fixed twelve, in order — and the original five keys never change", () => {
    expect(COMMENT_REACTIONS.map((r) => r.emoji).join(" ")).toBe(
      "\u{1F44D} \u{1F44E} \u{2764}\u{FE0F} \u{1F525} \u{1F389} \u{1F602} \u{1F62E} \u{1F622} \u{1F64F} \u{1F440} \u{2705} \u{1F4AF}",
    );
    expect(COMMENT_REACTIONS).toHaveLength(12);
    // Stored keys are schema: the first five keep their exact spelling.
    for (const key of ["up", "heart", "party", "laugh", "wow"]) {
      expect(COMMENT_REACTION_KEYS).toContain(key);
    }
    // …and every key fits `comment_reactions.kind varchar(16)`.
    for (const key of COMMENT_REACTION_KEYS) expect(key.length).toBeLessThanOrEqual(16);
  });

  it("gives every kind an emoji and a label, and no duplicates", () => {
    for (const r of COMMENT_REACTIONS) {
      expect(r.emoji.length).toBeGreaterThan(0);
      expect(r.label.length).toBeGreaterThan(0);
    }
    expect(new Set(COMMENT_REACTIONS.map((r) => r.emoji)).size).toBe(12);
    expect(new Set(COMMENT_REACTION_KEYS).size).toBe(12);
    expect(new Set(COMMENT_REACTIONS.map((r) => r.label)).size).toBe(12);
  });

  it("validates a kind against the vocabulary, deriving it", () => {
    for (const key of COMMENT_REACTION_KEYS) expect(isCommentReaction(key)).toBe(true);
    expect(isCommentReaction("thumbsdown")).toBe(false);
    expect(isCommentReaction("")).toBe(false);
  });

  it("renders a RETIRED kind as its raw key rather than dropping it", () => {
    // Rows outlive catalogs — the same rule `categoryForType` follows.
    expect(reactionEmoji("up")).toBe(COMMENT_REACTIONS[0].emoji);
    expect(reactionEmoji("shrug")).toBe("shrug");
  });

  it("names a few reactors in the tooltip and counts the rest", () => {
    expect(
      reactionTooltip({ kind: "up", count: 1, mine: true, names: ["Sara Khan"] }),
    ).toBe(`Sara Khan reacted ${reactionEmoji("up")}`);
    expect(
      reactionTooltip({ kind: "up", count: 2, mine: false, names: ["Sara", "Omar"] }),
    ).toBe(`Sara and Omar reacted ${reactionEmoji("up")}`);
    expect(
      reactionTooltip({ kind: "heart", count: 9, mine: false, names: ["A", "B", "C"] }),
    ).toBe(`A, B, C and 6 others reacted ${reactionEmoji("heart")}`);
    // No names at hand (a deleted account) still says something true.
    expect(reactionTooltip({ kind: "wow", count: 3, mine: false, names: [] })).toBe(
      `3 people reacted ${reactionEmoji("wow")}`,
    );
  });
});

describe("what the composer keeps after a submit", () => {
  const typed = { body: "half a thought", mentions: [{ id: "u1" }] };

  it("empties the box on success — the create composer stays mounted", () => {
    // The drawer's create composer is NOT remounted after a post (its `key`
    // only changes when `replyTo` does), which is exactly why the sent text
    // used to sit there.
    expect(composerStateAfterSubmit({ ok: true }, typed)).toEqual({
      body: "",
      mentions: [],
    });
  });

  it("KEEPS every character when the submit failed", () => {
    // Losing someone's typed comment to a network blink is the worse bug.
    expect(composerStateAfterSubmit({ ok: false }, typed)).toEqual(typed);
    expect(composerStateAfterSubmit({ ok: false }, typed).mentions).toBe(typed.mentions);
  });
});

describe("which keydown submits the composer (2026-10)", () => {
  const key = (over: Partial<{ key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }>) => ({
    key: "Enter",
    shiftKey: false,
    isComposing: false,
    keyCode: 13,
    ...over,
  });

  it("Enter submits; Shift+Enter breaks the line; other keys never", async () => {
    const { enterSubmits } = await import("@/lib/comments");
    expect(enterSubmits(key({}))).toBe(true);
    expect(enterSubmits(key({ shiftKey: true }))).toBe(false);
    expect(enterSubmits(key({ key: "a", keyCode: 65 }))).toBe(false);
  });

  it("an IME's Enter confirms its candidate — it never posts", async () => {
    const { enterSubmits, isImeKeydown } = await import("@/lib/comments");
    expect(enterSubmits(key({ isComposing: true }))).toBe(false);
    // Safari reports the composition-ending keydown as keyCode 229.
    expect(enterSubmits(key({ keyCode: 229 }))).toBe(false);
    expect(isImeKeydown({ isComposing: true, keyCode: 13 })).toBe(true);
    expect(isImeKeydown({ isComposing: false, keyCode: 13 })).toBe(false);
  });
});

describe("your own post never vanishes on a failed reload (2026-10-20 review)", () => {
  type Row = { id: string; pending?: boolean; body: string };
  it("a sent post takes the stored id and stops being pending", async () => {
    const { markPostSent } = await import("@/lib/comments");
    const rows: Row[] = [{ id: "tmp-1", pending: true, body: "hi" }];
    expect(markPostSent(rows, "tmp-1", "c-9")).toEqual([{ id: "c-9", pending: false, body: "hi" }]);
  });

  it("stays until a load that SHOWS it — and only then goes", async () => {
    const { settleSentPosts } = await import("@/lib/comments");
    const local: Row[] = [
      { id: "c-9", pending: false, body: "sent" },
      { id: "tmp-2", pending: true, body: "still sending" },
    ];
    // A load that predates the post (or a stale cache) doesn't contain it: keep.
    expect(settleSentPosts(local, new Set(["a", "b"]))).toEqual(local);
    // The stored copy is on screen: the local one goes; a pending one stays.
    expect(settleSentPosts(local, new Set(["a", "c-9"]))).toEqual([local[1]]);
  });
});

describe("who may delete someone else's comment (F3)", () => {
  it("admins only — an editor or viewer, whatever they may grant, may not", () => {
    expect(canModerateComments({ role: "admin" })).toBe(true);
    expect(canModerateComments({ role: "editor" })).toBe(false);
    expect(canModerateComments({ role: "viewer" })).toBe(false);
  });
});

describe("entityShareHref — the rail's Copy link (2026-11-21)", () => {
  it("is the entity's own path, never the reader's filters", () => {
    expect(entityShareHref("/library/Ad-One", { type: "creative", id: "c1" })).toBe("/library/Ad-One");
    expect(entityShareHref("/ad-sets/Spring", null)).toBe("/ad-sets/Spring");
    expect(entityShareHref("/campaigns/meta/Spring", null)).toBe("/campaigns/meta/Spring");
    expect(entityShareHref("/landing-pages/LP1", null)).toBe("/landing-pages/LP1");
  });
  it("pins the month or version the page shows", () => {
    expect(entityShareHref("/budget", { type: "budget_month", id: "2026-11" })).toBe("/budget?month=2026-11");
    expect(entityShareHref("/price-structure/plan", { type: "ps_version", id: "v 1" })).toBe(
      "/price-structure/plan?v=v%201",
    );
  });
  it("is null off an entity page", () => {
    expect(entityShareHref("/library", null)).toBeNull();
    expect(entityShareHref("/library/new", null)).toBeNull();
  });
});
