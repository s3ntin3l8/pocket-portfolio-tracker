import { cn } from "@/lib/utils";

/** Classes for a full-width selectable card (tax regime, cash treatment): a box with an inset
 *  `line-strong` outline (never a border, so selecting does not change its size) that turns into
 *  a 2px ink outline on the raised surface when selected (no accent colour, DESIGN.md). */
export function choiceCardClass(selected: boolean): string {
  return cn(
    "block w-full cursor-pointer rounded-box px-4 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    selected
      ? "bg-muted shadow-[inset_0_0_0_2px_var(--foreground)]"
      : "bg-card shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-muted/60",
  );
}
