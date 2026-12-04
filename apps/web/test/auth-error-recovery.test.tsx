import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

// The ?error code Auth.js puts on the callback-error redirect; mutate per test.
const search = { value: "" };

const { signInMock } = vi.hoisted(() => ({ signInMock: vi.fn() }));
vi.mock("next-auth/react", () => ({ signIn: signInMock }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
}));

import { AuthErrorRecovery } from "../src/components/auth-error-recovery";

function renderRecovery() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AuthErrorRecovery />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  signInMock.mockReset();
  sessionStorage.clear();
  search.value = "";
});

describe("AuthErrorRecovery", () => {
  it("auto-restarts a fresh sign-in for a recoverable callback error", () => {
    search.value = "error=Configuration";
    renderRecovery();

    expect(signInMock).toHaveBeenCalledWith("authentik", {
      callbackUrl: "/holdings",
    });
    expect(screen.getByText(messages.AuthError.retrying)).toBeTruthy();
  });

  it("stops looping and shows a manual retry when a retry just failed", () => {
    // A retry fired moments ago → landing back here means the code exchange is really
    // failing, not just a stale code. Don't bounce again.
    sessionStorage.setItem("auth-callback-retry-at", String(Date.now()));
    search.value = "error=Configuration";
    renderRecovery();

    expect(signInMock).not.toHaveBeenCalled();
    expect(screen.getByText(messages.AuthError.title)).toBeTruthy();
  });

  it("does not auto-retry when the user cancelled consent (AccessDenied)", () => {
    search.value = "error=AccessDenied";
    renderRecovery();

    expect(signInMock).not.toHaveBeenCalled();
    expect(screen.getByText(messages.AuthError.deniedTitle)).toBeTruthy();
  });

  it("retries and clears the loop guard when the manual button is clicked", () => {
    sessionStorage.setItem("auth-callback-retry-at", String(Date.now()));
    search.value = "error=AccessDenied";
    renderRecovery();

    fireEvent.click(screen.getByRole("button", { name: messages.AuthError.retry }));

    expect(signInMock).toHaveBeenCalledWith("authentik", {
      callbackUrl: "/holdings",
    });
    expect(sessionStorage.getItem("auth-callback-retry-at")).toBeNull();
  });
});

// #1400: the server cannot read sessionStorage, so the hydrating render must match the server
// render; the browser's retry decision follows after hydration.
describe("AuthErrorRecovery hydration", () => {
  const tree = () => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <AuthErrorRecovery />
    </NextIntlClientProvider>
  );

  async function hydrate() {
    const container = document.createElement("div");
    // The server has no sessionStorage: render the server HTML with it hidden.
    const storage = window.sessionStorage;
    Object.defineProperty(window, "sessionStorage", { value: undefined, configurable: true });
    try {
      container.innerHTML = renderToString(tree());
    } finally {
      // Restore even when the render throws, or the next test fails on a missing storage.
      Object.defineProperty(window, "sessionStorage", { value: storage, configurable: true });
    }
    document.body.appendChild(container);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverable: unknown[] = [];
    await act(async () => {
      hydrateRoot(container, tree(), { onRecoverableError: (e) => recoverable.push(e) });
    });
    const logged = errors.mock.calls.map((c) => String(c[0]));
    errors.mockRestore();
    return { container, recoverable, logged };
  }

  it("hydrates without a mismatch after a retry inside the window, then shows Try again", async () => {
    sessionStorage.setItem("auth-callback-retry-at", String(Date.now()));
    search.value = "error=Configuration";
    const { container, recoverable, logged } = await hydrate();

    expect(recoverable).toEqual([]);
    expect(logged.some((m) => /hydrat/i.test(m))).toBe(false);
    expect(signInMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain(messages.AuthError.title);
    container.remove();
  });

  it("hydrates without a mismatch on a first visit and retries exactly once", async () => {
    search.value = "error=Configuration";
    const { container, recoverable, logged } = await hydrate();

    expect(recoverable).toEqual([]);
    expect(logged.some((m) => /hydrat/i.test(m))).toBe(false);
    expect(signInMock).toHaveBeenCalledTimes(1);
    // The retry's own sessionStorage write must not flip the view to the manual state.
    expect(container.textContent).toContain(messages.AuthError.retrying);
    container.remove();
  });
});
