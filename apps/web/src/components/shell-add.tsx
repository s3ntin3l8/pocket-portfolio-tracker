"use client";

import { createContext, useContext, useEffect, useRef, type RefObject } from "react";

/** Opens the shell's "+" menu. `trigger` is the button that asked (the bottom bar's "+", a
 *  page's own Add button): the menu anchors to it, and focus returns to it on close. */
type Opener = (trigger?: HTMLElement | null) => void;

const ShellAddContext = createContext<RefObject<Opener | null> | null>(null);

/**
 * Lets the phone bottom bar's centre add button, and a page's own Add button, open the one
 * shell `AddTransactionMenu` (the `autoOpenFromParams` instance in the top bar), so there is a
 * single "+" menu and overlay, and a single owner of `?add=` and the share-target / shortcut
 * auto-open. A ref, not state: registering
 * the opener never re-renders the shell.
 */
export function ShellAddProvider({ children }: { children: React.ReactNode }) {
  const opener = useRef<Opener | null>(null);
  return <ShellAddContext.Provider value={opener}>{children}</ShellAddContext.Provider>;
}

/**
 * Registers `open` as the shell's add action while the caller is mounted. Only the shell's own
 * instance passes `enabled`; a page-local add menu must not overwrite (or, on unmount, clear)
 * the shell's registration.
 */
export function useRegisterShellAdd(open: Opener | null, enabled = true): void {
  const ref = useContext(ShellAddContext);
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  // Publish the indirection whatever `open` is at mount: an opener that arrives after mount
  // still reaches the bottom bar, since the call reads `latest` at click time.
  useEffect(() => {
    if (!ref || !enabled) return;
    ref.current = (trigger) => latest.current?.(trigger);
    return () => {
      ref.current = null;
    };
  }, [ref, enabled]);
}

/** Opens the shell's "+" menu; a no-op until the shell instance has mounted. */
export function useOpenShellAdd(): (trigger?: HTMLElement | null) => void {
  const ref = useContext(ShellAddContext);
  return (trigger) => ref?.current?.(trigger);
}
