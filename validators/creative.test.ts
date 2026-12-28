import { describe, expect, it } from "vitest";
import {
  creativeCreateSchema,
  creativePatchSchema,
  LANDING_MARKER_NAME_ERROR,
  prioritySchema,
} from "@/validators/creative";

// Priority is the team's MANUAL 1..3 importance judgment (null = unrated).
// It must reject anything that isn't an integer 1, 2, 3, or null — no 0 (unrated
// is null, never a numeric 0), no out-of-range, no fractional, no string coercion.
describe("prioritySchema", () => {
  it("accepts 1, 2, 3 and null", () => {
    for (const v of [1, 2, 3, null]) {
      const res = prioritySchema.safeParse(v);
      expect(res.success, `expected ${v} to be valid`).toBe(true);
      if (res.success) expect(res.data).toBe(v);
    }
  });

  it("rejects 0 (unrated is null, not a numeric 0)", () => {
    expect(prioritySchema.safeParse(0).success).toBe(false);
  });

  it("rejects out-of-range (4) and fractional (1.5)", () => {
    expect(prioritySchema.safeParse(4).success).toBe(false);
    expect(prioritySchema.safeParse(1.5).success).toBe(false);
  });

  it("does not coerce a numeric string (\"2\" rejected)", () => {
    expect(prioritySchema.safeParse("2").success).toBe(false);
  });

  it("rejects undefined (the field is .optional() only at the patch layer)", () => {
    expect(prioritySchema.safeParse(undefined).success).toBe(false);
  });
});

// ── The detail page's patch ──────────────────────────────────────────────────
// Regression: the "something to update?" refine was a hand-written field list
// and `stages` was never added, so a stage-ONLY patch failed with "No fields
// to update." The refine is derived now; these tests pin it per field.
describe("creativePatchSchema", () => {
  const id = "11111111-1111-4111-8111-111111111111";

  /** One valid value per updatable field — each is sent ALONE below. */
  const SAMPLES: Record<string, unknown> = {
    name: "URJ_VID_001",
    productId: "22222222-2222-4222-8222-222222222222",
    type: "video",
    thumbnailUrl: "https://abc123.public.blob.vercel-storage.com/thumbnails/t.webp",
    launchDate: "2026-09-01",
    priority: 2,
    stages: ["Retargeting"],
    angles: ["ugc"],
    notes: "hook first",
    sourceLink: "https://drive.example.com/a",
  };

  it("has a sample for EVERY field — a new field must be tested alone too", () => {
    const fields = Object.keys(creativePatchSchema.innerType().shape).filter((k) => k !== "id");
    expect(Object.keys(SAMPLES).sort()).toEqual(fields.sort());
  });

  it("accepts a stages-only patch (the bug)", () => {
    const res = creativePatchSchema.safeParse({ id, stages: ["Awareness"] });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.stages).toEqual(["Awareness"]);
  });

  it("accepts clearing stages alone ([] = unassigned)", () => {
    expect(creativePatchSchema.safeParse({ id, stages: [] }).success).toBe(true);
  });

  // N/A (2026-09) travels the SAME path — and its exclusivity holds here too.
  it("accepts an N/A-only patch, and rejects N/A mixed with a funnel stage", () => {
    const na = creativePatchSchema.safeParse({ id, stages: ["N/A"] });
    expect(na.success).toBe(true);
    if (na.success) expect(na.data.stages).toEqual(["N/A"]);

    expect(creativePatchSchema.safeParse({ id, stages: ["N/A", "Awareness"] }).success).toBe(
      false,
    );
  });

  it.each(Object.entries(SAMPLES))("accepts %s alone", (field, value) => {
    const res = creativePatchSchema.safeParse({ id, [field]: value });
    expect(res.success).toBe(true);
  });

  it("a thumbnail is an uploaded image or nothing — data: and http: are refused (W1-13)", () => {
    for (const thumbnailUrl of ["data:image/png;base64,AAAA", "http://x.public.blob.vercel-storage.com/t.webp", "https://example.com/t.jpg"]) {
      expect(creativePatchSchema.safeParse({ id, thumbnailUrl }).success, thumbnailUrl).toBe(false);
    }
  });

  it("accepts an explicit null where a field allows it (it IS an update)", () => {
    expect(creativePatchSchema.safeParse({ id, priority: null }).success).toBe(true);
    expect(creativePatchSchema.safeParse({ id, thumbnailUrl: null }).success).toBe(true);
    expect(creativePatchSchema.safeParse({ id, launchDate: null }).success).toBe(true);
  });

  // Manual save (2026-12-28): notes and the link ride the patch.
  it("notes and the source link: blank or null CLEARS (it is an update), absent is untouched", () => {
    const cleared = creativePatchSchema.safeParse({ id, notes: "", sourceLink: "   " });
    expect(cleared.success).toBe(true);
    if (cleared.success) expect(cleared.data).toMatchObject({ notes: null, sourceLink: null });
    expect(creativePatchSchema.safeParse({ id, notes: null }).success).toBe(true);
    expect(creativePatchSchema.safeParse({ id, sourceLink: null }).success).toBe(true);
    const other = creativePatchSchema.safeParse({ id, priority: 1 });
    if (other.success) {
      expect(other.data.notes).toBeUndefined();
      expect(other.data.sourceLink).toBeUndefined();
    }
  });

  it("a source link is trimmed and must be http(s); notes stop at 5000", () => {
    const ok = creativePatchSchema.safeParse({ id, sourceLink: "  https://drive.example.com/a " });
    expect(ok.success && ok.data.sourceLink).toBe("https://drive.example.com/a");
    for (const sourceLink of ["drive.example.com/a", "ftp://x.example.com/a", "javascript:alert(1)"]) {
      expect(creativePatchSchema.safeParse({ id, sourceLink }).success, sourceLink).toBe(false);
    }
    expect(creativePatchSchema.safeParse({ id, notes: "x".repeat(5000) }).success).toBe(true);
    expect(creativePatchSchema.safeParse({ id, notes: "x".repeat(5001) }).success).toBe(false);
  });

  it("rejects { id } alone — there is nothing to update", () => {
    const res = creativePatchSchema.safeParse({ id });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.error.issues[0]?.message).toBe("No fields to update.");
  });

  it("rejects a patch whose only keys are explicitly undefined", () => {
    expect(creativePatchSchema.safeParse({ id, name: undefined, stages: undefined }).success).toBe(
      false,
    );
  });
});

describe("creative names and the landing-page marker", () => {
  const base = {
    productId: "22222222-2222-2222-2222-2222222222a1",
    type: "video" as const,
  };

  it("refuses a name containing ` @` on create and on rename", () => {
    const created = creativeCreateSchema.safeParse({ ...base, name: "Summer @sale" });
    expect(created.success).toBe(false);
    if (!created.success) expect(created.error.issues[0]?.message).toBe(LANDING_MARKER_NAME_ERROR);

    const renamed = creativePatchSchema.safeParse({
      id: "33333333-3333-3333-3333-333333333001",
      name: "Summer @sale",
    });
    expect(renamed.success).toBe(false);
  });

  it("still allows an @ with no space before it", () => {
    expect(creativeCreateSchema.safeParse({ ...base, name: "Summer@sale" }).success).toBe(true);
  });
});
