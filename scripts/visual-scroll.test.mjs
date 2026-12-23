// @vitest-environment jsdom
/* global document */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDialogScroll } from "../visual/hooks.mjs";

// jsdom has no layout, so the scroll offset is defined here.
const dialogBody = (scrollTop) => {
  document.body.innerHTML = '<div role="dialog"><div></div></div>';
  const body = document.querySelector("[role=dialog] > div");
  Object.defineProperty(body, "scrollTop", { configurable: true, ...scrollTop });
  return body;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("resetDialogScroll", () => {
  it("resets a steady element after six 250ms ticks (#1504)", async () => {
    const body = dialogBody({ value: 2, writable: true });
    const done = resetDialogScroll();
    await vi.advanceTimersByTimeAsync(5 * 250);
    expect(body.scrollTop).toBe(2);
    await vi.advanceTimersByTimeAsync(250);
    await done;
    expect(body.scrollTop).toBe(0);
  });

  it("gives up after 80 ticks on an element that keeps scrolling", async () => {
    let offset = 0;
    dialogBody({ get: () => ++offset });
    const failed = expect(resetDialogScroll()).rejects.toThrow("the dialog keeps scrolling");
    await vi.advanceTimersByTimeAsync(80 * 250);
    await failed;
  });
});
