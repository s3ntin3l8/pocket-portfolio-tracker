"use client";

import { BackLink } from "@/components/back-button";
import { useIsShellIndex } from "@/components/section-heading-context";
import { cn } from "@/lib/utils";

/**
 * The one page header: the page's single, visible <h1> (the top bar carries destinations, not
 * a page title). A back button sits left of the title when `backHref` is given; an optional
 * subtitle sits under the title and an optional `action` (e.g. Export) is right-aligned
 * (second row on narrow screens).
 *
 * - `mobileTitle`: shorter title for narrow screens.
 * - `desktopBack={false}`: keep the back link on phones only (the settings/admin landing
 *   pages, where the desktop rail already lists the sections). `backFrom` picks where "phones"
 *   end: `md` (768px, the default) or `tab` (760px, where the Reports pill row appears).
 * - `eyebrow`: a small label above the title ("Reports"), on the same switch as a phone-only
 *   back link (shown wherever the back link is).
 * - Inside the settings shell index the shell owns the <h1>, so this renders an <h2> there.
 */
export function PageHeader({
  title,
  mobileTitle,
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
  mobileTitle?: string;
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
          <Heading className="truncate text-heading font-medium">
            {mobileTitle ? (
              <>
                <span className="sm:hidden">{mobileTitle}</span>
                <span className="hidden sm:inline">{title}</span>
              </>
            ) : (
              title
            )}
          </Heading>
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
