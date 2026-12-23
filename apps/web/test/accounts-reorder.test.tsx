import { useId } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AccountHolder, Portfolio } from "@portfolio/api-client";
import messages from "../messages/en.json";

const refresh = vi.fn();
const apiMock = {
  reorderAccountHolders: vi.fn(),
  reorderHolderPortfolios: vi.fn(),
  createAccountHolder: vi.fn(),
  createPortfolio: vi.fn(),
  updatePortfolio: vi.fn(),
};
// Every DndContext's props, so a test can finish a drag the way dnd-kit would (jsdom has no layout).
const contexts = vi.hoisted(() => ({
  props: new Map<string, { onDragEnd?: (e: never) => void }>(),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh }),
  usePathname: () => "/accounts",
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/api", () => ({ useApiClient: () => apiMock }));
vi.mock("@/components/ui/save-toast", () => ({
  useSaveToast: () => ({ saved: vi.fn(), failed: vi.fn(), done: vi.fn() }),
}));
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...orig,
    DndContext: (props: React.ComponentProps<typeof orig.DndContext>) => {
      contexts.props.set(useId(), props);
      return <orig.DndContext {...props} />;
    },
  };
});

import { buildAccountsModel } from "../src/lib/accounts/model";
import { AccountsPageView } from "../src/components/accounts/accounts-page-view";

const holder = (id: string, name: string): AccountHolder => ({
  id,
  userId: "u",
  name,
  type: "self",
  birthYear: null,
  taxAllowanceAnnual: null,
  capitalGainsTaxRate: null,
  churchTax: null,
  taxResidence: null,
  sortOrder: 0,
  createdAt: "2026-01-01T00:00:00Z",
});
const pf = (id: string, accountHolderId: string): Portfolio => ({
  id,
  userId: "u",
  name: `Depot ${id}`,
  baseCurrency: "EUR",
  accountHolderId,
  sortOrder: 0,
  portfolioType: "standard",
  birthYear: null,
  brokerage: null,
  accountHolder: null,
  accountNumber: null,
  iban: null,
  cashCounted: false,
  allowNegativeCash: false,
  documentRetention: false,
  taxAllowanceAnnual: null,
  cashInterestRatePct: null,
  country: "DE",
  cryptoTaxVenue: null,
  transactionCount: 0,
});

const holders = [holder("a", "Alice"), holder("b", "Bob")];
const model = buildAccountsModel({
  portfolios: [pf("1", "a"), pf("2", "a"), pf("3", "a"), pf("4", "b")],
  holders,
  values: new Map(),
  householdTotal: null,
  tr: null,
  ibkr: null,
});

function view() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AccountsPageView
        model={model}
        holders={holders}
        currency="EUR"
        fxMissingCurrencies={[]}
        origin={null}
      />
    </NextIntlClientProvider>,
  );
}
const enter = () => fireEvent.click(screen.getByRole("button", { name: "Reorder" }));
const holderNames = () =>
  screen
    .getAllByRole("link", { name: /^(Alice|Bob)/ })
    .map((a) => /Alice|Bob/.exec(a.textContent!)![0]);
const depotNames = () =>
  screen.getAllByRole("link", { name: /Depot \d/ }).map((a) => /Depot \d/.exec(a.textContent!)![0]);
/** Finishes a drag in every list, as dnd-kit would when the pointer is released. */
const dragEnd = (active: string, over: string | null) =>
  act(() => {
    for (const p of contexts.props.values())
      (p.onDragEnd as ((e: unknown) => void) | undefined)?.({
        active: { id: active },
        over: over && { id: over },
      });
  });

describe("Accounts reorder mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    contexts.props.clear();
    apiMock.reorderAccountHolders.mockResolvedValue(undefined);
    apiMock.reorderHolderPortfolios.mockResolvedValue(undefined);
  });

  it("shows no move buttons until Reorder, then named 44px buttons disabled at the ends", () => {
    view();
    expect(screen.queryByRole("button", { name: /^Move/ })).toBeNull();
    enter();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Move Alice up" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Move Alice down" }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(
      (screen.getByRole("button", { name: "Move Bob down" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Move Depot 1 up" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Move Depot 3 down" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByRole("button", { name: "Move Depot 2 up" }).className).toContain("size-hit");
    // Bob's only depot can go nowhere.
    expect(
      (screen.getByRole("button", { name: "Move Depot 4 up" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Move Depot 4 down" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("button", { name: /^Move/ })).toBeNull();
  });

  it("moves a holder optimistically, saves at once, announces and keeps focus", async () => {
    view();
    enter();
    fireEvent.click(screen.getByRole("button", { name: "Move Alice down" }));
    expect(holderNames()).toEqual(["Bob", "Alice"]);
    await waitFor(() => expect(apiMock.reorderAccountHolders).toHaveBeenCalledWith(["b", "a"]));
    expect(screen.getByText("Alice moved to position 2 of 2")).toBeTruthy();
    // Alice is now last: the used button is disabled, so focus goes to its twin.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move Alice up" })),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("moves a depot inside its holder only", async () => {
    view();
    enter();
    fireEvent.click(screen.getByRole("button", { name: "Move Depot 2 up" }));
    expect(depotNames()).toEqual(["Depot 2", "Depot 1", "Depot 3", "Depot 4"]);
    await waitFor(() =>
      expect(apiMock.reorderHolderPortfolios).toHaveBeenCalledWith("a", ["2", "1", "3"]),
    );
    expect(apiMock.reorderAccountHolders).not.toHaveBeenCalled();
  });

  it("puts the order back and says so when the save fails", async () => {
    apiMock.reorderHolderPortfolios.mockRejectedValueOnce(new Error("boom"));
    view();
    enter();
    fireEvent.click(screen.getByRole("button", { name: "Move Depot 1 down" }));
    expect(depotNames().slice(0, 3)).toEqual(["Depot 2", "Depot 1", "Depot 3"]);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Could not save the new order");
    expect(depotNames()).toEqual(["Depot 1", "Depot 2", "Depot 3", "Depot 4"]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("offers a drag handle per row, named for it, with touch-action off on the handle only", () => {
    view();
    enter();
    const handle = screen.getByRole("button", { name: "Drag to reorder Depot 2" });
    expect(handle.className).toContain("touch-none");
    expect(handle.className).toContain("pointer-coarse:inline-flex");
    expect(screen.getByRole("button", { name: "Drag to reorder Alice" })).toBeTruthy();
  });

  it("saves a drop once, and a drop outside the holder or on nothing changes nothing", async () => {
    view();
    enter();
    dragEnd("3", null);
    dragEnd("3", "4"); // another holder's depot
    dragEnd("3", "3"); // back where it was
    expect(apiMock.reorderHolderPortfolios).not.toHaveBeenCalled();
    expect(apiMock.reorderAccountHolders).not.toHaveBeenCalled();

    dragEnd("3", "1");
    await waitFor(() => expect(apiMock.reorderHolderPortfolios).toHaveBeenCalledTimes(1));
    expect(apiMock.reorderHolderPortfolios).toHaveBeenCalledWith("a", ["3", "1", "2"]);
    expect(depotNames()).toEqual(["Depot 3", "Depot 1", "Depot 2", "Depot 4"]);

    dragEnd("b", "a");
    await waitFor(() => expect(apiMock.reorderAccountHolders).toHaveBeenCalledTimes(1));
    expect(apiMock.reorderAccountHolders).toHaveBeenCalledWith(["b", "a"]);
  });
  it("rolls back to the server's order once, not to an in-between one, when queued moves fail", async () => {
    apiMock.reorderHolderPortfolios.mockRejectedValue(new Error("boom"));
    view();
    enter();
    fireEvent.click(screen.getByRole("button", { name: "Move Depot 1 down" }));
    fireEvent.click(screen.getByRole("button", { name: "Move Depot 1 down" }));
    expect(depotNames().slice(0, 3)).toEqual(["Depot 2", "Depot 3", "Depot 1"]);
    await screen.findByRole("alert");
    await waitFor(() => expect(apiMock.reorderHolderPortfolios).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(depotNames()).toEqual(["Depot 1", "Depot 2", "Depot 3", "Depot 4"]));
  });

  it("keeps the newest order when only an earlier queued move fails", async () => {
    apiMock.reorderHolderPortfolios.mockRejectedValueOnce(new Error("boom"));
    view();
    enter();
    fireEvent.click(screen.getByRole("button", { name: "Move Depot 1 down" }));
    fireEvent.click(screen.getByRole("button", { name: "Move Depot 1 down" }));
    await waitFor(() => expect(apiMock.reorderHolderPortfolios).toHaveBeenCalledTimes(2));
    expect(apiMock.reorderHolderPortfolios).toHaveBeenLastCalledWith("a", ["2", "3", "1"]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(depotNames().slice(0, 3)).toEqual(["Depot 2", "Depot 3", "Depot 1"]);
  });

  describe("pointer drag by the handle", () => {
    const rect = Element.prototype.getBoundingClientRect;
    beforeEach(() => {
      // jsdom has no layout: each depot row is a 100px band, row n at y = (n - 1) * 100.
      Element.prototype.getBoundingClientRect = function (this: Element) {
        const n = this.tagName === "LI" ? /Depot (\d)/.exec(this.textContent ?? "")?.[1] : null;
        const top = n ? (Number(n) - 1) * 100 : 0;
        const height = n ? 100 : 0;
        return {
          x: 0,
          y: top,
          top,
          left: 0,
          width: n ? 500 : 0,
          height,
          right: n ? 500 : 0,
          bottom: top + height,
          toJSON: () => ({}),
        } as DOMRect;
      };
    });
    afterEach(() => {
      Element.prototype.getBoundingClientRect = rect;
    });
    const pointer = { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0 };
    const drag = (to: number) => {
      const handle = screen.getByRole("button", { name: "Drag to reorder Depot 3" });
      fireEvent.pointerDown(handle, { ...pointer, clientX: 10, clientY: 250 });
      fireEvent.pointerMove(document, { ...pointer, clientX: 10, clientY: 240 });
      fireEvent.pointerMove(document, { ...pointer, clientX: 10, clientY: to });
      fireEvent.pointerUp(document, { ...pointer, clientX: 10, clientY: to });
    };

    it("saves the new order once on drop", async () => {
      view();
      enter();
      drag(50);
      await waitFor(() => expect(apiMock.reorderHolderPortfolios).toHaveBeenCalledTimes(1));
      expect(apiMock.reorderHolderPortfolios).toHaveBeenCalledWith("a", ["3", "1", "2"]);
      expect(apiMock.reorderAccountHolders).not.toHaveBeenCalled();
    });

    it("changes nothing when released outside the list", async () => {
      view();
      enter();
      drag(900);
      await new Promise((r) => setTimeout(r, 20));
      expect(apiMock.reorderHolderPortfolios).not.toHaveBeenCalled();
      expect(depotNames()).toEqual(["Depot 1", "Depot 2", "Depot 3", "Depot 4"]);
    });
  });
});
