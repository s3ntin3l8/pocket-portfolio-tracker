import { vi } from "vitest";

// Node's native AbortSignal.timeout is not driven by Vitest's fake timers; route it
// through a faked setTimeout so advancing fake timers triggers the abort deterministically.
export function fakeAbortTimeouts() {
  return vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(
      () =>
        controller.abort(
          new DOMException("The operation was aborted due to timeout", "TimeoutError"),
        ),
      ms,
    );
    return controller.signal;
  });
}
