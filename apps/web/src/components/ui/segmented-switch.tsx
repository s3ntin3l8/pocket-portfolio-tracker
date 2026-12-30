"use client";

import { Picker } from "@/components/ui/picker";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

/**
 * A settings choice that is the segmented switch from 760px and a `Picker` below it (DESIGN.md
 * "Switches and pickers"). Both variants stay in the DOM and the `tab` breakpoint swaps them,
 * so the server render and the first client render agree and CSS picks the form. `variant="chips"`
 * keeps the separate pill chips of the token expiry field instead of one segmented pill.
 */
export function SegmentedSwitch<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
  variant = "segmented",
}: {
  /** The one accessible name, shared by the segmented switch and the picker. */
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string }[];
  className?: string;
  /** `chips`: standalone pill chips with a ring each (the token expiry choice). */
  variant?: "segmented" | "chips";
}) {
  const chips = variant === "chips";
  return (
    <>
      <div className={cn("w-full max-tab:hidden", className)}>
        <ToggleGroup
          value={value}
          onValueChange={onChange}
          aria-label={label}
          className={chips ? "flex flex-wrap gap-2 rounded-none shadow-none" : "w-full"}
        >
          {options.map((o) => (
            <ToggleGroupItem
              key={o.value}
              value={o.value}
              className={
                chips
                  ? "border-0 px-3.5 shadow-[inset_0_0_0_1px_var(--line-strong)] data-[state=on]:shadow-none"
                  : "flex-1 px-2 tab:px-[0.9rem]"
              }
            >
              {o.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className={cn("w-full tab:hidden", className)}>
        <Picker label={label} value={value} onChange={onChange} options={options} />
      </div>
    </>
  );
}
