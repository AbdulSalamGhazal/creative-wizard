import type { creativeTypeEnum } from "@/lib/enums";

/**
 * The creative page's DRAFT (2026-12-28, manual save): every editable field
 * of the details card, what differs from the saved creative, and the names of
 * the changed fields as the user reads them. Pure — the card
 * (components/creative/creative-detail-header.tsx) holds the state.
 */
type CreativeType = (typeof creativeTypeEnum)[number];

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sb = new Set(b);
  return a.every((x) => sb.has(x));
}

export type CreativeDraft = {
  name: string;
  productId: string;
  type: CreativeType;
  thumbnailUrl: string | null;
  launchDate: string | null;
  priority: number | null;
  stages: string[];
  angles: string[];
  notes: string;
  sourceLink: string | null;
};

/** Every field of the draft, in the order the card shows them, by the name the user reads. */
const FIELD_LABEL: Record<keyof CreativeDraft, string> = {
  name: "Name",
  thumbnailUrl: "Picture",
  sourceLink: "Source link",
  productId: "Product",
  type: "Type",
  launchDate: "Launch date",
  priority: "Priority",
  stages: "Stage",
  angles: "Angles",
  notes: "Notes",
};

/** What changed between the saved creative and the draft — the next save. */
export function diffCreativeDraft(draft: CreativeDraft, saved: CreativeDraft): Partial<CreativeDraft> {
  const out: Partial<CreativeDraft> = {};
  if (draft.name !== saved.name) out.name = draft.name;
  if (draft.productId !== saved.productId) out.productId = draft.productId;
  if (draft.type !== saved.type) out.type = draft.type;
  if (draft.thumbnailUrl !== saved.thumbnailUrl) out.thumbnailUrl = draft.thumbnailUrl;
  if (draft.launchDate !== saved.launchDate) out.launchDate = draft.launchDate;
  if (draft.priority !== saved.priority) out.priority = draft.priority;
  if (!sameSet(draft.stages, saved.stages)) out.stages = draft.stages;
  if (!sameSet(draft.angles, saved.angles)) out.angles = draft.angles;
  if (draft.notes !== saved.notes) out.notes = draft.notes;
  if ((draft.sourceLink ?? null) !== (saved.sourceLink ?? null)) out.sourceLink = draft.sourceLink;
  return out;
}

/** The changed fields' names, in the card's order — the save bar and the leave dialog. */
export function changedLabels(patch: Partial<CreativeDraft>): string[] {
  return (Object.keys(FIELD_LABEL) as Array<keyof CreativeDraft>)
    .filter((k) => k in patch)
    .map((k) => FIELD_LABEL[k]);
}

