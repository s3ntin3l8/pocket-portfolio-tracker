"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ScopeLink } from "@/components/scope-link";

/**
 * The one way a page's back control reaches the shell: every `BackLink` reports its target and
 * whether it has scrolled away, and the top bar shows a stand-in for the one that has
 * (`ShellBackLink`). Outside the shell there is no provider and `BackLink` is a plain link.
 */
export interface BackTarget {
  /** The page's own control, which orders several targets. */
  element: Element;
  href: string;
  label: string;
  /** The page's own control is scrolled out of view. */
  away: boolean;
  /** The page's control held focus when it left, so the bar's takes it over. */
  takeFocus: boolean;
}

interface BackRegistry {
  register: (id: string, target: BackTarget) => () => void;
  scrollerRef: React.RefObject<HTMLElement | null>;
  headerRef: React.RefObject<HTMLElement | null>;
}

const RegistryContext = createContext<BackRegistry | null>(null);
const TargetContext = createContext<BackTarget | null>(null);

export function BackTargetProvider({
  scrollerRef,
  headerRef,
  children,
}: {
  /** The shell's scroll container, the observer's root. */
  scrollerRef: React.RefObject<HTMLElement | null>;
  /** The sticky top bar, which covers the top of the scroller. */
  headerRef: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}) {
  const [targets, setTargets] = useState<ReadonlyMap<string, BackTarget>>(new Map());

  const register = useCallback((id: string, target: BackTarget) => {
    setTargets((prev) => new Map(prev).set(id, target));
    return () =>
      setTargets((prev) => {
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
  }, []);

  // Stable, so a registration never re-renders the other back links, only the bar.
  const registry = useMemo(
    () => ({ register, scrollerRef, headerRef }),
    [register, scrollerRef, headerRef],
  );
  // With several controls away, the first in document order (the page's leading one) wins,
  // whichever of them registered first.
  const away =
    [...targets.values()]
      .filter((t) => t.away)
      .sort((a, b) =>
        a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      )[0] ?? null;

  return (
    <RegistryContext.Provider value={registry}>
      <TargetContext.Provider value={away}>{children}</TargetContext.Provider>
    </RegistryContext.Provider>
  );
}

/** The back target the top bar should show, or null while the page's own control is in view. */
export function useShellBackTarget(): BackTarget | null {
  return useContext(TargetContext);
}

/** Marks the bar's stand-in, so focus can be handed back to the page's control. */
export const SHELL_BACK_ATTRIBUTE = "data-shell-back";

/**
 * A back link that registers itself with the shell. While its stand-in shows in the top bar it
 * is `aria-hidden` and out of the tab order, so only one of the two is in the tab order and the
 * accessibility tree. It is deliberately not `inert`: the observer reports a link under the bar
 * after the fact, and an inert link a click was already aimed at stays unclickable until the
 * scroller moves, which strands that click (#1651). Hidden this way it can still be activated, and
 * a click that scrolls it back out from under the bar reaches it.
 */
export function BackTargetLink({
  href,
  label,
  className,
  children,
}: {
  href: string;
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  const registry = useContext(RegistryContext);
  const id = useId();
  const ref = useRef<HTMLAnchorElement>(null);
  const [{ away, takeFocus }, setState] = useState({ away: false, takeFocus: false });
  const returnFocus = useRef(false);

  useEffect(() => {
    const link = ref.current;
    const scroller = registry?.scrollerRef.current;
    if (!registry || !link || !scroller || typeof IntersectionObserver === "undefined") return;
    // Outside the scroller (a portal) the observer never sees it, which would read as away.
    if (!scroller.contains(link)) return;

    let observer: IntersectionObserver | undefined;
    const observe = () => {
      observer?.disconnect();
      const covered = registry.headerRef.current?.offsetHeight ?? 0;
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (!entry) return;
          // A control the layout does not draw (a phone-only back link on desktop) has no
          // box: it did not scroll away, so it gets no stand-in.
          const gone = !entry.isIntersecting && entry.boundingClientRect.height > 0;
          const focused = document.activeElement;
          if (!gone && focused?.hasAttribute(SHELL_BACK_ATTRIBUTE)) returnFocus.current = true;
          setState({ away: gone, takeFocus: gone && focused === link });
        },
        { root: scroller, rootMargin: `-${covered}px 0px 0px 0px` },
      );
      observer.observe(link);
    };

    observe();
    // The bar's height (safe-area inset) and which controls are drawn both change with the
    // window; a new observer reports the current state at once.
    window.addEventListener("resize", observe);
    return () => {
      window.removeEventListener("resize", observe);
      observer?.disconnect();
    };
  }, [registry]);

  useEffect(() => {
    const element = ref.current;
    if (!registry || !element) return;
    return registry.register(id, { element, href, label, away, takeFocus });
  }, [registry, id, href, label, away, takeFocus]);

  useEffect(() => {
    if (away || !returnFocus.current) return;
    returnFocus.current = false;
    ref.current?.focus({ preventScroll: true });
  }, [away]);

  return (
    <ScopeLink
      ref={ref}
      href={href}
      aria-label={label}
      className={className}
      aria-hidden={away || undefined}
      tabIndex={away ? -1 : undefined}
    >
      {children}
    </ScopeLink>
  );
}
