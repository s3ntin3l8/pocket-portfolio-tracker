import type { KeyboardEvent } from "react";

/**
 * `onKeyDown` handler that makes a non-native clickable element (a `div`/`tr` with
 * `tabIndex={0}`) keyboard-activatable: Enter or Space runs `activate`, exactly like a
 * native button. Ignores key events bubbling up from interactive children (a checkbox,
 * an inline action button) so those keep their own keyboard behaviour.
 */
export function onActivateKey(activate: () => void) {
  return (ev: KeyboardEvent<HTMLElement>) => {
    if (ev.target !== ev.currentTarget) return;
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      activate();
    }
  };
}

/**
 * A 45px-tall hit area around a one-line `text-body-sm` (19px) text control, without moving
 * anything: an invisible `::before` extends 13px above and below the line. For underlined text
 * buttons and `<summary>` rows whose visual size and spacing must stay as they are (DESIGN.md:
 * every control is at least 44px tall). The extension sits over the spacing around the control,
 * so keep it clear of other controls (the uses here have 12–16px of non-interactive space).
 */
export const TEXT_HIT_AREA =
  "relative before:absolute before:inset-x-0 before:-inset-y-[13px] before:content-['']";
