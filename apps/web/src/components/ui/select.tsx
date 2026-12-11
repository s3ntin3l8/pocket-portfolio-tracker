import * as React from "react";
import { cn } from "@/lib/utils";

function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        // text-base (16px) on mobile avoids iOS/Android zoom-on-focus; text-sm from sm: up.
        // Native select styled as a pill (phones get their own picker), same outline and focus as Input.
        "flex w-full rounded-pill border border-transparent bg-card px-4 min-h-hit text-base font-medium text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] aria-invalid:shadow-[inset_0_0_0_2px_var(--destructive)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm [&>option]:bg-popover [&>option]:text-popover-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Select };
