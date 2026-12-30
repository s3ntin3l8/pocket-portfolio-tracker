// @vitest-environment jsdom
/* global document */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDialogScroll, scrollPageToEnd } from "../visual/hooks.mjs";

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

describe("scrollPageToEnd", () => {
  // The app shell scrolls this element, never the window. jsdom has no layout, so both are defined here.
  const shell = ({ scrollTop, scrollHeight }) => {
    document.body.innerHTML = '<div data-shell="scroll"></div>';
    const el = document.querySelector("[data-shell=scroll]");
    Object.defineProperty(el, "scrollTop", { configurable: true, ...scrollTop });
    Object.defineProperty(el, "scrollHeight", { configurable: true, get: scrollHeight });
    return el;
  };

  it("scrolls the app shell to its end only after offset and height held for six ticks (#1457)", async () => {
    let height = 2000;
    const el = shell({ scrollTop: { value: 900, writable: true }, scrollHeight: () => height });
    const done = scrollPageToEnd();
    await vi.advanceTimersByTimeAsync(3 * 250);
    height = 2100;
    await vi.advanceTimersByTimeAsync(6 * 250);
    expect(el.scrollTop).toBe(900);
    await vi.advanceTimersByTimeAsync(250);
    await done;
    expect(el.scrollTop).toBe(2100);
  });

  it("gives up after 80 ticks on a page that keeps scrolling", async () => {
    let offset = 0;
    const set = vi.fn();
    shell({ scrollTop: { get: () => ++offset, set }, scrollHeight: () => 2000 });
    const failed = expect(scrollPageToEnd()).rejects.toThrow("the page keeps scrolling");
    await vi.advanceTimersByTimeAsync(80 * 250);
    await failed;
    expect(set).not.toHaveBeenCalled();
  });

  it("fails when the app shell's scroll container is missing", async () => {
    await expect(scrollPageToEnd()).rejects.toThrow("no scroll container");
  });
});
