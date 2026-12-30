import { fireEvent, screen } from "@testing-library/react";

/** The `Picker` trigger: a button named "<label>: <selected option>". */
export function pickerTrigger(label: string) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return screen.getByRole("button", { name: new RegExp(`^${escaped}: `) });
}

/** Opens a `Picker` the way a pointer does (Radix opens on pointerdown). */
export function openPicker(label: string) {
  const trigger = pickerTrigger(label);
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
  return trigger;
}

/** Opens a `Picker` and chooses an option by its visible label. */
export function choose(label: string, option: string | RegExp) {
  openPicker(label);
  fireEvent.click(screen.getByRole("menuitemradio", { name: option }));
}
