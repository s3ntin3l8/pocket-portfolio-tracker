"use client";

import { useEffect, useRef } from "react";
import { BACK_BUTTON_CLASS, BackIcon } from "@/components/back-button";
import { SHELL_BACK_ATTRIBUTE, type BackTarget } from "@/components/back-target";
import { ScopeLink } from "@/components/scope-link";
import { cn } from "@/lib/utils";

/**
 * The top bar's stand-in for a page's back control that has scrolled away. It is laid over the
 * wordmark's box (which turns invisible), so nothing in the bar moves or resizes. It appears and
 * disappears without animation.
 */
export function ShellBackLink({ target }: { target: BackTarget }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const { takeFocus } = target;

  useEffect(() => {
    if (takeFocus) ref.current?.focus({ preventScroll: true });
  }, [takeFocus]);

  return (
    <ScopeLink
      ref={ref}
      href={target.href}
      aria-label={target.label}
      {...{ [SHELL_BACK_ATTRIBUTE]: "" }}
      className={cn(BACK_BUTTON_CLASS, "absolute inset-y-0 left-0 my-auto")}
    >
      <BackIcon />
    </ScopeLink>
  );
}
