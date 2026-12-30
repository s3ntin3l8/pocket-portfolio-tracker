"use client";

import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";
import { useSlidingPill } from "./sliding-pill";

const Tabs = TabsPrimitive.Root;

function TabsList({ className, ref, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  const pillRef = useSlidingPill(ref);
  return (
    <TabsPrimitive.List
      ref={pillRef}
      className={cn(
        // Segmented switch: a pill outline holding the options; the selected one is an ink pill.
        "inline-flex items-center justify-center rounded-pill text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        // 44px tall; a 3px transparent border insets the ink pill inside the outline, so the
        // list's outer height stays the hit height.
        "inline-flex min-h-hit cursor-pointer items-center justify-center whitespace-nowrap rounded-pill border-3 border-transparent bg-clip-padding px-[0.9rem] text-body-sm font-semibold uppercase tracking-label transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-pill data-[state=active]:text-pill-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn(
        "mt-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
