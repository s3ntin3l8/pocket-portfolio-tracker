import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { BackTargetLink } from "@/components/back-target";
import { cn } from "@/lib/utils";

/**
 * The one back-button look (DESIGN.md "Buttons", icon button): round, 44px, transparent with an
 * inset `line-strong` outline (never a border, so the outline does not change its size) and a
 * chevron; focus is the 2px ink outline at a 2px offset. Use `BackLink` for a route back; use
 * this class + `BackIcon` for a custom element (a dialog close, a step-back button).
 */
export const BACK_BUTTON_CLASS =
  "relative flex size-hit shrink-0 cursor-pointer items-center justify-center rounded-pill bg-transparent text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-95";

export function BackIcon() {
  return <ChevronLeft className="size-[18px]" strokeWidth={2} aria-hidden />;
}

/**
 * A scope-preserving link back to `href`, at every width. It registers with the app shell, whose
 * top bar carries a stand-in while this one is scrolled out of view (`back-target.tsx`).
 */
export function BackLink({
  href,
  label,
  className,
}: {
  href: string;
  /** Accessible name; defaults to the shared "Back". */
  label?: string;
  className?: string;
}) {
  const tA = useTranslations("A11y");
  return (
    <BackTargetLink
      href={href}
      label={label ?? tA("back")}
      className={cn(BACK_BUTTON_CLASS, className)}
    >
      <BackIcon />
    </BackTargetLink>
  );
}
