"use client";

import { useEffect, useId, useState, type ReactNode, type TransitionEvent } from "react";
import { cn } from "@/lib/utils";

/** Longer than the token's duration: ends a close whose `transitionend` never came. */
const SETTLE_AFTER_MS = 500;

/**
 * Whether the height recipe can animate right now: the browser supports keyword
 * interpolation, the stylesheet is loaded, and reduced motion has not zeroed the token.
 */
export function collapsibleMotionAllowed(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function") return false;
  if (!CSS.supports("interpolate-size", "allow-keywords")) return false;
  const token = getComputedStyle(document.documentElement)
    .getPropertyValue("--transition-collapsible")
    .trim();
  return token !== "" && token !== "none";
}

/**
 * The state-driven collapsible: animates its panel height between 0 and auto while the trigger
 * stays a `button` with `aria-expanded` (the panel's id stays on the root so `aria-controls`
 * always resolves, even when closed). Closed content is unmounted at rest; while the close
 * transition runs the panel is `inert` and `aria-hidden`, then unmounted. The height recipe is
 * the shared `.collapsible` block in `globals.css` (also used by native `<details>`).
 */
export function Collapsible({
  open,
  id,
  className,
  children,
}: {
  open: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const [state, setState] = useState({ open, closing: false });
  const fallbackId = useId();
  const panelId = id ?? fallbackId;

  // Adjust the retained-close state when `open` flips, before the closed frame paints. A
  // close keeps the panel mounted only when the height recipe can actually animate.
  if (state.open !== open) {
    setState({
      open,
      closing: open ? false : state.open && collapsibleMotionAllowed(),
    });
  }

  const rendered = open || state.closing;

  useEffect(() => {
    if (!state.closing) return;
    const timer = setTimeout(() => {
      setState((prev) => ({ ...prev, closing: false }));
    }, SETTLE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state.closing]);

  function handleTransitionEnd(event: TransitionEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.propertyName !== "height" || open) return;
    setState((prev) => ({ ...prev, closing: false }));
  }

  return (
    <div
      id={panelId}
      className={cn("collapsible", className)}
      data-open={open ? "true" : "false"}
      hidden={!rendered}
    >
      {rendered && (
        <div
          data-collapsible-panel
          inert={!open || undefined}
          aria-hidden={!open || undefined}
          onTransitionEnd={handleTransitionEnd}
        >
          {children}
        </div>
      )}
    </div>
  );
}
