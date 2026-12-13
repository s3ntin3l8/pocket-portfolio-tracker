"use client";

import { BACK_BUTTON_CLASS, BackIcon } from "@/components/back-button";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useBackToClose } from "@/lib/use-back-to-close";
import { useRestoreFocus } from "@/lib/use-restore-focus";
import { useFullScreenOverlayRegistration } from "@/components/full-screen-overlay";
import { SheetFooterChromeContext, SheetFooterContext } from "@/components/ui/sheet";

function Dialog({
  open,
  onOpenChange,
  backToClose = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root> & {
  /** `false` when the URL already owns the history entry (a details overlay driven by a search
   *  param, `components/reports/frame/report-detail.tsx`): Back closes it by leaving that
   *  entry, so the dialog must not push a marker of its own. */
  backToClose?: boolean;
}) {
  // Android hardware/gesture back closes the dialog instead of navigating the route.
  useBackToClose(open, backToClose ? onOpenChange : undefined);
  // Trigger-less dialogs (shortcut / state-driven) otherwise lose focus to <body> on close.
  const restoreFocus = useRestoreFocus(open);
  return (
    <RestoreFocusContext.Provider value={restoreFocus}>
      <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} {...props} />
    </RestoreFocusContext.Provider>
  );
}
const RestoreFocusContext = React.createContext<((event: Event) => void) | undefined>(undefined);
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

function DialogOverlay({
  className,
  fullScreenOnMobile,
  fullScreenBelow = "md",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay> & {
  fullScreenOnMobile: boolean;
  /** The breakpoint below which the content is full screen (`panel` switches at `tab:`). */
  fullScreenBelow?: "md" | "tab";
}) {
  return (
    <DialogPrimitive.Overlay
      className={cn(
        "fixed inset-0 z-50",
        // A full-screen mobile overlay isn't a modal over other content — no scrim.
        // Non-full-screen (confirms/pickers) always gets the scrim.
        fullScreenOnMobile
          ? fullScreenBelow === "tab"
            ? "bg-transparent tab:bg-scrim"
            : "bg-transparent md:bg-scrim"
          : "bg-scrim",
        "data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out",
        className,
      )}
      {...props}
    />
  );
}

/** Desktop max-width per size tier — collapses six ad-hoc widths (448/480/600/860/1080/
 *  1120px) scattered across the pre-migration overlays down to four named ones. Each
 *  value is a complete, literal Tailwind class so the JIT scanner can find it regardless
 *  of which branch runs at build time — do not construct these via string interpolation. */
export type DialogSize = "sm" | "md" | "lg" | "xl";

const SIZE_CLASS: Record<DialogSize, string> = {
  sm: "md:max-w-[480px]", // confirms, small pickers, read-only detail
  md: "md:max-w-[600px]", // single-column forms
  lg: "md:max-w-[880px]", // forms with a summary/second column
  xl: "md:max-w-[1080px]", // rail + content shells
};

const SIZE_CLASS_STATIC: Record<DialogSize, string> = {
  sm: "max-w-[480px]",
  md: "max-w-[600px]",
  lg: "max-w-[880px]",
  xl: "max-w-[1080px]",
};

/**
 * A full-screen dialog on a phone starts at the top edge of the screen, and the installed app
 * draws under the status bar (`viewportFit: "cover"`, `black-translucent`). So the full-screen
 * state pads its top by the safe-area inset, as the shell's top bar does; without it the header
 * row (back, title, close) sits under the clock and cannot be tapped. Keyed by the breakpoint
 * below which the dialog is full screen (`panel` switches at `tab:`). Literal classes, so the
 * Tailwind scanner finds them.
 */
export const DIALOG_SAFE_TOP = {
  md: "max-md:pt-[env(safe-area-inset-top)]",
  tab: "max-tab:pt-[env(safe-area-inset-top)]",
} as const;
/**
 * The same, for an unstructured dialog that pads itself with `p-6`. A caller that passes `p-0`
 * for its own header must also pass {@link DIALOG_SAFE_TOP}: `p-0` does not override a
 * `max-md:` class, so without it the dialog would keep these 1.5rem above that header.
 */
const SAFE_TOP_PADDED = {
  md: "max-md:pt-[calc(1.5rem+env(safe-area-inset-top))]",
  tab: "max-tab:pt-[calc(1.5rem+env(safe-area-inset-top))]",
} as const;
/**
 * Left and right safe-area insets (a notched phone in landscape, about 47px a side). Not keyed
 * by breakpoint: such a phone is wider than `md`, and the inset is 0 where there is no notch.
 * {@link DIALOG_SAFE_SIDES} is for a scroll region, or a `p-0` dialog, whose children pad
 * themselves by at least 0.875rem: it adds only what the inset exceeds that by. The other two
 * are `max(own padding, inset)`, for the header and footer bars (`px-4`) and the unstructured
 * `p-6` dialog; a caller's `p-0` overrides them.
 */
export const DIALOG_SAFE_SIDES =
  "pl-[max(0px,calc(env(safe-area-inset-left)-0.875rem))] pr-[max(0px,calc(env(safe-area-inset-right)-0.875rem))]";
const SAFE_SIDES_BAR =
  "pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]";
/** With the bottom: an unstructured dialog is its own scroll region. */
const SAFE_EDGES_PADDED =
  "pl-[max(1.5rem,env(safe-area-inset-left))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))]";
/** For the scrolling body of a dialog without a `footer`: its end clears the home indicator. */
const SAFE_BOTTOM_BODY = {
  md: "max-md:pb-[max(1rem,env(safe-area-inset-bottom))]",
  tab: "max-tab:pb-[max(1rem,env(safe-area-inset-bottom))]",
} as const;
/** The floating close button's `top-4`, moved down by the inset. */
const SAFE_TOP_CLOSE = {
  md: "max-md:top-[calc(1rem+env(safe-area-inset-top))]",
  tab: "max-tab:top-[calc(1rem+env(safe-area-inset-top))]",
} as const;

/** Registers this dialog as an open full-screen overlay (BottomNav hides itself while
 *  any is registered — see the hook's doc comment for why). Deliberately rendered INSIDE
 *  `DialogPrimitive.Content`, not from `DialogContent`'s own body: `Dialog.Root` renders
 *  its children whether or not it's open, so registering there kept the nav hidden on
 *  every route that merely *declares* a dialog — e.g. `AddTransactionMenu`, mounted by
 *  `AppShell` on every page, whose `<Dialog open={false}>` still mounted `DialogContent`.
 *  Only the Portal/Content subtree is gated by Radix's `Presence`, so mount lifetime here
 *  really is open lifetime — as long as no caller passes `forceMount` through `...props`
 *  to `DialogPrimitive.Content` below (nothing does today; `Presence` honors
 *  `forceMount || context.open`, so a future `forceMount` caller would keep this marker
 *  mounted, and the nav hidden, while closed — the same bug class this fixes). */
function FullScreenOverlayMarker() {
  useFullScreenOverlayRegistration(true);
  return null;
}

function DialogContent({
  className,
  children,
  hideClose = false,
  size = "sm",
  fullScreenOnMobile: fullScreenProp = true,
  mobileHeader,
  footer,
  bodyClassName,
  placement = "center",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  /** `side`: a right-hand panel over the page at `md:`+ (full height, 34rem wide, `size`
   *  ignored) and a full-height page below `md`: the report details overlay. Always full
   *  screen on mobile (`fullScreenOnMobile` is ignored).
   *  `panel`: the add overlay's right-hand panel (STRUCTURE-add §A): full screen below `tab:`
   *  (760px), `clamp(34rem, 40vw, 40rem)` from `tab:`, `min(50vw, 54rem)` from 1400px.
   *  `sheet`: a bottom sheet that rises from the bottom edge over a scrim (the phone "+" menu);
   *  never full screen, so the bottom bar stays mounted under the scrim. */
  placement?: "center" | "side" | "panel" | "sheet";
  /** Replaces the default scrolling body wrapper's classes (`min-h-0 flex-1 overflow-y-auto`)
   *  when the content owns its own scroll region, e.g. a chat panel with a pinned composer. */
  bodyClassName?: string;
  /** Suppress the built-in top-right close button — for shells that render their own
   *  close/back affordances in a custom header (mirrors `SheetContent`'s `hideClose`). */
  hideClose?: boolean;
  /** Desktop width tier — see the table on `SIZE_CLASS`. Has no effect on mobile when
   *  `fullScreenOnMobile` (mobile is always edge-to-edge there). */
  size?: DialogSize;
  /** Task-tier overlays (the default): full-screen with no scrim below `md`, a centered
   *  card at `size`'s width at `md:`+ — the desktop-modal/mobile-full-page split every
   *  migrated overlay uses. Set `false` for a small blocking confirm that should stay a
   *  centered card at every width (never takes over the screen) — see
   *  `confirm-action-dialog.tsx`. */
  fullScreenOnMobile?: boolean;
  /** Back-chevron + title row shown only in the mobile full-screen state, replacing the
   *  floating X there (matches `PageHeader`'s look, reused by every full-page form).
   *  Desktop still gets the floating X (or nothing, if `hideClose`). No effect when
   *  `fullScreenOnMobile` is false. */
  mobileHeader?: { title: React.ReactNode; actions?: React.ReactNode };
  /** A persistent, non-scrolling footer — pinned flush to the safe area on mobile
   *  full-screen, an in-flow bottom bar on desktop. Provides `SheetFooterContext` with
   *  its own portal node, so a form already using `useSheetFooter()` (the pattern
   *  `add-transaction-menu.tsx` hand-rolls today) works unchanged inside this primitive. Omit
   *  for forms that render their own submit button inline (a real page with no sticky
   *  chrome of its own). Pass `true` for a footer that's
   *  just the portal slot with no static content of its own (e.g. a form whose own
   *  submit button self-portals via `useSheetFooter()`, like `AddTransactionForm`'s
   *  `SubmitButton`) — the bar still renders and provides the context, just with
   *  nothing alongside the portaled content. */
  footer?: React.ReactNode | true;
}) {
  const tA = useTranslations("A11y");
  const side = placement === "side";
  const panel = placement === "panel";
  const sheet = placement === "sheet";
  const fullScreenOnMobile = side || panel || (!sheet && fullScreenProp);
  const restoreFocus = React.useContext(RestoreFocusContext);
  // `!= null` also catches `null` (not just `undefined`) — a caller passing
  // `condition && <content/>` (a common React idiom) gets `null`, not `false`, when
  // `condition` is falsy, and that must not render an empty footer bar.
  const hasFooter = footer != null && footer !== false;
  const structured = Boolean(mobileHeader || hasFooter);
  const [footerEl, setFooterEl] = React.useState<HTMLDivElement | null>(null);
  const breakpoint = panel ? "tab" : "md";

  const body = structured ? (
    <div
      className={cn(
        bodyClassName ?? "min-h-0 flex-1 overflow-y-auto",
        fullScreenOnMobile && DIALOG_SAFE_SIDES,
        // Not with `bodyClassName`: that content owns its scroll region and its own bottom.
        fullScreenOnMobile && !hasFooter && !bodyClassName && SAFE_BOTTOM_BODY[breakpoint],
      )}
    >
      {children}
    </div>
  ) : (
    children
  );

  const content = hasFooter ? (
    <SheetFooterChromeContext.Provider value={true}>
      <SheetFooterContext.Provider value={footerEl}>{body}</SheetFooterContext.Provider>
    </SheetFooterChromeContext.Provider>
  ) : (
    body
  );

  return (
    <DialogPrimitive.Portal>
      <DialogOverlay
        fullScreenOnMobile={fullScreenOnMobile}
        fullScreenBelow={panel ? "tab" : "md"}
      />
      <DialogPrimitive.Content
        className={cn(
          "fixed z-50 border-border bg-card text-card-foreground shadow-lg",
          panel
            ? "data-[state=open]:max-tab:animate-page-in data-[state=closed]:max-tab:animate-page-out data-[state=open]:tab:animate-drawer-in data-[state=closed]:tab:animate-drawer-out"
            : sheet
              ? "data-[state=open]:animate-sheet-in data-[state=closed]:animate-sheet-out"
              : side
                ? "data-[state=open]:max-md:animate-page-in data-[state=closed]:max-md:animate-page-out data-[state=open]:md:animate-drawer-in data-[state=closed]:md:animate-drawer-out"
                : fullScreenOnMobile
                  ? "data-[state=open]:max-md:animate-page-in data-[state=closed]:max-md:animate-page-out data-[state=open]:md:animate-pop-in data-[state=closed]:md:animate-pop-out"
                  : "data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out",
          structured ? "flex flex-col" : "grid gap-4 overflow-y-auto",
          panel
            ? cn(
                // Phone: a full-height page. From `tab:`: a panel along the right edge.
                "inset-0 h-full max-h-none w-full max-w-none translate-x-0 translate-y-0 rounded-none border-0 shadow-none",
                "tab:left-auto tab:w-[clamp(34rem,40vw,40rem)] tab:border-l tab:shadow-modal min-[1400px]:w-[min(50vw,54rem)]!",
                DIALOG_SAFE_TOP.tab,
                !structured && cn("p-6", SAFE_TOP_PADDED.tab, SAFE_EDGES_PADDED),
              )
            : sheet
              ? cn(
                  // Edge to edge along the bottom, over the bottom bar.
                  "inset-x-0 bottom-0 top-auto h-auto max-h-[90dvh] w-full max-w-none translate-x-0 translate-y-0 rounded-t-[1.4rem] rounded-b-none border-0 shadow-sheet-up",
                  !structured && "p-2",
                )
              : side
                ? cn(
                    // Mobile: a full-height page. Desktop: a panel along the right edge.
                    "inset-0 h-full max-h-none w-full max-w-none translate-x-0 translate-y-0 rounded-none border-0 shadow-none",
                    "md:left-auto md:w-[min(34rem,100%)] md:border-l md:shadow-lg",
                    DIALOG_SAFE_TOP.md,
                    !structured && cn("p-6", SAFE_TOP_PADDED.md, SAFE_EDGES_PADDED),
                  )
                : fullScreenOnMobile
                  ? cn(
                      // Mobile: full screen, no card chrome — a page, not a modal.
                      "inset-0 h-full max-h-none w-full max-w-none translate-x-0 translate-y-0 rounded-none border-0 shadow-none",
                      // Desktop: centered card at the size tier's width.
                      "md:inset-auto md:left-1/2 md:top-1/2 md:h-auto md:w-[calc(100%-2rem)] md:max-h-[88vh] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:border md:shadow-lg",
                      DIALOG_SAFE_TOP.md,
                      !structured && cn("p-6", SAFE_TOP_PADDED.md, SAFE_EDGES_PADDED),
                      SIZE_CLASS[size],
                    )
                  : cn(
                      // Always centered, never full-screen — blocking confirms/small pickers.
                      "left-1/2 top-1/2 h-auto w-[calc(100%-2rem)] max-h-[88vh] -translate-x-1/2 -translate-y-1/2 rounded-xl border",
                      !structured && "p-6",
                      SIZE_CLASS_STATIC[size],
                    ),
          className,
        )}
        {...props}
        onCloseAutoFocus={(event) => {
          props.onCloseAutoFocus?.(event);
          if (!event.defaultPrevented) restoreFocus?.(event);
        }}
      >
        {fullScreenOnMobile && <FullScreenOverlayMarker />}
        {fullScreenOnMobile && mobileHeader && (
          <div
            className={cn(
              "flex shrink-0 items-center gap-3 border-b border-border px-4 py-3 md:hidden",
              SAFE_SIDES_BAR,
            )}
          >
            <DialogPrimitive.Close aria-label={tA("back")} className={BACK_BUTTON_CLASS}>
              <BackIcon />
            </DialogPrimitive.Close>
            {/* Plain heading, not DialogTitle — Radix derives Title's id from the shared
                Dialog context, so a second Title here would duplicate the id the
                caller's own DialogTitle already renders. This is the visible mobile
                heading only; a caller using mobileHeader still owns the one accessible
                DialogTitle (a visually-hidden one is fine if it has no other use for it). */}
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{mobileHeader.title}</h1>
            {mobileHeader.actions}
          </div>
        )}

        {content}

        {hasFooter && (
          <div
            data-slot="dialog-footer"
            className={cn(
              "flex shrink-0 items-center justify-end gap-3 border-t border-border bg-card px-4 py-3",
              // In-flow, not fixed: the mobile full-screen container is already h-full
              // flex-col, so a shrink-0 last child sits flush at its bottom on its own —
              // a `fixed` footer here would leave the flex flow while the scrollable
              // body above it stays sized to the full viewport, hiding the body's own
              // last content behind the footer (the exact bug this migration fixes on
              // the selection bar, finding 4).
              fullScreenOnMobile && [
                SAFE_SIDES_BAR,
                "max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]",
              ],
            )}
          >
            {footer !== true && footer}
            {/* display:contents so a portaled submit button (useSheetFooter) lands as a
                flex sibling of `footer` in DOM order, not visually nested in this div. */}
            <div ref={setFooterEl} className="contents" />
          </div>
        )}

        {!hideClose && (
          <DialogPrimitive.Close
            className={cn(
              "touch-target absolute right-4 top-4 rounded-md opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none",
              // The mobile header's own back-chevron already closes — don't show both.
              fullScreenOnMobile && mobileHeader && "max-md:hidden",
              // Absolute, so the container's safe-area padding does not move it.
              fullScreenOnMobile && SAFE_TOP_CLOSE[breakpoint],
            )}
          >
            <X className="size-4" />
            <span className="sr-only">{tA("close")}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 text-left", className)} {...props} />;
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn("font-semibold leading-none tracking-tight", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
