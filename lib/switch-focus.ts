/**
 * A view switch drawn inside the card it changes is drawn again with it: when
 * the switch holds the keyboard, put it back on the option just chosen.
 */
export function keepSwitchFocus(ariaLabel: string) {
  const group = document.activeElement?.closest('[role="radiogroup"]');
  if (group?.getAttribute("aria-label") !== ariaLabel) return;
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLElement>(`[role="radiogroup"][aria-label="${ariaLabel}"] [aria-checked="true"]`)
      ?.focus(),
  );
}
