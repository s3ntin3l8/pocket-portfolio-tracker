import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Input skin on the mobile dark brand surface: the flat raised surface instead of the
 *  opaque `bg-card` (the surface behind it is the brand ground there). The name predates the
 *  flat brand surfaces, when this was a frosted field over a gradient. */
export const GLASS_INPUT = "max-md:dark:border-white/14 max-md:dark:bg-brand-card";

export function FieldLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <label className={cn("mx-0.5 mb-1.5 block text-xs font-semibold text-text-mute", className)}>
      {children}
    </label>
  );
}

export function FieldError({ children }: { children: ReactNode }) {
  return <p className="mx-0.5 mt-1.5 text-micro font-medium text-destructive">{children}</p>;
}
