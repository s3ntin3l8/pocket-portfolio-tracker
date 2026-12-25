import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * One bento box (DESIGN.md "Boxes"): surface, box corners, no border or shadow, a label heading
 * at the top left. Padding 14px on phones and 18px from 760px, whole pixels so the text inside
 * never lands on a half pixel.
 */
export function BentoBox({
  title,
  aside,
  className,
  children,
  id,
  "data-testid": testId,
  wrapTitle = false,
  tone = "main",
  titleVisibleFrom,
  lead,
}: {
  title: string;
  /** Right of the heading: a count or a control. */
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
  id?: string;
  "data-testid"?: string;
  /** Let a long heading wrap instead of truncating (e.g. the Tax page's long Indonesian titles). */
  wrapTitle?: boolean;
  /** `side`: the quiet secondary box of a settings side column (no fill, a hairline outline). */
  tone?: "main" | "side";
  /**
   * `tab`: on phones the heading is for screen readers only (it still names the region) and
   * `lead` takes its place beside `aside`; from 760px the heading shows, `lead` under it.
   */
  titleVisibleFrom?: "tab";
  /** What the box is about (a depot's name). Rendered only with `titleVisibleFrom`. */
  lead?: React.ReactNode;
}) {
  const headingId = useId();
  const heading = (
    <BoxHeading
      id={headingId}
      wrap={wrapTitle}
      className={titleVisibleFrom === "tab" ? "max-tab:sr-only" : undefined}
    >
      {title}
    </BoxHeading>
  );
  return (
    <section
      id={id}
      data-testid={testId}
      aria-labelledby={headingId}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-box p-3.5 text-card-foreground tab:p-[1.125rem]",
        tone === "side" ? "shadow-[inset_0_0_0_1px_var(--line)]" : "bg-card",
        className,
      )}
    >
      {titleVisibleFrom === "tab" ? (
        <div
          className={cn(
            "min-w-0 tab:grid tab:grid-cols-[minmax(0,1fr)_auto] tab:items-baseline tab:gap-x-3",
            // With only the hidden heading the row must not leave a gap of its own on phones.
            lead || aside
              ? "max-tab:flex max-tab:items-start max-tab:justify-between max-tab:gap-3"
              : "max-tab:contents",
          )}
        >
          {heading}
          {lead && <div className="min-w-0 tab:col-span-2 tab:row-start-2 tab:mt-2">{lead}</div>}
          {aside}
        </div>
      ) : (
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          {heading}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** The box heading: label style (uppercase, letter-spaced, muted); truncates unless `wrap`. */
export function BoxHeading({
  id,
  wrap = false,
  className,
  children,
}: {
  id?: string;
  wrap?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <h2
      id={id}
      className={cn(
        "text-body-sm font-semibold uppercase tracking-label text-muted-foreground",
        wrap ? "min-w-0" : "truncate",
        className,
      )}
    >
      {children}
    </h2>
  );
}

/** Ink at falling opacity: the steps of a share bar and its swatches (no colour, DESIGN.md). */
const STEPS = [1, 0.75, 0.55, 0.4, 0.28, 0.18];
export const shareOpacity = (i: number) => STEPS[Math.min(i, STEPS.length - 1)]!;

/** A horizontal share bar: one ink segment per entry, widths by value. Decorative. */
export function ShareBar({
  segments,
  className,
}: {
  segments: readonly { key: string; value: number }[];
  className?: string;
}) {
  const shown = segments.filter((s) => s.value > 0);
  if (shown.length === 0) return null;
  return (
    <span
      aria-hidden
      data-testid="share-bar"
      className={cn("flex h-2 gap-0.5 overflow-hidden rounded-pill", className)}
    >
      {shown.map((s, i) => (
        <i
          key={s.key}
          className="block min-w-0.5 bg-foreground"
          style={{ flexGrow: s.value, flexBasis: 0, opacity: shareOpacity(i) }}
        />
      ))}
    </span>
  );
}

/** The square swatch beside a share list's label, matching its bar segment. */
export function ShareSwatch({ index }: { index: number }) {
  return (
    <i
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-cell bg-foreground"
      style={{ opacity: shareOpacity(index) }}
    />
  );
}
