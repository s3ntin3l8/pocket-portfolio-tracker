import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Toaster, toast } from "sonner";
import messages from "../messages/en.json";
import {
  FAILED_DURATION_MS,
  SAVED_DURATION_MS,
  SAVE_TOAST_ANNOUNCER_ID,
  SAVE_TOAST_ID,
  SaveToastView,
  announceAssertive,
  dismissSaveToast,
  pauseIfEngaged,
  pauseSaveToast,
  resumeSaveToast,
  showSaveToast,
  useSaveToast,
  type SaveToastApi,
} from "../src/components/ui/save-toast";

function Harness({ onApi }: { onApi: (api: SaveToastApi) => void }) {
  onApi(useSaveToast());
  return <Toaster />;
}

function renderToaster() {
  let api!: SaveToastApi;
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Harness onApi={(a) => (api = a)} />
    </NextIntlClientProvider>,
  );
  return () => api;
}

afterEach(() => {
  act(() => dismissSaveToast());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("save toast (rendered)", () => {
  it("shows Saved with Undo, and Undo runs the undo and closes it", async () => {
    const api = renderToaster();
    const undo = vi.fn();
    act(() => api().saved(undo));
    expect(await screen.findByText("Saved")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText("Saved")).toBeNull());
  });

  it("a new save replaces the old toast instead of stacking", async () => {
    const api = renderToaster();
    act(() => api().saved(() => {}));
    await screen.findByText("Saved");
    act(() => api().done("Token created"));
    expect(await screen.findByText("Token created")).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
    // Without an action there is no button.
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("a failure is announced assertively outside the toaster and offers Retry", async () => {
    const api = renderToaster();
    const retry = vi.fn();
    act(() => api().failed(retry));
    const button = await screen.findByRole("button", { name: "Retry" });
    // The assertive region lives outside sonner's polite region, so it is not read twice.
    const region = document.getElementById(SAVE_TOAST_ANNOUNCER_ID)!;
    expect(region.getAttribute("aria-live")).toBe("assertive");
    expect(region.closest("[aria-live=polite]")).toBeNull();
    await waitFor(() => expect(region.textContent).toBe("Could not save"));
    // Inside the toast the text is hidden from the polite region and describes the Retry.
    const message = document.getElementById(button.getAttribute("aria-describedby")!)!;
    expect(message.textContent).toBe("Could not save");
    expect(message.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("announces the same failure again", async () => {
    announceAssertive("Could not save");
    const region = document.getElementById(SAVE_TOAST_ANNOUNCER_ID)!;
    await waitFor(() => expect(region.textContent).toBe("Could not save"));
    announceAssertive("Could not save");
    expect(region.textContent).toBe("");
    await waitFor(() => expect(region.textContent).toBe("Could not save"));
    expect(document.querySelectorAll(`#${SAVE_TOAST_ANNOUNCER_ID}`)).toHaveLength(1);
  });

  it("success is announced only by the toaster's polite region", async () => {
    const api = renderToaster();
    act(() => api().saved());
    await screen.findByText("Saved");
    expect(screen.getByText("Saved").getAttribute("aria-hidden")).toBeNull();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

describe("save toast timer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(toast, "custom").mockImplementation(() => SAVE_TOAST_ID);
  });

  it("closes a success after about 4 seconds", () => {
    const dismiss = vi.spyOn(toast, "dismiss");
    showSaveToast({ message: "Saved" });
    vi.advanceTimersByTime(SAVED_DURATION_MS - 1);
    expect(dismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dismiss).toHaveBeenCalledWith(SAVE_TOAST_ID);
  });

  it("keeps a failure longer", () => {
    const dismiss = vi.spyOn(toast, "dismiss");
    showSaveToast({ message: "Could not save", tone: "failure" });
    vi.advanceTimersByTime(SAVED_DURATION_MS);
    expect(dismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FAILED_DURATION_MS - SAVED_DURATION_MS);
    expect(dismiss).toHaveBeenCalled();
  });

  it("pauses while hovered or focused and resumes with the time left", () => {
    const dismiss = vi.spyOn(toast, "dismiss");
    showSaveToast({ message: "Saved" });
    vi.advanceTimersByTime(3000);
    pauseSaveToast();
    pauseSaveToast(); // idempotent
    vi.advanceTimersByTime(10_000);
    expect(dismiss).not.toHaveBeenCalled();
    resumeSaveToast();
    vi.advanceTimersByTime(999);
    expect(dismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("a replacing toast restarts the timer", () => {
    const dismiss = vi.spyOn(toast, "dismiss");
    showSaveToast({ message: "Saved" });
    vi.advanceTimersByTime(3000);
    showSaveToast({ message: "Saved" });
    vi.advanceTimersByTime(3000);
    expect(dismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("an infinite duration never closes on its own, and resume without a timer is a no-op", () => {
    const dismiss = vi.spyOn(toast, "dismiss");
    showSaveToast({ message: "Saved", duration: Infinity });
    resumeSaveToast();
    vi.advanceTimersByTime(60_000);
    expect(dismiss).not.toHaveBeenCalled();
  });

  it("replaces through one fixed id", () => {
    showSaveToast({ message: "Saved" });
    showSaveToast({ message: "Saved" });
    const calls = vi.mocked(toast.custom).mock.calls;
    expect(calls).toHaveLength(2);
    for (const [, options] of calls) {
      expect(options).toMatchObject({
        id: SAVE_TOAST_ID,
        duration: Infinity,
        position: "bottom-center",
      });
    }
  });
});

describe("replacing a toast the user is engaged with", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(toast, "custom").mockImplementation(() => SAVE_TOAST_ID);
  });

  it("stays paused while focus is inside the new toast", () => {
    const dismiss = vi.spyOn(toast, "dismiss");
    render(<SaveToastView message="Saved" action={{ label: "Undo", onAction: () => {} }} />);
    showSaveToast({ message: "Saved" });
    screen.getByRole("button", { name: "Undo" }).focus();
    pauseIfEngaged();
    vi.advanceTimersByTime(30_000);
    expect(dismiss).not.toHaveBeenCalled();
  });

  it("runs its timer when nothing is engaged", () => {
    const dismiss = vi.spyOn(toast, "dismiss");
    render(<SaveToastView message="Saved" />);
    showSaveToast({ message: "Saved" });
    pauseIfEngaged();
    vi.advanceTimersByTime(SAVED_DURATION_MS);
    expect(dismiss).toHaveBeenCalled();
  });

  it("checks after the new toast is drawn", () => {
    const raf = vi.spyOn(window, "requestAnimationFrame");
    showSaveToast({ message: "Saved" });
    expect(raf).toHaveBeenCalledWith(pauseIfEngaged);
  });
});

describe("SaveToastView", () => {
  beforeEach(() => vi.useFakeTimers());

  it("pauses on pointer enter and focus, resumes on leave and on blur out of it", () => {
    vi.spyOn(toast, "custom").mockImplementation(() => SAVE_TOAST_ID);
    const dismiss = vi.spyOn(toast, "dismiss");
    showSaveToast({ message: "Saved" });
    const onAction = vi.fn();
    render(<SaveToastView message="Saved" action={{ label: "Undo", onAction }} />);
    const root = document.querySelector<HTMLElement>("[data-slot=save-toast]")!;

    fireEvent.pointerEnter(root);
    vi.advanceTimersByTime(10_000);
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.pointerLeave(root);

    fireEvent.focus(screen.getByRole("button", { name: "Undo" }));
    vi.advanceTimersByTime(10_000);
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.blur(screen.getByRole("button", { name: "Undo" }), { relatedTarget: null });
    vi.advanceTimersByTime(SAVED_DURATION_MS);
    expect(dismiss).toHaveBeenCalled();
  });

  it("marks the tone for styling", () => {
    render(<SaveToastView message="Could not save" tone="failure" />);
    expect(document.querySelector("[data-slot=save-toast]")?.getAttribute("data-tone")).toBe(
      "failure",
    );
  });
});
