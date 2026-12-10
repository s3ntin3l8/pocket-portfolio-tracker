"use client";

import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

/**
 * The track is its own layer (`data-slot="switch-track"`), 20px tall and centred, so the button
 * may grow taller than what it draws: a row passes `pointer-coarse:h-hit` to give the switch a
 * 44px box on touch screens while it looks the same everywhere.
 */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "group/switch peer touch-target relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden
        data-slot="switch-track"
        className="absolute inset-x-0 top-1/2 h-5 -translate-y-1/2 rounded-full transition-colors group-data-[state=checked]/switch:bg-primary group-data-[state=unchecked]/switch:bg-input"
      />
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none relative block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
