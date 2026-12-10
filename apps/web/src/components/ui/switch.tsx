"use client";

import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

/**
 * The track is its own 36 by 20 layer (`data-slot="switch-track"`), so the button can be bigger
 * than what it draws. On touch screens the button is a 44px box whose negative margins keep the
 * 36 by 20 footprint, so no row moves, and the focus ring goes round the track instead of the box.
 * The transparent border and the system colours keep track and thumb visible in forced colours.
 */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "group/switch peer touch-target relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50",
        "pointer-coarse:-mx-1 pointer-coarse:-my-3 pointer-coarse:size-hit pointer-coarse:px-1.5 pointer-coarse:focus-visible:outline-0",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden
        data-slot="switch-track"
        className="absolute inset-x-0 top-1/2 h-5 -translate-y-1/2 rounded-full border border-transparent outline-ring transition-colors group-data-[state=checked]/switch:bg-primary group-data-[state=unchecked]/switch:bg-input pointer-coarse:inset-x-1 pointer-coarse:outline-offset-2 pointer-coarse:group-focus-visible/switch:outline-2 forced-colors:group-data-[state=checked]/switch:bg-[Highlight]"
      />
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none relative block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0 forced-colors:bg-[CanvasText] forced-colors:data-[state=checked]:bg-[HighlightText]"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
