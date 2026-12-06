"use client";

import * as React from "react";
import { Check, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

/**
 * The one save toast (Settings, Accounts, Admin): every save, whether automatic or from a form's
 * button, is confirmed by it. "Saved" with Undo, "Could not save" with Retry, or a plain message
 * ("Token created", "Key cleared") without an action.
 *
 * It renders through the app's one sonner `<Toaster>` (mounted in the `(app)` layout) as a custom
 * toast with a fixed id, so a new save replaces the old toast instead of stacking. The timer is
 * owned here, not by sonner: sonner pauses only on hover, and this toast must also pause while
 * keyboard focus is inside it (the Undo button). sonner's region announces a success politely. A
 * failure is announced assertively from a live region of its own, outside sonner's polite one (a
 * live region nested in another is read twice); inside the toast its text is hidden from the
 * polite region and describes the Retry button instead. sonner already drops its motion under
 * `prefers-reduced-motion`.
 */

export const SAVE_TOAST_ID = "pocket-save-toast";
/** How long a success toast stays (about 4 seconds, per the save rule). */
export const SAVED_DURATION_MS = 4000;
/** A failure carries a Retry and is read assertively; it stays twice as long. */
export const FAILED_DURATION_MS = 8000;

export type SaveToastTone = "success" | "failure";

export interface SaveToastOptions {
  message: string;
  tone?: SaveToastTone;
  /** Label and handler of the one action (Undo, Retry). Omit for a toast without action. */
  action?: { label: string; onAction: () => void };
  /** Milliseconds before it closes; `Infinity` keeps it until dismissed. */
  duration?: number;
}

interface ToastTimer {
  handle: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
  paused: boolean;
}

let sequence = 0;
let timer: ToastTimer | null = null;

function clearTimer() {
  if (timer?.handle) clearTimeout(timer.handle);
  timer = null;
}

function startTimer(ms: number) {
  clearTimer();
  if (!Number.isFinite(ms)) return;
  timer = { handle: null, remaining: ms, startedAt: Date.now(), paused: false };
  timer.handle = setTimeout(dismissSaveToast, ms);
}

/** Pause the close timer (pointer over the toast, or focus inside it). */
export function pauseSaveToast() {
  if (!timer || timer.paused) return;
  if (timer.handle) clearTimeout(timer.handle);
  timer.handle = null;
  timer.remaining = Math.max(0, timer.remaining - (Date.now() - timer.startedAt));
  timer.paused = true;
}

/** Resume the close timer with the time that was left. */
export function resumeSaveToast() {
  if (!timer || !timer.paused) return;
  timer.paused = false;
  timer.startedAt = Date.now();
  timer.handle = setTimeout(dismissSaveToast, timer.remaining);
}

export function dismissSaveToast() {
  clearTimer();
  toast.dismiss(SAVE_TOAST_ID);
}

/** Show the save toast, replacing whatever save toast is showing. Returns its sequence number. */
export function showSaveToast({
  message,
  tone = "success",
  action,
  duration = tone === "failure" ? FAILED_DURATION_MS : SAVED_DURATION_MS,
}: SaveToastOptions): number {
  sequence += 1;
  const seq = sequence;
  toast.custom(
    () => (
      // Keyed by the sequence so a replacing toast is a new node: the live region announces it
      // again even when the text is the same ("Saved" after "Saved").
      <SaveToastView
        key={seq}
        message={message}
        tone={tone}
        action={
          action && {
            label: action.label,
            onAction: () => {
              dismissSaveToast();
              action.onAction();
            },
          }
        }
      />
    ),
    { id: SAVE_TOAST_ID, duration: Infinity, position: "bottom-center", unstyled: true },
  );
  startTimer(duration);
  if (tone === "failure") announceAssertive(message);
  // A replacing toast is a new node under a pointer or focus that did not move, so no enter or
  // focus event fires for it: read the state from the DOM once it is drawn.
  if (typeof window !== "undefined") requestAnimationFrame(pauseIfEngaged);
  return seq;
}

export const SAVE_TOAST_ANNOUNCER_ID = "pocket-save-toast-announcer";

/** Read `text` assertively from a visually hidden live region kept outside sonner's toaster. */
export function announceAssertive(text: string) {
  if (typeof document === "undefined") return;
  let region = document.getElementById(SAVE_TOAST_ANNOUNCER_ID);
  if (!region) {
    region = document.createElement("div");
    region.id = SAVE_TOAST_ANNOUNCER_ID;
    region.setAttribute("aria-live", "assertive");
    region.setAttribute("aria-atomic", "true");
    region.className = "sr-only";
    document.body.append(region);
  }
  // Clear first so the same text ("Could not save" twice) is announced again.
  region.textContent = "";
  const target = region;
  requestAnimationFrame(() => {
    target.textContent = text;
  });
}

/** Pause when the pointer is over the toast or focus is inside it. */
export function pauseIfEngaged() {
  const el = document.querySelector("[data-slot=save-toast]");
  if (el && (el.matches(":hover") || el.contains(document.activeElement))) pauseSaveToast();
}

/** The toast itself: the popover surface, a hairline, pill radius, 44px tall, neutral colours. */
export function SaveToastView({
  message,
  tone = "success",
  action,
  className,
}: {
  message: string;
  tone?: SaveToastTone;
  action?: { label: string; onAction: () => void };
  className?: string;
}) {
  const failed = tone === "failure";
  const messageId = React.useId();
  const Icon = failed ? TriangleAlert : Check;
  return (
    <div
      data-slot="save-toast"
      data-tone={tone}
      onPointerEnter={pauseSaveToast}
      onPointerLeave={resumeSaveToast}
      onFocus={pauseSaveToast}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) resumeSaveToast();
      }}
      className={cn(
        // Phones: the full toaster width (16px margins, above the bottom bar). From 760px: as wide
        // as the text, at most 22rem, centred.
        "pointer-events-auto mx-auto flex min-h-hit w-full items-center gap-2.5 rounded-pill bg-popover py-0 pl-4 text-body text-popover-foreground shadow-modal tab:w-max tab:max-w-[22rem]",
        action ? "pr-1" : "pr-4",
        className,
      )}
    >
      <Icon className="size-[18px] shrink-0" strokeWidth={2} aria-hidden />
      {/* A failure is announced by `announceAssertive`; here it only describes the Retry. */}
      <p
        id={messageId}
        aria-hidden={failed || undefined}
        className="min-w-0 flex-1 py-2.5 font-medium"
      >
        {message}
      </p>
      {action && (
        <button
          type="button"
          onClick={action.onAction}
          aria-describedby={failed ? messageId : undefined}
          className="inline-flex min-h-hit min-w-hit shrink-0 cursor-pointer items-center justify-center rounded-pill px-3.5 text-body-sm font-semibold uppercase tracking-label transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

export interface SaveToastApi {
  /** "Saved", with Undo when `undo` is given. */
  saved: (undo?: () => void) => void;
  /** "Could not save", with Retry. */
  failed: (retry: () => void) => void;
  /** A plain confirmation without an action ("Token created", "Key cleared"). */
  done: (message: string) => void;
}

/** The one hook every save goes through. */
export function useSaveToast(): SaveToastApi {
  const t = useTranslations("SaveToast");
  return React.useMemo<SaveToastApi>(
    () => ({
      saved: (undo) => {
        showSaveToast({
          message: t("saved"),
          action: undo ? { label: t("undo"), onAction: undo } : undefined,
        });
      },
      failed: (retry) => {
        showSaveToast({
          message: t("failed"),
          tone: "failure",
          action: { label: t("retry"), onAction: retry },
        });
      },
      done: (message) => {
        showSaveToast({ message });
      },
    }),
    [t],
  );
}
