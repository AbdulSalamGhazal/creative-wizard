import { describe, expect, it } from "vitest";
import { changedLabels, diffCreativeDraft, type CreativeDraft } from "./creative-draft";

const SAVED: CreativeDraft = {
  name: "A",
  productId: "p1",
  type: "video",
  thumbnailUrl: null,
  launchDate: "2026-11-18",
  priority: 3,
  stages: ["Awareness", "Activation"],
  angles: ["Gift", "Unboxing"],
  notes: "",
  sourceLink: null,
};

describe("the creative page's draft — what the next Save carries", () => {
  it("an untouched draft carries nothing, so no bar shows and nothing asks on leaving", () => {
    expect(diffCreativeDraft({ ...SAVED }, SAVED)).toEqual({});
    expect(changedLabels({})).toEqual([]);
  });

  it("carries ONLY the fields that differ", () => {
    const patch = diffCreativeDraft({ ...SAVED, name: "B", priority: 2, notes: "hook first" }, SAVED);
    expect(patch).toEqual({ name: "B", priority: 2, notes: "hook first" });
  });

  it("stage and angles compare as sets: the same picks in another order are no change", () => {
    const draft = { ...SAVED, stages: ["Activation", "Awareness"], angles: ["Unboxing", "Gift"] };
    expect(diffCreativeDraft(draft, SAVED)).toEqual({});
    expect(diffCreativeDraft({ ...SAVED, angles: ["Gift", "Unboxing", "Ramadan"] }, SAVED)).toEqual({
      angles: ["Gift", "Unboxing", "Ramadan"],
    });
  });

  it("putting a field back to its saved value un-changes it", () => {
    const edited = { ...SAVED, priority: 1 };
    expect(diffCreativeDraft({ ...edited, priority: 3 }, SAVED)).toEqual({});
  });

  it("clearing is a change: the picture, the date, the link and the priority go as null", () => {
    const saved = { ...SAVED, thumbnailUrl: "https://x/y.webp", sourceLink: "https://x" };
    const patch = diffCreativeDraft(
      { ...saved, thumbnailUrl: null, launchDate: null, priority: null, sourceLink: null },
      saved,
    );
    expect(patch).toEqual({ thumbnailUrl: null, launchDate: null, priority: null, sourceLink: null });
  });

  it("names the changed fields as the user reads them, in the card's order", () => {
    const patch = diffCreativeDraft(
      { ...SAVED, notes: "x", angles: [], name: "B", thumbnailUrl: "https://x/y.webp", productId: "p2" },
      SAVED,
    );
    expect(changedLabels(patch)).toEqual(["Name", "Picture", "Product", "Angles", "Notes"]);
  });
});
