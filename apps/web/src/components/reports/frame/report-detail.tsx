"use client";

import { cn } from "@/lib/utils";
import { replaceUrlParam } from "@/lib/url-state";
import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { BACK_BUTTON_CLASS } from "@/components/back-button";
import {
  DIALOG_SAFE_SIDES,
  DIALOG_SAFE_TOP,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * The one details overlay of the report pages (a payment, a trade, a plan, a document): a
 * right-hand panel over the page from `md`, a full-height page below it. It is driven by one
 * search param (`?pay=<id>`, `?trade=<id>`), so a detail is linkable and Back closes it.
 *
 * History (the URL owns it; the dialog pushes no marker of its own, `backToClose={false}`):
 * - Opening from the page pushes one entry carrying the param (`pushState`, shallow: no server
 *   round-trip). Back leaves that entry and so closes the overlay.
 * - Closing (×, Esc, the scrim) after such an open goes back over that entry, so the page entry
 *   below stays clean and a reload does not reopen the detail.
 * - Arriving on a deep link (no entry of ours to go back over), closing removes the param in
 *   place (`replaceUrlParam`); Back then leaves the page as usual.
 * - A link inside the overlay to another route is an ordinary navigation: nothing is popped.
 * `open` passes `null` state to `pushState`, as Next's shallow-routing docs do: passing the old
 * state through would let a later `router.refresh()` restore the old URL. `close` delegates to
 * `replaceUrlParam` so Next follows the write without dropping any custom history state.
 */

/** Per param, the URL of the entry this module pushed for it (absent: none, or it was left),
 *  so two details on one page (`?trade=` and `?pay=`) each know their own entry. */
const pushedHref = new Map<string, string>();

const currentHref = () =>
  `${window.location.pathname}${window.location.search}${window.location.hash}`;

/** The entry `close` is going back over: Back lands asynchronously, so until its `popstate`
 *  the URL still names that entry although `pushedHref` no longer does. */
let leavingHref: string | null = null;

let healArmed = false;

/** Refresh once more after Back leaves the current entry, if that entry is one `open` pushed. */
function healOnLeave(router: { refresh: () => void }): void {
  const href = currentHref();
  if (healArmed || (href !== leavingHref && ![...pushedHref.values()].includes(href))) return;
  healArmed = true;
  window.addEventListener(
    "popstate",
    () => {
      healArmed = false;
      router.refresh();
      // A detail opened from another detail: the entry below is a pushed one too.
      healOnLeave(router);
    },
    { once: true },
  );
}

/**
 * `router.refresh()` for a change saved from a report detail; use it instead of calling the
 * router directly (#1859). On a pushed entry the router's tree has no `?<param>=` in its page
 * segment, so the refresh mismatches, and Next (16.5) leaves the page's back/forward cache
 * entry with empty data. Going back then restores that entry, the page suspends for good and
 * no later URL change renders (the next dialog never opens). Refreshing again on the entry
 * below replaces the data.
 */
export function refreshFromDetail(router: { refresh: () => void }): void {
  router.refresh();
  healOnLeave(router);
}

/** The current URL with `param` set to `value` (null removes it). */
export function hrefWithParam(
  pathname: string,
  search: string,
  param: string,
  value: string | null,
): string {
  const params = new URLSearchParams(search);
  if (value === null) params.delete(param);
  else params.set(param, value);
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ""}`;
}

/** Open and close a detail held in `param`. `value` is the open detail's id, or null. */
export function useReportDetail(param: string) {
  const searchParams = useSearchParams();
  const value = searchParams.get(param);

  const open = React.useCallback(
    (id: string) => {
      const next =
        hrefWithParam(window.location.pathname, window.location.search, param, id) +
        window.location.hash;
      if (next === currentHref()) return;
      window.history.pushState(null, "", next);
      pushedHref.set(param, next);
    },
    [param],
  );

  const close = React.useCallback(() => {
    const pushed = pushedHref.get(param);
    pushedHref.delete(param);
    if (pushed !== undefined && pushed === currentHref()) {
      leavingHref = pushed;
      window.addEventListener("popstate", () => (leavingHref = null), { once: true });
      window.history.back();
      return;
    }
    replaceUrlParam(param, null);
  }, [param]);

  return { value, open, close };
}

/**
 * A link that opens a detail: a real `href` (so it can be opened in a new tab or copied), and a
 * plain click opens the overlay in place.
 */
export function ReportDetailLink({
  param,
  value,
  className,
  children,
  ...rest
}: Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  param: string;
  value: string;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { open } = useReportDetail(param);
  const href = hrefWithParam(pathname, searchParams.toString(), param, value);
  return (
    <a
      {...rest}
      href={href}
      className={className}
      onClick={(event) => {
        rest.onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        open(value);
      }}
    >
      {children}
    </a>
  );
}

/**
 * The overlay. It is open while `param` is in the URL and `children(value)` renders something;
 * an id the page does not know (`children` returns null) leaves it closed.
 */
export function ReportDetailOverlay({
  param,
  title,
  description,
  footer,
  children,
}: {
  param: string;
  /** The overlay's heading for this detail. */
  title: (value: string) => string;
  /** An optional line under the heading. */
  description?: (value: string) => React.ReactNode;
  /** Actions pinned at the bottom (e.g. "Open in Activity"). */
  footer?: (value: string) => React.ReactNode;
  children: (value: string) => React.ReactNode;
}) {
  const t = useTranslations("ReportFrame");
  const { value, close } = useReportDetail(param);
  const body = value === null ? null : children(value);
  // `cond && <X/>` gives false or "" for "nothing": only real content opens the panel.
  const open = value !== null && Boolean(body);
  // Keep drawing the last detail while the panel animates out (the param is already gone).
  const [lastValue, setLastValue] = React.useState<string | null>(null);
  if (open && value !== lastValue) setLastValue(value);
  const shownValue = open ? value : lastValue;
  const last =
    shownValue === null ? null : { value: shownValue, body: open ? body : children(shownValue) };
  const desc = last && description ? description(last.value) : null;
  const foot = last && footer ? footer(last.value) : null;

  return (
    <Dialog
      open={open}
      backToClose={false}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      {last && (
        <DialogContent
          placement="side"
          hideClose
          className={cn(
            "flex flex-col gap-0 overflow-hidden p-0",
            DIALOG_SAFE_TOP.md,
            DIALOG_SAFE_SIDES,
          )}
          data-report-detail={param}
          // The save toast is mounted outside the panel, but its Undo or Retry acts on what the
          // panel shows (a Gold plan's skipped installment): pressing it is not "outside".
          onInteractOutside={(event) => {
            if (event.target instanceof Element && event.target.closest("[data-slot=save-toast]")) {
              event.preventDefault();
            }
          }}
          {...(desc ? {} : { "aria-describedby": undefined })}
        >
          <div className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3 md:px-6">
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-heading font-medium">{title(last.value)}</DialogTitle>
              {desc ? <DialogDescription className="text-body-sm">{desc}</DialogDescription> : null}
            </div>
            <button
              type="button"
              onClick={close}
              aria-label={t("detailClose")}
              className={BACK_BUTTON_CLASS}
            >
              <X className="size-[18px]" aria-hidden />
            </button>
          </div>
          <div
            data-slot="report-detail-body"
            className={cn(
              "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 md:px-6",
              !foot && "max-md:pb-[max(1rem,env(safe-area-inset-bottom))]",
            )}
          >
            {last.body}
          </div>
          {foot ? (
            <div
              data-slot="report-detail-footer"
              className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-line px-4 py-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6"
            >
              {foot}
            </div>
          ) : null}
        </DialogContent>
      )}
    </Dialog>
  );
}
