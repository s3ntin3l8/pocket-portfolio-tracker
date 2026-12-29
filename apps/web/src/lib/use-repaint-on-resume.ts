"use client";

import { useEffect } from "react";

/**
 * Fixes #451: on Android, a `backdrop-filter` layer that survives the browser freezing a
 * backgrounded PWA can come back from "thaw" visually intact but with its hit-test region
 * never re-established by the compositor — taps land on the layer and do nothing (the report:
 * a blurred bar fully visible, taps dead, rest of the app fine). The bug was found on the old
 * frame's blurred bottom nav and sticky header; the redesigned frame's bars are opaque and no
 * longer need it. Any interactive `backdrop-filter` layer (fixed, sticky or overlay) must use
 * this hook (AGENTS.md, "Blurred surfaces"). Today those are the batch selection bar
 * (`components/ui/selection-bar-shell.tsx`, fixed to the bottom on phones) and the sticky year
 * headers of the income timeline (`components/income/income-timeline.tsx`). The sheet scrim
 * (`components/ui/sheet.tsx`) blurs too but is not operated, so it does not.
 *
 * Forcing the browser to drop and recreate the backdrop-filter layer re-establishes hit
 * testing. We do that on every resume signal (`visibilitychange` → visible, and `pageshow`
 * for bfcache restores): clear `backdropFilter` + nudge a compositor property so the layer
 * is torn down, then restore it next frame so the recreated layer picks up hit testing
 * correctly. No-op during SSR / before the ref is attached.
 */
export function useRepaintOnResume(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (typeof window === "undefined") return;

    // Set while the filter is dropped: a bfcache restore fires both events before the next frame,
    // and a second capture would save "none" as the value to restore.
    let pending: { frame: number; restore: () => void } | null = null;

    const repaint = () => {
      const el = ref.current;
      if (!el || pending) return;

      const prevFilter = el.style.backdropFilter;
      const prevTransform = el.style.transform;

      el.style.backdropFilter = "none";
      el.style.transform = "translateZ(0)";

      const restore = () => {
        pending = null;
        el.style.backdropFilter = prevFilter;
        el.style.transform = prevTransform;
      };
      pending = { frame: requestAnimationFrame(restore), restore };
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") repaint();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", repaint);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", repaint);
      if (pending) {
        cancelAnimationFrame(pending.frame);
        pending.restore();
      }
    };
  }, [ref]);
}
