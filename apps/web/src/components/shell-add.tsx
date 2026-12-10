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
  const flowOpener = useRef<FlowOpener | null>(null);
  return (
    <ShellAddContext.Provider value={opener}>
      <ShellFlowContext.Provider value={flowOpener}>{children}</ShellFlowContext.Provider>
    </ShellAddContext.Provider>
  );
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

/** What `useOpenShellFlow` may ask for besides the flow. */
export interface ShellFlowOptions {
  /** By hand only: the draft import to prefill from, written as `?draft=<importId>` after `?add=` (By hand reads it). */
  draft?: string;
}

type FlowOpener = (flow: "import" | "manual" | "event", options?: ShellFlowOptions) => void;

const ShellFlowContext = createContext<RefObject<FlowOpener | null> | null>(null);

/**
 * Opens one of the shell overlay's flows from outside the overlay (the assistant's draft card:
 * "Edit by hand"). The shell instance registers it with {@link useRegisterShellFlow}; it is a
 * no-op until then. Provided by {@link ShellAddProvider}.
 */
export function useOpenShellFlow(): FlowOpener {
  const ref = useContext(ShellFlowContext);
  return (flow, options) => ref?.current?.(flow, options);
}

/** Registers the shell's flow opener while mounted (the shell's own instance only). */
export function useRegisterShellFlow(open: FlowOpener, enabled = true): void {
  const ref = useContext(ShellFlowContext);
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    if (!ref || !enabled) return;
    ref.current = (flow, options) => latest.current(flow, options);
    return () => {
      ref.current = null;
    };
  }, [ref, enabled]);
}
