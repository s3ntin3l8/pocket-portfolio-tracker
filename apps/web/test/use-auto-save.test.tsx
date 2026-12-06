import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { useAutoSave, useAutoSaveField } from "../src/lib/use-auto-save";
import type { SaveToastApi } from "../src/components/ui/save-toast";

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}

function mockToast() {
  return { saved: vi.fn(), failed: vi.fn(), done: vi.fn() } satisfies SaveToastApi;
}

function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useAutoSave", () => {
  it("shows the new value at once, saves it, and confirms with Undo", async () => {
    const toast = mockToast();
    const save = vi.fn(async () => {});
    const onSaved = vi.fn();
    const { result } = renderHook(() => useAutoSave({ value: false, save, toast, onSaved }), {
      wrapper,
    });
    let ok = false;
    await act(async () => {
      ok = await result.current.commit(true);
    });
    expect(ok).toBe(true);
    expect(result.current.value).toBe(true);
    expect(save).toHaveBeenCalledWith(true);
    expect(onSaved).toHaveBeenCalledWith(true);
    expect(toast.saved).toHaveBeenCalledTimes(1);
    expect(typeof toast.saved.mock.calls[0][0]).toBe("function");
  });

  it("is optimistic while the request runs", async () => {
    const toast = mockToast();
    const d = deferred();
    const { result } = renderHook(
      () => useAutoSave({ value: "EUR", save: () => d.promise, toast }),
      { wrapper },
    );
    let done!: Promise<boolean>;
    act(() => {
      done = result.current.commit("IDR");
    });
    expect(result.current.value).toBe("IDR");
    expect(result.current.pending).toBe(true);
    await act(async () => {
      d.resolve();
      await done;
    });
    expect(result.current.pending).toBe(false);
  });

  it("Undo sends the previous value and shows no second toast", async () => {
    const toast = mockToast();
    const save = vi.fn(async () => {});
    const { result } = renderHook(() => useAutoSave({ value: "a", save, toast }), { wrapper });
    await act(async () => {
      await result.current.commit("b");
    });
    const undo = toast.saved.mock.calls[0][0] as () => void;
    await act(async () => {
      undo();
    });
    expect(save).toHaveBeenLastCalledWith("a");
    expect(result.current.value).toBe("a");
    expect(toast.saved).toHaveBeenCalledTimes(1);
  });

  it("rolls back on failure and Retry sends the attempted value again", async () => {
    const toast = mockToast();
    const save = vi.fn().mockRejectedValueOnce(new Error("500")).mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave({ value: 1, save, toast }), { wrapper });
    let ok = true;
    await act(async () => {
      ok = await result.current.commit(2);
    });
    expect(ok).toBe(false);
    expect(result.current.value).toBe(1);
    expect(toast.saved).not.toHaveBeenCalled();
    expect(toast.failed).toHaveBeenCalledTimes(1);

    const retry = toast.failed.mock.calls[0][0] as () => void;
    await act(async () => {
      retry();
    });
    expect(save).toHaveBeenLastCalledWith(2);
    expect(result.current.value).toBe(2);
    expect(toast.saved).toHaveBeenCalledTimes(1);
  });

  it("sends overlapping saves one after another, in the order they were made", async () => {
    const toast = mockToast();
    const first = deferred();
    const second = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useAutoSave({ value: "a", save, toast }), { wrapper });
    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.commit("b");
    });
    act(() => {
      p2 = result.current.commit("c");
    });
    // The control shows the newest value at once, but the second request waits for the first.
    expect(result.current.value).toBe("c");
    await act(async () => {});
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith("b");
    await act(async () => {
      first.resolve();
      await p1;
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("c");
    await act(async () => {
      second.resolve();
      await p2;
    });
    expect(result.current.value).toBe("c");
  });

  it("an older save that fails does not roll back over a newer one", async () => {
    const toast = mockToast();
    const first = deferred();
    const second = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useAutoSave({ value: "a", save, toast }), { wrapper });
    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.commit("b");
    });
    act(() => {
      p2 = result.current.commit("c");
    });
    await act(async () => {
      first.reject(new Error("500"));
      await p1;
    });
    expect(result.current.value).toBe("c");
    expect(toast.failed).not.toHaveBeenCalled();
    await act(async () => {
      second.resolve();
      await p2;
    });
    expect(result.current.value).toBe("c");
    expect(toast.saved).toHaveBeenCalledTimes(1);
  });

  it("an older save that succeeds shows no toast of its own", async () => {
    const toast = mockToast();
    const first = deferred();
    const second = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useAutoSave({ value: "a", save, toast }), { wrapper });
    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.commit("b");
    });
    act(() => {
      p2 = result.current.commit("c");
    });
    await act(async () => {
      first.resolve();
      await p1;
    });
    expect(toast.saved).not.toHaveBeenCalled();
    await act(async () => {
      second.resolve();
      await p2;
    });
    expect(toast.saved).toHaveBeenCalledTimes(1);
  });

  it("two overlapping saves that both fail return to the saved value", async () => {
    const toast = mockToast();
    const save = vi.fn(async () => {
      throw new Error("offline");
    });
    const { result } = renderHook(() => useAutoSave({ value: false, save, toast }), { wrapper });
    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.commit(true);
    });
    act(() => {
      p2 = result.current.commit(false);
    });
    await act(async () => {
      await Promise.all([p1, p2]);
    });
    expect(result.current.value).toBe(false);
    expect(toast.failed).toHaveBeenCalledTimes(1);
  });

  it("a failure after an older success rolls back to that success, not further", async () => {
    const toast = mockToast();
    const second = deferred();
    const save = vi.fn().mockResolvedValueOnce(undefined).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useAutoSave({ value: "a", save, toast }), { wrapper });
    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.commit("b");
    });
    act(() => {
      p2 = result.current.commit("c");
    });
    await act(async () => {
      await p1;
      second.reject(new Error("500"));
      await p2;
    });
    expect(result.current.value).toBe("b");
  });

  it("a failure rolls back to a value that arrived from outside during the save", async () => {
    const toast = mockToast();
    const d = deferred();
    const { result, rerender } = renderHook(
      ({ value }) => useAutoSave({ value, save: () => d.promise, toast }),
      { wrapper, initialProps: { value: "A" } },
    );
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.commit("B");
    });
    rerender({ value: "C" });
    expect(result.current.value).toBe("B");
    await act(async () => {
      d.reject(new Error("500"));
      await p;
    });
    expect(result.current.value).toBe("C");
  });

  it("does nothing for an unchanged value", async () => {
    const toast = mockToast();
    const save = vi.fn(async () => {});
    const { result } = renderHook(() => useAutoSave({ value: "a", save, toast }), { wrapper });
    let ok = true;
    await act(async () => {
      ok = await result.current.commit("a");
    });
    expect(ok).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("follows a new saved value from outside while idle", () => {
    const toast = mockToast();
    const save = vi.fn(async () => {});
    const { result, rerender } = renderHook(({ value }) => useAutoSave({ value, save, toast }), {
      wrapper,
      initialProps: { value: "a" },
    });
    rerender({ value: "z" });
    expect(result.current.value).toBe("z");
    expect(result.current.current()).toBe("z");
  });

  it("keeps the optimistic value when the outside value changes mid-save", async () => {
    const toast = mockToast();
    const d = deferred();
    const { result, rerender } = renderHook(
      ({ value }) => useAutoSave({ value, save: () => d.promise, toast }),
      { wrapper, initialProps: { value: "a" } },
    );
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.commit("b");
    });
    rerender({ value: "x" });
    expect(result.current.value).toBe("b");
    await act(async () => {
      d.resolve();
      await p;
    });
  });
});

function Field({
  value,
  save,
  toast,
  validate,
}: {
  value: string;
  save: (v: string) => Promise<unknown>;
  toast: SaveToastApi;
  validate?: (v: string) => string | null;
}) {
  const field = useAutoSaveField({ value, save, toast, validate });
  return (
    <label>
      Age
      <input {...field.inputProps} />
      {field.error && <span role="status">{field.error}</span>}
    </label>
  );
}

function renderField(props: Partial<React.ComponentProps<typeof Field>> = {}) {
  const toast = props.toast ?? mockToast();
  const save = props.save ?? vi.fn(async () => {});
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Field value={props.value ?? "67"} save={save} toast={toast} validate={props.validate} />
    </NextIntlClientProvider>,
  );
  return { input: screen.getByLabelText("Age") as HTMLInputElement, save, toast };
}

describe("useAutoSaveField", () => {
  it("does not save while typing; saves on Enter", async () => {
    const { input, save } = renderField();
    fireEvent.change(input, { target: { value: "65" } });
    expect(save).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(save).toHaveBeenCalledWith("65");
  });

  it("Enter followed by blur saves once", async () => {
    const { input, save } = renderField();
    fireEvent.change(input, { target: { value: "65" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.blur(input);
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("saves on blur only when the value changed", async () => {
    const { input, save } = renderField();
    await act(async () => {
      fireEvent.blur(input);
    });
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "70" } });
    await act(async () => {
      fireEvent.blur(input);
    });
    expect(save).toHaveBeenCalledWith("70");
  });

  it("an invalid value shows its error and is not saved", async () => {
    const validate = (v: string) => (/^\d+$/.test(v) ? null : "Enter a whole number");
    const { input, save } = renderField({ validate });
    fireEvent.change(input, { target: { value: "abc" } });
    await act(async () => {
      fireEvent.blur(input);
    });
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("Enter a whole number");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    // Typing clears the error.
    fireEvent.change(input, { target: { value: "6" } });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("Escape puts the saved value back", () => {
    const { input, save } = renderField();
    fireEvent.change(input, { target: { value: "99" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("67");
    fireEvent.blur(input);
    expect(save).not.toHaveBeenCalled();
  });

  it("a failed save returns the field to its previous value", async () => {
    const toast = mockToast();
    const save = vi.fn(async () => {
      throw new Error("500");
    });
    const { input } = renderField({ save, toast });
    fireEvent.change(input, { target: { value: "65" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(input.value).toBe("67");
    expect(toast.failed).toHaveBeenCalledTimes(1);
  });

  it("Undo puts the previous value back into the field", async () => {
    const toast = mockToast();
    const { input, save } = renderField({ toast });
    fireEvent.change(input, { target: { value: "65" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    const undo = toast.saved.mock.calls[0][0] as () => void;
    await act(async () => {
      undo();
    });
    expect(save).toHaveBeenLastCalledWith("67");
    expect(input.value).toBe("67");
  });
});
