import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Pocket edge-state surface — the shared design for 404 / 500 / offline / session-expired /
 * empty / access-denied etc. Calm, honest, non-alarming (it's a money app). Presentational:
 * callers pass `primary`/`secondary` action nodes (buttons/links) so this stays
 * server-renderable.
 *
 * Neutral in every tone (DESIGN.md "The Two Jobs Rule": colour means gain or loss only): the
 * icon sits in a raised-surface square, the eyebrow is a muted label. `tone` is kept for
 * callers and marks the state on `data-tone`, but no longer tints anything.
 */
export type ErrorTone = "brand" | "warn" | "neutral";

export function ErrorState({
  icon: Icon,
  tone = "brand",
  eyebrow,
  title,
  body,
  code,
  meta,
  primary,
  secondary,
  className,
}: {
  icon: LucideIcon;
  tone?: ErrorTone;
  eyebrow?: string;
  title: string;
  body: string;
  /** Monospace reference/trace chip (e.g. a 500 digest). */
  code?: string;
  /** Muted footnote preceded by a tinted dot (e.g. "Last synced 2 minutes ago"). */
  meta?: string;
  primary?: React.ReactNode;
  secondary?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-tone={tone}
      className={cn(
        "mx-auto flex max-w-md flex-col items-center justify-center gap-4 px-6 py-16 text-center",
        className,
      )}
    >
      <span className="flex size-16 items-center justify-center rounded-tile bg-muted text-muted-foreground">
        <Icon className="size-7" strokeWidth={1.8} aria-hidden />
      </span>

      {eyebrow && (
        <span className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
          {eyebrow}
        </span>
      )}

      <h1 className="text-balance text-heading font-medium">{title}</h1>
      <p className="max-w-sm text-pretty text-body text-muted-foreground">{body}</p>

      {code && (
        <span className="tabular rounded-pill px-3 py-1 text-body-sm text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
          {code}
        </span>
      )}

      {meta && (
        <span className="flex items-center gap-2 text-body-sm text-muted-foreground">
          <span aria-hidden className="size-1.5 rounded-pill bg-muted-foreground" />
          {meta}
        </span>
      )}

      {(primary || secondary) && (
        <div className="mt-2 flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:justify-center">
          {primary}
          {secondary}
        </div>
      )}
    </div>
  );
}
