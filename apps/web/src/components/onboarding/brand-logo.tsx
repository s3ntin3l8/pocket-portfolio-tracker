import { cn } from "@/lib/utils";

/** The Pocket wordmark used on the brand panel, the mobile intro and the mobile header: the
 *  frame's spaced, uppercase "POCKET" (no mark, no brand accent). `lg` matches the frame's
 *  desktop wordmark, `sm` its phone size. Colour is inherited, so callers set it (light on the
 *  always-dark brand surfaces, foreground elsewhere). */
export function BrandLogo({ size = "lg", className }: { size?: "sm" | "lg"; className?: string }) {
  return (
    <span
      className={cn(
        "block font-medium uppercase",
        size === "lg" ? "text-heading tracking-[0.22em]" : "text-lg tracking-[0.14em]",
        className,
      )}
    >
      Pocket
    </span>
  );
}
