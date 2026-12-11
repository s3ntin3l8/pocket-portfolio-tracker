"use client";

import { BackLink } from "@/components/back-button";
import { useIsShellIndex } from "@/components/section-heading-context";
import { cn } from "@/lib/utils";

/**
 * The one page header: the page's single <h1>. A back button sits left of the title when
 * `backHref` is given; an optional subtitle sits under the title and an optional `action`
 * (e.g. Export) is right-aligned (second row on narrow screens).
 *
 * - `titleHidden`: the top-level pages (reached from the top bar or tab bar, which already name
 *   them) keep the <h1> for screen readers only. With no subtitle, back link, eyebrow or action
 *   it is all that renders, so the header takes no layout space.
 * - `desktopBack={false}`: keep the back link on phones only (the settings/admin landing
 *   pages, where the desktop rail already lists the sections). `backFrom` picks where "phones"
 *   end: `md` (768px, the default) or `tab` (760px, where the Reports pill row appears).
 * - `eyebrow`: a small label above the title ("Reports"), on the same switch as a phone-only
 *   back link (shown wherever the back link is).
 * - Inside the settings shell index the shell owns the <h1>, so this renders an <h2> there.
 */
export function PageHeader({
  title,
  titleHidden = false,
  subtitle,
  backHref,
  backLabel,
  action,
  desktopBack = true,
  backFrom = "md",
  eyebrow,
  className,
}: {
  title: string;
  titleHidden?: boolean;
  subtitle?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  action?: React.ReactNode;
  desktopBack?: boolean;
  backFrom?: "md" | "tab";
  eyebrow?: string;
  className?: string;
}) {
  const isShellIndex = useIsShellIndex();
  const Heading = isShellIndex ? "h2" : "h1";
  const hasExtras = Boolean(subtitle || action);
  // Where the phone-only back link (and the eyebrow with it) stops being drawn.
  const phoneOnly = desktopBack ? undefined : backFrom === "tab" ? "tab:hidden" : "md:hidden";
  const heading = (
    <Heading className={titleHidden ? "sr-only" : "truncate text-heading font-medium"}>
      {title}
    </Heading>
  );
  // No wrapper: its margin, and its slot in a `gap` / `space-y` parent, would still take room.
  if (titleHidden && !hasExtras && !backHref && !eyebrow) return heading;
  return (
    <>
      <div
        className={cn(
          hasExtras ? "mb-6" : "mb-4",
          action
            ? "grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 md:flex md:items-center"
            : "flex items-center gap-3",
          className,
        )}
      >
        {backHref && <BackLink href={backHref} label={backLabel} className={phoneOnly} />}
        <div className="min-w-0 flex-1">
          {eyebrow && (
            <p className={cn("text-body-sm text-muted-foreground", backHref && phoneOnly)}>
              {eyebrow}
            </p>
          )}
          {heading}
          {subtitle && (
            <p className={cn("text-sm text-text-2", typeof subtitle === "string" && "truncate")}>
              {subtitle}
            </p>
          )}
        </div>
        {action && (
          <div className="col-start-2 row-start-2 justify-self-end md:ml-auto">{action}</div>
        )}
      </div>
    </>
  );
}

/** The page's single, visible <h1>, for headers that sit inside a custom layout (the instrument hero). */
export function PageTitle({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <h1 className={cn("text-heading font-medium", className)}>{children}</h1>;
}
