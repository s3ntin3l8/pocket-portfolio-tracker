"use client";

import { useCallback, useLayoutEffect, type RefObject } from "react";

export interface AutogrowOptions {
  /** Maximum visible lines below `md` (default: 8). */
  mobileMaxLines?: number;
  /** Maximum visible lines from `md` (768px) and up (default: 10). */
  desktopMaxLines?: number;
  /** Fraction of the visual viewport height the field may occupy (default: 0.4). */
  maxViewportRatio?: number;
}

function supportsFieldSizing(): boolean {
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("field-sizing", "content")
  );
}

function readBoxMetrics(el: HTMLTextAreaElement) {
  const style = window.getComputedStyle(el);
  const fontSize = parseFloat(style.fontSize) || 16;
  const parsedLineHeight = parseFloat(style.lineHeight);
  // jsdom and unstyled elements report "normal"; fall back to a whole-pixel line height.
  const lineHeight =
    Number.isFinite(parsedLineHeight) && parsedLineHeight > 0
      ? parsedLineHeight
      : Math.round(fontSize * 1.5);
  const paddingY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
  const borderY =
    (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
  return { lineHeight, chromeY: paddingY + borderY };
}

/**
 * Grows a textarea from one line up to a line/viewport cap, then scrolls inside itself.
 * Uses native `field-sizing: content` where supported (e.g. modern Chromium, Safari 26+)
 * and falls back to `scrollHeight` measurement otherwise (iOS Safari before 26, Firefox).
 */
export function useAutogrowTextarea(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  options: AutogrowOptions = {},
): void {
  const mobileMaxLines = options.mobileMaxLines ?? 8;
  const desktopMaxLines = options.desktopMaxLines ?? 10;
  const maxViewportRatio = options.maxViewportRatio ?? 0.4;

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;

    const { lineHeight, chromeY } = readBoxMetrics(el);
    const isDesktop = window.matchMedia?.("(min-width: 768px)").matches ?? false;
    const maxLines = isDesktop ? desktopMaxLines : mobileMaxLines;
    const viewportHeight = window.visualViewport?.height || window.innerHeight || 0;
    const viewportCap = viewportHeight > 0 ? viewportHeight * maxViewportRatio : Infinity;
    const linesForViewport =
      viewportHeight > 0 ? Math.max(1, Math.floor((viewportCap - chromeY) / lineHeight)) : maxLines;
    const effectiveMaxLines = Math.min(maxLines, linesForViewport);
    const maxHeight = effectiveMaxLines * lineHeight + chromeY;

    el.style.maxHeight = `${maxHeight}px`;

    if (supportsFieldSizing()) {
      el.style.setProperty("field-sizing", "content");
      el.style.height = "";
      el.style.overflowY = el.scrollHeight > el.clientHeight ? "auto" : "hidden";
      return;
    }

    el.style.removeProperty("field-sizing");
    const prevScrollTop = el.scrollTop;
    el.style.height = "auto";
    const contentHeight = el.scrollHeight;
    const rawLines = Math.max(1, Math.round((contentHeight - chromeY) / lineHeight));
    const snappedHeight = rawLines * lineHeight + chromeY;
    const nextHeight = Math.min(snappedHeight, maxHeight);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = contentHeight > maxHeight ? "auto" : "hidden";
    if (contentHeight > maxHeight && el.scrollTop !== prevScrollTop) {
      el.scrollTop = prevScrollTop;
    }
  }, [ref, mobileMaxLines, desktopMaxLines, maxViewportRatio]);

  useLayoutEffect(() => {
    measure();
  }, [measure, value]);

  useLayoutEffect(() => {
    const el = ref.current;
    const vv = window.visualViewport;
    window.addEventListener("resize", measure);
    vv?.addEventListener("resize", measure);

    let lastWidth = el?.clientWidth ?? 0;
    const ro =
      el && typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            if (el.clientWidth !== lastWidth) {
              lastWidth = el.clientWidth;
              measure();
            }
          })
        : null;
    if (el) ro?.observe(el);

    return () => {
      window.removeEventListener("resize", measure);
      vv?.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [ref, measure]);
}
