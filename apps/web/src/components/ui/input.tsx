import * as React from "react";
import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        // text-base (16px) on mobile avoids iOS/Android zoom-on-focus; text-sm from sm: up.
        // A pill at the 44px hit height, outlined by an inset `line-strong` ring (the only boundary a
        // field has, so it is >= 3:1); focus is the 2px ink outline at a 2px offset.
        "flex w-full rounded-pill border border-transparent bg-card px-4 min-h-hit text-base font-medium text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] aria-invalid:shadow-[inset_0_0_0_2px_var(--destructive)] transition-colors placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
