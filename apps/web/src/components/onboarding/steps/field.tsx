import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Input skin on the mobile dark brand surface: the flat raised surface instead of the
 *  opaque `bg-card` (the surface behind it is the brand ground there). The name predates the
 *  flat brand surfaces, when this was a frosted field over a gradient. */
export const GLASS_INPUT = "max-md:dark:bg-brand-card";

export function FieldLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <label className={cn("mx-0.5 mb-1.5 block text-body-sm text-muted-foreground", className)}>
      {children}
    </label>
  );
}

export function FieldError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mx-0.5 mt-1.5 text-body-sm text-destructive">
      {children}
    </p>
  );
}
