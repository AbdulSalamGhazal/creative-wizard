"use client";

import { UserAvatar, type AvatarSize } from "@/components/user/user-avatar";
import { categoryIcon } from "@/components/filters/filter-icons";
import { cn } from "@/lib/utils";

/**
 * Who it was, with WHAT KIND of thing it is tucked against the picture — the
 * category glyph from the shared `CATEGORY_ICONS` map. ONE piece for the bell
 * and /notifications (2026-10-20), built on the one `UserAvatar`. A system
 * notification has no actor: the glyph stands alone in a neutral circle.
 *
 * `plain` is the bell's drawing (2026-12-27): the picture alone, no glyph
 * tucked on it (the sentence beside it says what happened), and an alert's
 * circle in amber.
 */
export function NotificationAvatar({
  actor,
  avatarUrl,
  category,
  size = "md",
  plain = false,
}: {
  actor: string | null;
  avatarUrl: string | null;
  category: string;
  size?: AvatarSize;
  plain?: boolean;
}) {
  const Icon = categoryIcon(category);
  const alert = plain && category === "alert";
  if (!actor || alert) {
    return (
      <span
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full",
          size === "lg" ? "h-8 w-8" : "h-7 w-7",
          alert ? "bg-behind/20 text-behind" : "bg-surface-3 text-ink-2",
        )}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (plain) return <UserAvatar name={actor} src={avatarUrl} size={size} />;
  return (
    <span className="relative shrink-0" aria-hidden>
      <UserAvatar name={actor} src={avatarUrl} size={size} />
      <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-line bg-surface">
        <Icon className="h-2.5 w-2.5 text-ink-3" />
      </span>
    </span>
  );
}
