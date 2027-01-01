import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import messages from "../messages/en.json";

// A search-params store that follows the real history, as Next's patched history does.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
vi.mock("next/navigation", async (importOriginal) => {
  const React = await import("react");
  return {
    ...(await importOriginal<typeof import("next/navigation")>()),
    usePathname: () => window.location.pathname,
    useSearchParams: () => {
      const search = React.useSyncExternalStore(
        (cb: () => void) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        () => window.location.search,
      );
      return new URLSearchParams(search);
    },
  };
});

import {
  ReportDetailLink,
  ReportDetailOverlay,
  hrefWithParam,
  refreshFromDetail,
} from "../src/components/reports/frame/report-detail";
import { resetShallowUrlHealForTests } from "../src/lib/url-state";

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

beforeEach(() => {
  resetShallowUrlHealForTests();
  realReplace(null, "", "/en/trades?scope=all");
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
  // jsdom's back() is async and fires popstate; follow it.
  window.addEventListener("popstate", notify);
});
afterEach(() => {
  resetShallowUrlHealForTests();
  vi.restoreAllMocks();
  window.removeEventListener("popstate", notify);
});

const ROWS: Record<string, string> = { a: "Alpha", b: "Beta" };

function Page() {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      <ReportDetailLink param="trade" value="a">
        Open alpha
      </ReportDetailLink>
      <ReportDetailOverlay
        param="trade"
        title={(id) => ROWS[id] ?? ""}
        description={() => "A trade"}
        footer={() => <button type="button">Open in Activity</button>}
      >
        {(id) => (ROWS[id] ? <p>Detail of {ROWS[id]}</p> : null)}
      </ReportDetailOverlay>
    </NextIntlClientProvider>
  );
}

describe("hrefWithParam", () => {
  it("sets and removes one param and keeps the rest", () => {
    expect(hrefWithParam("/en/trades", "?scope=all", "trade", "x")).toBe(
      "/en/trades?scope=all&trade=x",
    );
    expect(hrefWithParam("/en/trades", "scope=all&trade=x", "trade", null)).toBe(
      "/en/trades?scope=all",
    );
    expect(hrefWithParam("/en/trades", "trade=x", "trade", null)).toBe("/en/trades");
  });
});

describe("ReportDetailOverlay", () => {
  it("opens from a link with one history entry, and × goes back over it", async () => {
    const before = window.history.length;
    render(<Page />);
    const link = screen.getByRole("link", { name: "Open alpha" });
    expect(link.getAttribute("href")).toBe("/en/trades?scope=all&trade=a");

    fireEvent.click(link);
    expect(window.location.search).toBe("?scope=all&trade=a");
    expect(window.history.length).toBe(before + 1);
    const dialog = await screen.findByRole("dialog", { name: "Alpha" });
    expect(dialog.getAttribute("data-report-detail")).toBe("trade");
    expect(screen.getByText("Detail of Alpha")).toBeTruthy();
    expect(screen.getByText("A trade")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open in Activity" })).toBeTruthy();

    const back = vi.spyOn(window.history, "back");
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(back).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(window.location.search).toBe("?scope=all"));
    await waitFor(() => expect(screen.queryByText("Detail of Alpha")).toBeNull());
  });

  it("opens on a deep link and closes in place, without going back", async () => {
    realReplace(null, "", "/en/trades?trade=b");
    const back = vi.spyOn(window.history, "back");
    render(<Page />);
    expect(await screen.findByRole("dialog", { name: "Beta" })).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(back).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
    expect(window.history.replaceState).toHaveBeenCalledWith({}, "", "/en/trades");
    await waitFor(() => expect(screen.queryByText("Detail of Beta")).toBeNull());
  });

  // The save toast is mounted outside the panel, but its Undo acts on what the panel shows (the
  // Gold plan's skipped installment): pressing it must not close the panel. A press anywhere
  // else outside still does.
  it("stays open when the save toast is pressed, and closes on any other outside press", async () => {
    realReplace(null, "", "/en/trades?trade=b");
    render(
      <>
        <Page />
        <div data-slot="save-toast">
          <button type="button">Undo</button>
        </div>
        <button type="button">Elsewhere</button>
      </>,
    );
    expect(await screen.findByRole("dialog", { name: "Beta" })).toBeTruthy();
    // Radix starts listening for outside presses a tick after the panel mounts.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    // A press: Radix defers an outside dismissal from the pointerdown to its click.
    const press = async (el: HTMLElement) => {
      fireEvent.pointerDown(el);
      fireEvent.focus(el);
      fireEvent.click(el);
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    };
    await press(screen.getByText("Undo"));
    expect(window.location.search).toBe("?trade=b");
    expect(screen.getByText("Detail of Beta")).toBeTruthy();

    await press(screen.getByText("Elsewhere"));
    expect(window.location.search).toBe("");
  });

  it("stays closed for an id the page does not know", () => {
    realReplace(null, "", "/en/trades?trade=zzz");
    render(<Page />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves a modified click to the browser", () => {
    render(<Page />);
    const push = window.history.pushState as unknown as ReturnType<typeof vi.fn>;
    const event = fireEvent.click(screen.getByRole("link", { name: "Open alpha" }), {
      metaKey: true,
    });
    expect(event).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it("closes when Back leaves the entry", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("link", { name: "Open alpha" }));
    await screen.findByRole("dialog", { name: "Alpha" });
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 20));
    });
    await waitFor(() => expect(screen.queryByText("Detail of Alpha")).toBeNull());
    expect(window.location.search).toBe("?scope=all");
  });
});

describe("ReportDetailOverlay edge cases", () => {
  it("stays closed when children render a falsy value", () => {
    realReplace(null, "", "/en/trades?trade=a");
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReportDetailOverlay param="trade" title={() => "T"}>
          {() => false}
        </ReportDetailOverlay>
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps each param's own entry: closing one detail does not go back over another's", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReportDetailLink param="trade" value="a">
          Open trade
        </ReportDetailLink>
        <ReportDetailOverlay param="pay" title={() => "Payment"}>
          {(id) => <p>Payment {id}</p>}
        </ReportDetailOverlay>
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Open trade" }));
    expect(window.location.search).toBe("?scope=all&trade=a");
    // A payment detail arrives without an entry of its own (e.g. written by another view).
    act(() => {
      window.history.replaceState(null, "", "/en/trades?scope=all&trade=a&pay=p1");
    });
    await screen.findByRole("dialog", { name: "Payment" });
    const back = vi.spyOn(window.history, "back");
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(back).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?scope=all&trade=a");
  });
});

describe("refreshFromDetail (#1859)", () => {
  const popped = () => act(() => void window.dispatchEvent(new PopStateEvent("popstate")));

  it("refreshes once on an entry the frame did not push", () => {
    const router = { refresh: vi.fn() };
    refreshFromDetail(router);
    popped();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes again, once, when a pushed detail entry is left", async () => {
    const router = { refresh: vi.fn() };
    render(<Page />);
    fireEvent.click(screen.getByRole("link", { name: "Open alpha" }));
    // Two saves in one detail still heal once.
    refreshFromDetail(router);
    refreshFromDetail(router);
    expect(router.refresh).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(3));
    popped();
    expect(router.refresh).toHaveBeenCalledTimes(3);
  });

  it("still refreshes again when the save closes the detail before it refreshes", async () => {
    const router = { refresh: vi.fn() };
    render(<Page />);
    fireEvent.click(screen.getByRole("link", { name: "Open alpha" }));
    // Payment delete and gold payoff: close first, then refresh, before Back has landed.
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(window.location.search).toContain("trade=a");
    refreshFromDetail(router);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(2));
    expect(window.location.search).not.toContain("trade=a");
    popped();
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });
});
