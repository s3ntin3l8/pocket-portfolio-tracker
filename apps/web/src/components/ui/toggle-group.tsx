"use client";

import * as React from "react";
import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import { cn } from "@/lib/utils";
import { useSlidingPill } from "./sliding-pill";

/** The segmented switch (DESIGN.md "Switches and pickers"): a pill outline holding the options. */
export const SEGMENTED = "inline-flex rounded-pill shadow-[inset_0_0_0_1px_var(--line-strong)]";

/**
 * One option: 44px tall, uppercase label; the selected option is an ink pill, inset by a 3px
 * transparent border so the switch's outer height stays the hit height.
 */
export const SEGMENT_ITEM =
  "inline-flex min-h-hit cursor-pointer items-center justify-center whitespace-nowrap rounded-pill border-3 border-transparent bg-clip-padding px-[0.9rem] text-body-sm font-semibold uppercase tracking-label text-muted-foreground transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-pill data-[state=on]:text-pill-foreground";

/**
 * Single-select segmented control (Radix): a `role="group"` of `role="radio"` items with
 * `aria-checked`. Deselecting the active item is ignored (a range/theme picker always has a
 * value), so `onValueChange` only fires with a real new value.
 */
function ToggleGroup<T extends string>({
  value,
  onValueChange,
  className,
  ref,
  ...props
}: Omit<
  React.ComponentProps<typeof ToggleGroupPrimitive.Root>,
  "type" | "value" | "defaultValue" | "onValueChange"
> & { value: T; onValueChange: (value: T) => void }) {
  const pillRef = useSlidingPill(ref);
  return (
    <ToggleGroupPrimitive.Root
      ref={pillRef}
      data-slot="toggle-group"
      type="single"
      value={value}
      onValueChange={(v) => {
        if (v) onValueChange(v as T);
      }}
      className={cn(SEGMENTED, className)}
      {...props}
    />
  );
}

function ToggleGroupItem({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      className={cn(SEGMENT_ITEM, className)}
      {...props}
    />
  );
}

export { ToggleGroup, ToggleGroupItem };
