import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

// The router stand-in: like Next, a `history.replaceState`/`pushState` re-renders whatever
// reads the search params, so a shallow `?sheet=` write reaches the open Accounts page.
const urlListeners = new Set<() => void>();
const notify = () => urlListeners.forEach((cb) => cb());
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    const search = useSyncExternalStore(
      (cb) => {
        urlListeners.add(cb);
        return () => urlListeners.delete(cb);
      },
      () => window.location.search,
    );
    return new URLSearchParams(search);
  },
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/accounts",
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/assistant/assistant-provider", () => ({
  useAssistant: () => ({ available: false, status: null, isOpen: false, open: vi.fn() }),
}));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ listPortfolios: vi.fn(async () => []) }),
}));
vi.mock("@/components/ui/save-toast", () => ({
  useSaveToast: () => ({ saved: vi.fn(), failed: vi.fn(), done: vi.fn() }),
}));

import { ShellAddProvider, useOpenShellAdd } from "@/components/shell-add";
import { AddTransactionMenu } from "@/components/add-transaction-menu";
import { AccountsPageView } from "@/components/accounts/accounts-page-view";
import { buildAccountsModel } from "@/lib/accounts/model";

const T = messages.AddFlow;

function BottomBarAdd() {
  const open = useOpenShellAdd();
  return (
    <button type="button" onClick={(e) => open(e.currentTarget)}>
      bottom-add
    </button>
  );
}

function renderAccountsWithShell(hasPortfolios: boolean) {
  const model = buildAccountsModel({
    holders: [],
    portfolios: [],
    values: new Map(),
    householdTotal: null,
    tr: null,
    ibkr: null,
  });
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShellAddProvider>
        <AddTransactionMenu autoOpenFromParams hasPortfolios={hasPortfolios} />
        <BottomBarAdd />
        <AccountsPageView
          model={model}
          holders={[]}
          currency="EUR"
          fxMissingCurrencies={[]}
          origin={null}
        />
      </ShellAddProvider>
    </NextIntlClientProvider>,
  );
}

function mockViewport(wide: boolean) {
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: wide,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

const realReplace = window.history.replaceState.bind(window.history);
const realPush = window.history.pushState.bind(window.history);

beforeEach(() => {
  realReplace(null, "", "/en/accounts");
  window.history.replaceState = (...args: Parameters<History["replaceState"]>) => {
    realReplace(...args);
    queueMicrotask(notify);
  };
  window.history.pushState = (...args: Parameters<History["pushState"]>) => {
    realPush(...args);
    queueMicrotask(notify);
  };
});

afterEach(() => {
  window.history.replaceState = realReplace;
  window.history.pushState = realPush;
  mockViewport(false);
});

describe("the + menu's New depot on an already open Accounts page", () => {
  it.each([
    ["from the anchored menu (no depot yet)", true, false, T.menu.newDepot],
    ["from the phone sheet (no depot yet)", false, false, T.menu.newDepot],
    ["New depot or person, from the anchored menu", true, true, T.menu.accounts],
    ["New depot or person, from the phone sheet", false, true, T.menu.accounts],
  ])("%s opens the depot sheet in place", async (_label, wide, hasPortfolios, row) => {
    mockViewport(wide);
    renderAccountsWithShell(hasPortfolios);
    const lengthBefore = window.history.length;
    expect(screen.queryByRole("dialog", { name: "Add depot" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "bottom-add" }));
    const link = await screen.findByRole("menuitem", { name: new RegExp(row) });
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      link.dispatchEvent(click);
    });
    // No navigation: the page stays, and the sheet opens through its own `?sheet=`.
    expect(click.defaultPrevented).toBe(true);
    if (!wide) {
      // The phone sheet's close goes Back first (jsdom does not run it): the write follows.
      await act(async () => {
        await new Promise((r) => setTimeout(r, 450));
      });
    }
    expect(await screen.findByRole("dialog", { name: "Add depot" })).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("sheet")).toBe("add-depot");
    expect(screen.queryByRole("menu")).toBeNull();
    // Only the Add depot dialog's own back-to-close entry, as when it opens from the page.
    expect(window.history.length - lengthBefore).toBeLessThanOrEqual(2);
  });
});
