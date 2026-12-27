import { z } from "zod";
import { roleEnum } from "@/lib/enums";
import { JOB_TITLE_MAX_LENGTH } from "@/lib/team-member";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/password-policy";

/**
 * Team-page inputs (`app/actions/user.ts`). Moved here verbatim from the action
 * (2026-11-19) so every input schema lives in `validators/` as CLAUDE.md says —
 * the same checks and the same messages.
 */

export const userIdSchema = z.object({ userId: z.string().uuid() });

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `At least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH);

export const inviteSchema = z.object({
  email: z.string().email().max(255),
  name: z.string().min(1).max(255),
  role: z.enum(roleEnum).default("editor"),
  // null → the role's preset; an array → a hand-picked ("Custom") start.
  permissions: z.array(z.string()).nullable().default(null),
  password: passwordSchema,
  // Brand membership. `allAccounts` true (default) → every brand incl. future
  // ones; false → only the listed brands (≥1 required, validated below).
  allAccounts: z.boolean().default(true),
  accountIds: z.array(z.string().uuid()).default([]),
});

export const setPasswordSchema = z.object({
  userId: z.string().uuid(),
  password: passwordSchema,
});

/** The member drawer's one save: only the sections that changed are sent. */
export const updateMemberSchema = z.object({
  userId: z.string().uuid(),
  profile: z
    .object({
      name: z.string().trim().min(1, "Enter a name.").max(255),
      jobTitle: z
        .string()
        .trim()
        .max(JOB_TITLE_MAX_LENGTH, `At most ${JOB_TITLE_MAX_LENGTH} characters.`)
        .nullable(),
    })
    .optional(),
  access: z
    .object({
      role: z.enum(roleEnum),
      // null → derive permissions from the role preset; an array → an explicit
      // ("custom") grant. Stale/unknown keys are filtered out before saving.
      permissions: z.array(z.string()).nullable(),
    })
    .optional(),
  brands: z
    .object({
      allAccounts: z.boolean(),
      accountIds: z.array(z.string().uuid()).default([]),
    })
    .optional(),
});

/** Deactivate / reactivate a member. */
export const statusSchema = userIdSchema.extend({ active: z.boolean() });
