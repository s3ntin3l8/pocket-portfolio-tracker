"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMediaQuery } from "@/lib/use-media-query";

/** The three ways into the "+" overlay, as written in `?add=` (STRUCTURE-add §A). */
export const ADD_FLOWS = ["import", "manual", "event"] as const;
export type AddFlow = (typeof ADD_FLOWS)[number];

/** The search param that holds the open overlay (`?add=import|manual|event`). */
export const ADD_PARAM = "add";

export function parseAddFlow(value: string | null | undefined): AddFlow | null {
  return ADD_FLOWS.includes(value as AddFlow) ? (value as AddFlow) : null;
}

/** From this width the overlay is `min(50vw, 54rem)` wide and shows the side column. Below it
 *  `AddSideColumn`'s content follows the body in the same scrolling flow. The same value as Tailwind's
 *  `min-[1400px]:` prefix used in the overlay's classes. */
export const ADD_WIDE_QUERY = "(min-width: 1400px)";

/** True from 1400px, where `AddSideColumn` is a column beside the body. A body that shows
 *  different content there (By hand: the full receipt in the column, two lines under the form
 *  below it) branches on this. `false` during SSR and in jsdom. */
export function useAddWide(): boolean {
  return useMediaQuery(ADD_WIDE_QUERY);
}

type AddShellValue = {
  flow: AddFlow;
  /** Switch to another flow (the header pills do the same): rewrites `?add=`, unmounts the
   *  current body. */
  switchFlow: (flow: AddFlow) => void;
  /** Close the overlay: removes `?add=` and returns focus to "+". */
  close: () => void;
  sideEl: HTMLElement | null;
  footerEl: HTMLElement | null;
  lineEl: HTMLElement | null;
  /** Counts a mounted `AddSideColumn`; the column is drawn only while one is mounted. */
  registerSide: () => () => void;
};

const AddShellContext = createContext<AddShellValue | null>(null);
export const AddShellProvider = AddShellContext.Provider;

/**
 * The open flow and the overlay's two actions, for a body mounted inside the overlay. `null`
 * outside it (e.g. a body rendered on its own in a test or in onboarding), so a body can fall
 * back to its standalone layout.
 */
export function useAddShell(): Pick<AddShellValue, "flow" | "switchFlow" | "close"> | null {
  const ctx = useContext(AddShellContext);
  if (!ctx) return null;
  return { flow: ctx.flow, switchFlow: ctx.switchFlow, close: ctx.close };
}

/**
 * The side column slot. Its children are always portalled into one element: from 1400px an
 * 18rem column beside the body that scrolls on its own, below 1400px a block in the same
 * scrolling flow right after the body. CSS moves it, so crossing 1400px never remounts the
 * children (input and an `aria-live` receipt keep their state), and it exists once, never as two
 * copies. A body that wants different content at the two widths branches on `useAddWide()`.
 *
 * Outside the overlay it renders its children in place.
 */
export function AddSideColumn({ children }: { children: ReactNode }) {
  const ctx = useContext(AddShellContext);
  const register = ctx?.registerSide;
  useEffect(() => register?.(), [register]);
  if (!ctx) return <>{children}</>;
  return ctx.sideEl ? createPortal(children, ctx.sideEl) : null;
}

/**
 * The footer slot: content portalled into the panel's footer bar, which stays visible under the
 * scrolling body (and above the safe area on phones). It sits in one wrapping flex row before
 * the shell's Cancel and the form's submit button (bodies that portal their submit button
 * through `useSheetFooter()` keep working). A note on the left takes `mr-auto` (or
 * `flex-1`); a line above the buttons takes `basis-full`. On phones the bar collapses when
 * neither this slot nor a submit button holds anything (Cancel is the header's × there).
 *
 * Outside the overlay it renders nothing.
 */
export function AddFooter({ children }: { children: ReactNode }) {
  const ctx = useContext(AddShellContext);
  return ctx?.footerEl ? createPortal(children, ctx.footerEl) : null;
}

/**
 * The header line under the title: one true sentence about what is open ("3 files · 27 drafts
 * found", "Trade Republic · Sample Investor"). Replaces the shell's default line for the flow
 * while mounted. Text only; it is the dialog's description.
 *
 * Outside the overlay it renders nothing.
 */
export function AddHeaderLine({ children }: { children: ReactNode }) {
  const ctx = useContext(AddShellContext);
  return ctx?.lineEl ? createPortal(children, ctx.lineEl) : null;
}
