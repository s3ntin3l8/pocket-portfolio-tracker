"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { sideColumnFits } from "@/lib/scroll-spy";

/**
 * The page frame shared by Settings, Accounts and Admin (round 5g, "one side column, one rule"):
 *
 * - `SettingsFrame`: the page. Its title row and pinned pill row span the full width; every
 *   section below shares one outer left and right edge.
 * - `SettingsSection`: a jump target (`id`). It lands 16px below the pinned pill row.
 * - `SettingsColumns`: one section's two columns. From 1200px a `minmax(0,1fr) 22rem` grid;
 *   below that the side content stacks under its main content. `sideFrom="tab"` is the Settings
 *   exception: an 18rem side column from 760px.
 * - A full-width section is a `SettingsSection` without `SettingsColumns`; it spans from the main
 *   column's left edge to the side column's right edge.
 *
 * Boxes are `BentoBox` (`tone="side"` is the quiet secondary style for the side column).
 */

/** Fired when the pinned row's height (`--jump-h`) changes, so the sticky fit is checked again. */
export const PINNED_CHANGE_EVENT = "pocket:settings-pinned-change";

/** The pinned offset under the app's sticky top bar and the measured pill row (`--jump-h`). */
const PINNED = "var(--topbar-h) + var(--jump-h, 0px)";

export function SettingsFrame({
  header,
  pills,
  className,
  children,
}: {
  /** The title row (usually `PageHeader`). */
  header?: React.ReactNode;
  /** The pinned jump pills (`JumpPills`). */
  pills?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-settings-frame className={cn("grid min-w-0 gap-3", className)}>
      {header}
      {pills}
      {children}
    </div>
  );
}

export function SettingsSection({
  id,
  label,
  className,
  children,
}: {
  /** The jump target: a pill links to `#id`. */
  id: string;
  /** Accessible name, only when no box inside already names it: a section labelled like the
   *  `BentoBox` it holds is two regions with one name (axe `landmark-unique`). */
  label?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={label}
      // Focusable so a jump can move focus here without a scroll of its own.
      tabIndex={-1}
      className={cn(
        "grid min-w-0 scroll-mt-[calc(var(--topbar-h)+var(--jump-h,0px)+16px)] gap-3 focus:outline-none",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function SettingsColumns({
  main,
  side,
  sideFrom = "desk",
  sticky = false,
  sideTwoUp = false,
  interleave = false,
  className,
}: {
  main: React.ReactNode;
  side?: React.ReactNode;
  /** Reports: between 760 and 1199px the side boxes sit two across under the main column (a
   *  lone box spans both). Only with the default `sideFrom="desk"`. */
  sideTwoUp?: boolean;
  /** Reports (Savings, round 8): below 1200px both columns dissolve into one sequence, so a side
   *  box can sit between main boxes (settings right under the chart). Each box orders itself with
   *  `max-desk:order-N`. Only with the default `sideFrom="desk"`; replaces `sideTwoUp`. */
  interleave?: boolean;
  /** `tab`: the Settings exception, an 18rem side column from 760px (22rem from 1200px). */
  sideFrom?: "desk" | "tab";
  /** Keep the side column in view while it fits below the pinned pill row. */
  sticky?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid min-w-0 items-start gap-3",
        sideFrom === "tab"
          ? "tab:grid-cols-[minmax(0,1fr)_18rem] desk:grid-cols-[minmax(0,1fr)_22rem]"
          : "desk:grid-cols-[minmax(0,1fr)_22rem]",
        className,
      )}
    >
      <div
        data-slot="settings-main"
        className={cn(
          "grid min-w-0 gap-3",
          interleave && sideFrom === "desk" && "max-desk:contents",
        )}
      >
        {main}
      </div>
      {side && (
        <SideColumn
          sticky={sticky}
          sideFrom={sideFrom}
          twoUp={sideTwoUp && !interleave && sideFrom === "desk"}
          interleave={interleave && sideFrom === "desk"}
        >
          {side}
        </SideColumn>
      )}
    </div>
  );
}

function SideColumn({
  sticky,
  sideFrom,
  twoUp = false,
  interleave = false,
  children,
}: {
  sticky: boolean;
  sideFrom: "desk" | "tab";
  twoUp?: boolean;
  interleave?: boolean;
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const fits = useStickyFits(ref, sticky);
  return (
    <div
      ref={ref}
      data-slot="settings-side"
      data-sticky={sticky && fits ? "true" : "false"}
      // `top` is always set (it is what the fit check reads); only `position` follows the fit.
      // The column is never a scroll container: no max-height, no overflow.
      style={{ top: `calc(${PINNED} + 4px)` }}
      className={cn(
        "grid min-w-0 content-start gap-3",
        twoUp && "tab:max-desk:grid-cols-2 tab:max-desk:[&>*:only-child]:col-span-2",
        interleave && "max-desk:contents",
        sticky &&
          fits &&
          (sideFrom === "tab" ? "tab:sticky tab:self-start" : "desk:sticky desk:self-start"),
      )}
    >
      {children}
    </div>
  );
}

/** The nearest scrolling ancestor (the app shell's content scroller), else the document. */
export function scrollParent(el: Element | null): HTMLElement {
  let node = el?.parentElement ?? null;
  while (node) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
    node = node.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/**
 * Whether the side column fits below the pinned row (`sideColumnFits`), re-checked on resize,
 * whenever the column or the scroller changes size, and when the pinned row's height changes.
 */
export function useStickyFits(ref: React.RefObject<HTMLElement | null>, enabled: boolean) {
  const [fits, setFits] = React.useState(true);
  React.useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const scroller = scrollParent(el);
    const check = () => {
      // The sticky top is `pinned + 4px`; the fit is measured from the pinned row's bottom.
      const pinnedBottom = (parseFloat(getComputedStyle(el).top) || 0) - 4;
      setFits(sideColumnFits(el.offsetHeight, scroller.clientHeight, pinnedBottom));
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    observer.observe(scroller);
    window.addEventListener("resize", check);
    window.addEventListener(PINNED_CHANGE_EVENT, check);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", check);
      window.removeEventListener(PINNED_CHANGE_EVENT, check);
    };
  }, [ref, enabled]);
  return fits;
}
