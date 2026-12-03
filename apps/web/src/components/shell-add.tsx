"use client";

import { createContext, useContext, useEffect, useRef, type RefObject } from "react";

type Opener = () => void;

const ShellAddContext = createContext<RefObject<Opener | null> | null>(null);

/**
 * Lets the phone bottom bar's centre add button open the one shell `AddTransactionMenu`
 * (the `autoOpenFromParams` instance in the top bar), so there is still a single add dialog
 * and a single owner of the share-target / shortcut auto-open. A ref, not state: registering
 * the opener never re-renders the shell.
 */
export function ShellAddProvider({ children }: { children: React.ReactNode }) {
  const opener = useRef<Opener | null>(null);
  return <ShellAddContext.Provider value={opener}>{children}</ShellAddContext.Provider>;
}

/** Registers `open` as the shell's add action while the caller is mounted. */
export function useRegisterShellAdd(open: Opener | null): void {
  const ref = useContext(ShellAddContext);
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    if (!ref || !latest.current) return;
    ref.current = () => latest.current?.();
    return () => {
      ref.current = null;
    };
  }, [ref]);
}

/** Opens the shell's add dialog; a no-op until the shell instance has mounted. */
export function useOpenShellAdd(): () => void {
  const ref = useContext(ShellAddContext);
  return () => ref?.current?.();
}
