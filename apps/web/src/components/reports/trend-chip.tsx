import type { DeltaTone } from "@/lib/tone";
import { cn } from "@/lib/utils";

export type TrendTone = DeltaTone;

/**
 * Small outlined pill beside a {@link ReportCard}'s title (the figure's colour only for a gain or loss) — e.g. "+18% vs 2025"
 * or "Due 31 Jul 2027". Purely presentational; callers pick the tone and label text.
 */
export function TrendChip({
  label,
  tone = "neutral",
  arrow = false,
}: {
  label: string;
  tone?: TrendTone;
  /** Show a leading up/down arrow glyph matching `tone` (only meaningful for up/down). */
  arrow?: boolean;
}) {
  const arrowGlyph = tone === "down" ? "▼" : "▲";
  return (
    <span
      className={cn(
        "inline-flex min-w-0 shrink items-center gap-[5px] rounded-pill px-2.5 text-body-sm font-medium shadow-[inset_0_0_0_1px_var(--line-strong)]",
        tone === "up" && "text-success",
        tone === "down" && "text-destructive",
        tone === "neutral" && "text-muted-foreground",
      )}
    >
      {arrow && tone !== "neutral" && <span className="shrink-0 text-micro">{arrowGlyph}</span>}
      <span className="min-w-0 truncate">{label}</span>
    </span>
  );
}
