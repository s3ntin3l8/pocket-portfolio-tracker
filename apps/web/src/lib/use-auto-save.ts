"use client";

import * as React from "react";
import { useSaveToast, type SaveToastApi } from "@/components/ui/save-toast";

/**
 * The save rule for controls that save as they change (switch, picker, segmented choice, option
 * card, reorder): the control shows the new value at once, the request runs, and the save toast
 * confirms it with Undo (which sends the previous value). A failed save puts the control back to
 * its previous value and shows "Could not save" with Retry (which sends the attempted value again).
 *
 * Saves can overlap (a fast double toggle). Their requests go out in order, one after another, so
 * the server ends on what the control shows. Only the newest save decides what the control shows
 * and toasts: an older one that fails does not roll back over a newer value, and an older one that
 * succeeds shows no toast of its own. A failure rolls back to the last value the server is known
 * to hold (the newest successful save, or the saved value from outside), never to another save's
 * optimistic value.
 */
export interface AutoSaveOptions<T> {
  /** The saved value (from the server). The control follows it while no save is in flight. */
  value: T;
  /** Sends the value; rejects on failure. */
  save: (next: T) => Promise<unknown>;
  isEqual?: (a: T, b: T) => boolean;
  /** Called after a save (or an undo) succeeded, e.g. to refresh server data. */
  onSaved?: (saved: T) => void;
  /** Injected in tests; defaults to the app's save toast. */
  toast?: SaveToastApi;
}

export interface AutoSave<T> {
  /** What the control shows: the optimistic value while a save is in flight. */
  value: T;
  /** Change the value and save it. Resolves `true` once saved, `false` on failure or no change. */
  commit: (next: T) => Promise<boolean>;
  /** The latest value synchronously (for event handlers in the same tick). */
  current: () => T;
  pending: boolean;
}

type CommitKind = "change" | "undo" | "retry";

export function useAutoSave<T>({
  value,
  save,
  isEqual = Object.is,
  onSaved,
  toast: injectedToast,
}: AutoSaveOptions<T>): AutoSave<T> {
  const appToast = useSaveToast();
  const toast = injectedToast ?? appToast;
  const [shown, setShown] = React.useState(value);
  const [pending, setPending] = React.useState(0);
  // `shownRef` is what handlers compare against in the same tick (Enter, then blur): `show`
  // writes it at once, and it follows every rendered value.
  const shownRef = React.useRef(value);
  const seqRef = React.useRef(0);
  React.useLayoutEffect(() => {
    shownRef.current = shown;
  }, [shown]);

  // The last value the server is known to hold: the newest successful save, or the saved value
  // from outside, whichever came last. A failure rolls back to it, never to another save's
  // optimistic value.
  const confirmedRef = React.useRef(value);
  // Requests go out one after another, so the server ends on the value the control shows: two
  // quick changes are never two racing requests that could land in the wrong order.
  const queueRef = React.useRef<Promise<unknown>>(Promise.resolve());

  // Keep the latest callbacks without re-creating `commit` on every render.
  const latest = React.useRef({ save, isEqual, onSaved, toast });
  React.useLayoutEffect(() => {
    latest.current = { save, isEqual, onSaved, toast };
  });

  // Follow the saved value when it changes from outside: it is what the server holds now. The
  // control shows it at once unless a save is in flight (then a failure rolls back to it).
  const [lastValue, setLastValue] = React.useState(value);
  if (!isEqual(lastValue, value)) {
    setLastValue(value);
    if (pending === 0) setShown(value);
  }
  React.useLayoutEffect(() => {
    confirmedRef.current = value;
  }, [value]);

  const show = React.useCallback((next: T) => {
    shownRef.current = next;
    setShown(next);
  }, []);

  // Retry and Undo start a new save from inside a finished one.
  const runRef = React.useRef<(next: T, previous: T, kind: CommitKind) => Promise<boolean>>(
    async () => false,
  );

  const run = React.useCallback(
    async (next: T, previous: T, kind: CommitKind): Promise<boolean> => {
      const { save: send, toast: t } = latest.current;
      const seq = ++seqRef.current;
      show(next);
      setPending((n) => n + 1);
      const request = queueRef.current.catch(() => {}).then(() => send(next));
      queueRef.current = request;
      try {
        await request;
      } catch {
        if (seq === seqRef.current) {
          show(confirmedRef.current);
          t.failed(() => {
            void runRef.current(next, shownRef.current, "retry");
          });
        }
        return false;
      } finally {
        setPending((n) => n - 1);
      }
      confirmedRef.current = next;
      if (seq === seqRef.current) {
        latest.current.onSaved?.(next);
        // Undo is itself a save but offers no undo of the undo: the toast just closes.
        if (kind !== "undo") {
          t.saved(() => {
            void runRef.current(previous, shownRef.current, "undo");
          });
        }
      }
      return true;
    },
    [show],
  );
  React.useLayoutEffect(() => {
    runRef.current = run;
  }, [run]);

  const commit = React.useCallback(
    (next: T) => {
      const previous = shownRef.current;
      if (latest.current.isEqual(previous, next)) return Promise.resolve(false);
      return run(next, previous, "change");
    },
    [run],
  );

  const current = React.useCallback(() => shownRef.current, []);

  return { value: shown, commit, current, pending: pending > 0 };
}

export interface AutoSaveFieldOptions {
  /** The saved text (from the server). */
  value: string;
  save: (next: string) => Promise<unknown>;
  /** Returns an error message for an invalid draft, or null. An invalid draft is never saved. */
  validate?: (draft: string) => string | null;
  onSaved?: (saved: string) => void;
  toast?: SaveToastApi;
}

export interface AutoSaveField {
  draft: string;
  error: string | null;
  pending: boolean;
  /** Spread onto the `<input>`: value, change, Enter, Escape and blur. */
  inputProps: {
    value: string;
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
    onBlur: () => void;
    "aria-invalid": boolean | undefined;
  };
  /** Save the draft now (what Enter and blur do). */
  commitDraft: () => Promise<boolean>;
}

/**
 * The save rule for text and number fields: saved on Enter or when the field loses focus, only
 * when the value changed and is valid. An invalid value shows its error and is not saved. Escape
 * puts the saved value back. Enter followed by blur saves once.
 */
export function useAutoSaveField({
  value,
  save,
  validate,
  onSaved,
  toast,
}: AutoSaveFieldOptions): AutoSaveField {
  const auto = useAutoSave({ value, save, onSaved, toast });
  const [draft, setDraftState] = React.useState(auto.value);
  // What Enter and blur read in the same tick as the last keystroke.
  const draftRef = React.useRef(auto.value);
  React.useLayoutEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  const [error, setError] = React.useState<string | null>(null);

  const setDraft = React.useCallback((next: string) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  // When the shown value moves on its own (rollback, undo, a new server value), the field follows.
  const [lastShown, setLastShown] = React.useState(auto.value);
  if (lastShown !== auto.value) {
    setLastShown(auto.value);
    setDraftState(auto.value);
    setError(null);
  }

  const commitDraft = React.useCallback(async () => {
    const next = draftRef.current;
    if (next === auto.current()) {
      setError(null);
      return false;
    }
    const problem = validate?.(next) ?? null;
    setError(problem);
    if (problem) return false;
    return auto.commit(next);
  }, [auto, validate]);

  return {
    draft,
    error,
    pending: auto.pending,
    commitDraft,
    inputProps: {
      value: draft,
      onChange: (event) => {
        setDraft(event.target.value);
        if (error) setError(null);
      },
      onKeyDown: (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void commitDraft();
        } else if (event.key === "Escape") {
          setDraft(auto.current());
          setError(null);
        }
      },
      onBlur: () => {
        void commitDraft();
      },
      "aria-invalid": error ? true : undefined,
    },
  };
}
