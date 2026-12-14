"use client";

import * as React from "react";
import { TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import {
  SPY_LINE_GAP_PX,
  activeSectionId,
  isAtScrollEnd,
  isScrollKey,
  jumpHoldReducer,
  markedPill,
} from "@/lib/scroll-spy";
import { PINNED_CHANGE_EVENT, scrollParent } from "@/components/settings-frame/settings-frame";

/**
 * The pinned row of jump pills (in-page links to `SettingsSection`s) with scroll-spy:
 *
 * - A click marks its pill at once and holds it until the user scrolls by hand (wheel, touch,
 *   scroll keys, the scrollbar); then the spy decides again.
 * - The spy marks the section whose top has passed the line 24px below the pinned row; at the page
 *   end, the last section.
 * - Its real height is measured into `--jump-h` on the frame, so a section lands 16px below it.
 * - `trailing`: a pill set apart at the right end (e.g. "Admin", which goes to another page).
 * - Phones (below 760px) render nothing: they use the menu + back pattern.
 */
export interface JumpPillItem {
  id: string;
  label: string;
  /** Marks the pill as needing attention: the alert icon, and this text appended to its
   *  accessible name ("Jobs, 1 failed"). */
  alert?: string;
}

/** The pill look: the segmented switch's ink pill when marked (DESIGN.md Switches). */
export function jumpPillClass(marked = false) {
  return cn(
    "inline-flex min-h-hit shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-pill px-[0.9rem] text-body-sm font-semibold uppercase tracking-label transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:size-4 [&_svg]:shrink-0",
    marked
      ? "bg-pill text-pill-foreground"
      : "text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] hover:text-foreground",
  );
}

export function JumpPills({
  items,
  label,
  trailing,
  initialId,
  onMarkedChange,
  className,
}: {
  items: JumpPillItem[];
  /** The nav's accessible name ("Jump to a section"). */
  label: string;
  trailing?: React.ReactNode;
  /** A section to land on arrival when the URL has no section hash (e.g. a sub-route such as
   *  `/settings/investing` drawn as the one page). Only where the row is drawn (760px up). */
  initialId?: string;
  /** Told whenever the marked pill changes (e.g. a side box that follows the section read). */
  onMarkedChange?: (id: string | null) => void;
  className?: string;
}) {
  const rowRef = React.useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const [hold, dispatch] = React.useReducer(jumpHoldReducer, { held: null });
  const [spied, setSpied] = React.useState<string | null>(items[0]?.id ?? null);
  const ids = items.map((i) => i.id).join("|");

  // Measure the row into `--jump-h` on the frame (0 on phones, where the row is not drawn).
  React.useEffect(() => {
    const row = rowRef.current;
    const frame = row?.parentElement;
    if (!row || !frame) return;
    const write = () => {
      frame.style.setProperty("--jump-h", `${row.offsetHeight}px`);
      // The sticky side column's fit depends on it (`useStickyFits`).
      window.dispatchEvent(new Event(PINNED_CHANGE_EVENT));
    };
    write();
    const observer = new ResizeObserver(write);
    observer.observe(row);
    return () => {
      observer.disconnect();
      frame.style.removeProperty("--jump-h");
    };
  }, []);

  // The spy, plus the hand-scroll signals that end a click hold.
  React.useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const scroller = scrollParent(row);
    const isDocument = scroller === document.scrollingElement;
    const target: HTMLElement | Window = isDocument ? window : scroller;
    const sectionIds = ids.split("|").filter(Boolean);

    let frame = 0;
    const spy = () => {
      frame = 0;
      if (row.offsetParent === null && !isDocument) return; // not drawn (phones)
      const line = row.getBoundingClientRect().bottom + SPY_LINE_GAP_PX;
      const tops = sectionIds.flatMap((id) => {
        const el = document.getElementById(id);
        return el ? [{ id, top: el.getBoundingClientRect().top }] : [];
      });
      const atEnd = isAtScrollEnd(scroller.scrollTop, scroller.clientHeight, scroller.scrollHeight);
      setSpied(activeSectionId(tops, line, atEnd));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(spy);
    };
    const handScroll = () => dispatch({ type: "hand-scroll" });
    const onKey = (event: KeyboardEvent) => {
      const el = event.target as HTMLElement | null;
      const editable = el?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? "");
      if (!editable && isScrollKey(event.key)) handScroll();
    };
    // A press on the scroller itself (not on content) is its scrollbar.
    const onPointerDown = (event: PointerEvent) => {
      if (event.target === scroller || (isDocument && event.target === document.documentElement))
        handScroll();
    };

    spy();
    target.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("wheel", handScroll, { passive: true });
    window.addEventListener("touchmove", handScroll, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      target.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("wheel", handScroll);
      window.removeEventListener("touchmove", handScroll);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [ids]);

  // Arriving with `#<section>` in the URL (or `initialId` without one): land it below the
  // measured row and mark its pill.
  React.useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    const fromHash = Boolean(hash) && ids.split("|").includes(hash);
    // `initialId` only applies where the row is drawn: phones show that section on its own.
    const drawn = rowRef.current !== null && getComputedStyle(rowRef.current).display !== "none";
    const id = fromHash ? hash : drawn ? initialId : undefined;
    if (!id || !ids.split("|").includes(id)) return;
    const section = document.getElementById(id);
    if (!section) return;
    dispatch({ type: "jump", id });
    const frame = requestAnimationFrame(() => section.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
    // Arrival only: a later `initialId` change is a new page, which remounts the row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const jump = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    const section = document.getElementById(id);
    if (!section) return;
    event.preventDefault();
    dispatch({ type: "jump", id });
    // The section's scroll-margin puts its top 16px below the pinned row.
    section.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    section.focus({ preventScroll: true });
    // The hash is view state, not a history step; useSearchParams is not involved.
    window.history.replaceState(window.history.state, "", `#${id}`);
  };

  const marked = markedPill(hold, spied);
  const onMarkedRef = React.useRef(onMarkedChange);
  React.useLayoutEffect(() => {
    onMarkedRef.current = onMarkedChange;
  });
  React.useEffect(() => {
    onMarkedRef.current?.(marked);
  }, [marked]);

  return (
    <nav
      ref={rowRef}
      aria-label={label}
      className={cn(
        // Pinned under the app's sticky top bar, on the page ground so nothing shows through.
        "sticky top-[var(--topbar-h)] z-20 -my-2 hidden min-w-0 items-center gap-2 overflow-x-auto bg-background py-2 tab:flex",
        className,
      )}
    >
      {items.map((item) => {
        const on = item.id === marked;
        return (
          <a
            key={item.id}
            href={`#${item.id}`}
            aria-current={on ? "location" : undefined}
            aria-label={item.alert ? `${item.label}, ${item.alert}` : undefined}
            // Sighted pointer users get the alert text on hover; the icon alone has no words.
            title={item.alert}
            onClick={(event) => jump(event, item.id)}
            className={jumpPillClass(on)}
          >
            {item.label}
            {item.alert && <TriangleAlert aria-hidden />}
          </a>
        );
      })}
      {trailing && <div className="ml-auto flex shrink-0 items-center pl-4">{trailing}</div>}
    </nav>
  );
}

export interface RoutePillItem {
  /** Stable key (e.g. the report key). */
  id: string;
  href: string;
  label: string;
}

/**
 * The same pill row in route mode: each pill is a link to a sibling page (the Reports pills),
 * not an in-page jump, so there is no scroll-spy, no click hold and no hash. The current page's
 * pill is marked with `aria-current="page"`. The row is not pinned (`--jump-h` stays 0), and
 * when it overflows the current pill is scrolled into view inside the row (never the page).
 * Phones (below 760px) render nothing: they use the menu + back pattern.
 *
 * `renderLink` draws each link (the caller passes its scope-keeping link, e.g. `ScopeLink`),
 * so this primitive stays free of routing.
 */
export function RoutePills({
  items,
  currentId,
  label,
  renderLink,
  className,
}: {
  items: RoutePillItem[];
  /** The pill of the current page; null marks none. */
  currentId: string | null;
  /** The nav's accessible name ("Reports"). */
  label: string;
  renderLink: (props: {
    href: string;
    className: string;
    "aria-current"?: "page";
    "data-pill": string;
    children: React.ReactNode;
  }) => React.ReactNode;
  className?: string;
}) {
  const rowRef = React.useRef<HTMLElement>(null);

  React.useEffect(() => {
    const row = rowRef.current;
    if (!row || row.scrollWidth <= row.clientWidth) return;
    const on = row.querySelector<HTMLElement>('[aria-current="page"]');
    if (!on) return;
    const left = on.offsetLeft - row.offsetLeft;
    const right = left + on.offsetWidth;
    if (left < row.scrollLeft) row.scrollLeft = left;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
  }, [currentId]);

  return (
    <nav
      ref={rowRef}
      aria-label={label}
      className={cn("hidden min-w-0 items-center gap-2 overflow-x-auto tab:flex", className)}
    >
      {items.map((item) => {
        const on = item.id === currentId;
        return (
          <React.Fragment key={item.id}>
            {renderLink({
              href: item.href,
              className: jumpPillClass(on),
              "aria-current": on ? "page" : undefined,
              "data-pill": item.id,
              children: item.label,
            })}
          </React.Fragment>
        );
      })}
    </nav>
  );
}
