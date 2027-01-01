import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { useSheetFooterChrome } from "@/components/ui/sheet";
import { ShellAddProvider, useOpenShellAdd, useOpenShellFlow } from "@/components/shell-add";
import { PortfolioPicker } from "@/components/portfolio-picker";

const T = messages.AddFlow;

// The assistant entry points: availability and `open` are controlled per test.
const assistantMock = vi.hoisted(() => ({
  available: false,
  status: null as { attachments?: { enabled: boolean } } | null,
  open: vi.fn(),
}));
vi.mock("@/components/assistant/assistant-provider", () => ({
  useAssistant: () => ({
    available: assistantMock.available,
    status: assistantMock.status,
    isOpen: false,
    open: assistantMock.open,
    close: () => {},
  }),
}));

// The URL is the view state: the search params are read from the real (jsdom) location, so a
// `history.replaceState` from the component shows up on the next render, as with Next's router.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const suppressNextHistoryBack = vi.hoisted(() => vi.fn());
vi.mock("@/lib/back-to-close-stack", async (orig) => ({
  ...(await orig<typeof import("@/lib/back-to-close-stack")>()),
  suppressNextHistoryBack,
}));

type P = { id: string; name: string; brokerage: string | null; accountHolder: string | null };
const listPortfolios = vi.fn(async () => [] as P[]);
const getInstrument = vi.fn();
const getSummary = vi.fn();
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ listPortfolios, getInstrument, getSummary }),
}));

// Stub the heavy flows: the tests assert which body the overlay mounts and with what.
vi.mock("@/components/import-flow-client", () => ({
  ImportFlowClient: ({
    portfolios,
    defaultPortfolioId,
    shared,
    onBusyChange,
  }: {
    portfolios: P[];
    defaultPortfolioId: string;
    shared?: boolean;
    onBusyChange?: (busy: boolean) => void;
  }) => (
    <div data-testid="import-flow" data-shared={String(!!shared)}>
      <PortfolioPicker
        portfolios={portfolios}
        value={defaultPortfolioId}
        onChange={() => {}}
        ariaLabel="Import into"
      />
      {/* Stands in for a file being read. */}
      <button type="button" onClick={() => onBusyChange?.(true)}>
        start-reading
      </button>
    </div>
  ),
}));
const lastEntryTabsProps = { current: null as Record<string, unknown> | null };
vi.mock("@/components/new-entry-tabs", () => ({
  NewEntryTabs: (props: Record<string, unknown>) => {
    lastEntryTabsProps.current = props;
    return (
      <div data-testid="entry-tabs">
        <ChromeProbe />
      </div>
    );
  },
}));

const lastEventProps = { current: null as Record<string, unknown> | null };
vi.mock("@/components/record-corporate-action/event-flow", () => ({
  EventFlow: (props: Record<string, unknown>) => {
    lastEventProps.current = props;
    return <div data-testid="event-flow" />;
  },
}));

function ChromeProbe() {
  return <span data-testid="chrome-probe">{useSheetFooterChrome() ? "styled" : "bare"}</span>;
}

import { AddTransactionMenu } from "../src/components/add-transaction-menu";

function BottomBarAdd() {
  const open = useOpenShellAdd();
  return (
    <button type="button" onClick={(e) => open(e.currentTarget)}>
      bottom-add
    </button>
  );
}

function renderShell(props: { hasPortfolios?: boolean; isAdmin?: boolean } = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ShellAddProvider>
        <AddTransactionMenu autoOpenFromParams {...props} />
        {/* /transactions and /holdings render their own Add button. */}
        <AddTransactionMenu />
        <BottomBarAdd />
      </ShellAddProvider>
    </NextIntlClientProvider>,
  );
}

/** Every media query matches `wide` (from `tab:`) or none does (a phone). */
function mockViewport(wide: boolean) {
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: wide,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

const plus = () =>
  screen
    .getAllByRole("button", { name: messages.Manage.addTransaction })
    .find((b) => b.className.includes("tab:inline-flex"))!;
const pageAdd = () =>
  screen
    .getAllByRole("button", { name: messages.Manage.addTransaction })
    .find((b) => !b.className.includes("tab:inline-flex"))!;
const search = () => new URLSearchParams(window.location.search);
const MAIN: P = { id: "p1", name: "Main depot", brokerage: null, accountHolder: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/en/transactions");
  listPortfolios.mockReset();
  listPortfolios.mockResolvedValue([MAIN]);
  getInstrument.mockReset();
  getSummary.mockReset();
  lastEntryTabsProps.current = null;
  assistantMock.available = false;
  assistantMock.status = null;
  assistantMock.open.mockClear();
  suppressNextHistoryBack.mockClear();
  mockViewport(true);
});

afterEach(() => {
  mockViewport(false);
  document.cookie = "pf=; path=/; max-age=0";
});

describe("the + menu (from tab:)", () => {
  it("renders the shell's add as a round plus that opens a menu", () => {
    renderShell();
    const add = plus();
    expect(add.className).toContain("size-hit");
    expect(add.textContent).toBe("");
    expect(add).toHaveAttribute("aria-haspopup", "menu");
    expect(add).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(add);
    const menu = screen.getByRole("menu", { name: T.menu.label });
    expect(add).toHaveAttribute("aria-expanded", "true");
    const rows = screen.getAllByRole("menuitem").map((r) => r.textContent);
    expect(rows).toEqual([
      expect.stringContaining(T.menu.import),
      expect.stringContaining(T.menu.manual),
      expect.stringContaining(T.menu.event),
      expect.stringContaining(T.menu.accounts),
    ]);
    // No creation forms in the menu any more: one quiet link to Accounts.
    expect(menu).not.toHaveTextContent(/(Add|Create) portfolio|Account holder/);
    expect(screen.getByRole("menuitem", { name: new RegExp(T.menu.accounts) })).toHaveAttribute(
      "href",
      "/accounts",
    );
    // Nothing opened yet, and no dialog.
    expect(screen.queryByRole("dialog")).toBeNull();
    // The popover portals to <body>, so it is a named landmark of its own.
    expect(screen.getByRole("region", { name: T.menu.label })).toContainElement(menu);
  });

  it("moves with the arrow keys and chooses with a letter", async () => {
    renderShell();
    fireEvent.click(plus());
    const menu = screen.getByRole("menu");
    const [first, second] = screen.getAllByRole("menuitem");
    first!.focus();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(second).toHaveFocus();
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(screen.getAllByRole("menuitem").at(-1)).toHaveFocus();
    fireEvent.keyDown(menu, { key: "Home" });
    expect(first).toHaveFocus();
    // A modified key is the browser's, not a choice.
    fireEvent.keyDown(menu, { key: "a", ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(menu, { key: "a" });
    expect(await screen.findByRole("dialog", { name: T.title.manual })).toBeInTheDocument();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("Escape closes the menu and returns focus to +", async () => {
    renderShell();
    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(plus()).toHaveFocus());
  });

  it("opens Import with I and Event from its quiet row", async () => {
    renderShell();
    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "i" });
    expect(await screen.findByRole("dialog", { name: T.title.import })).toBeInTheDocument();
    expect(await screen.findByTestId("import-flow")).toBeInTheDocument();
    expect(search().get("add")).toBe("import");
  });

  it("anchors to a page's own Add button (a thin trigger)", () => {
    renderShell();
    const local = pageAdd();
    expect(local).toHaveAttribute("aria-haspopup", "menu");
    fireEvent.click(local);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    // The top bar's + is not the one expanded.
    expect(plus()).toHaveAttribute("aria-expanded", "false");
  });

  it("a page's Add button without the shell does nothing", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionMenu />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: messages.Manage.addTransaction }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("without a depot offers New depot instead of the three intents", () => {
    renderShell({ hasPortfolios: false });
    fireEvent.click(plus());
    expect(screen.getByRole("menu")).toHaveTextContent(T.menu.noDepot);
    const rows = screen.getAllByRole("menuitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(T.menu.newDepot);
    expect(rows[0]).toHaveAttribute("href", "/accounts?sheet=add-depot");
    expect(listPortfolios).not.toHaveBeenCalled();
  });
});

describe("no depot yet", () => {
  it.each(["add=manual", "entry=transaction", "import=1"])(
    "?%s shows the menu's New depot, not an empty form",
    async (query) => {
      window.history.replaceState(null, "", `/en/holdings?${query}`);
      renderShell({ hasPortfolios: false });
      expect(await screen.findByRole("menu")).toHaveTextContent(T.menu.noDepot);
      expect(screen.queryByRole("dialog", { name: T.title.manual })).toBeNull();
      expect(screen.queryByRole("dialog", { name: T.title.import })).toBeNull();
    },
  );

  it("does the same on a phone, in the sheet", async () => {
    mockViewport(false);
    window.history.replaceState(null, "", "/en/holdings?add=manual");
    renderShell({ hasPortfolios: false });
    const sheet = await screen.findByRole("dialog", { name: T.menu.label });
    expect(sheet).toHaveTextContent(T.menu.noDepot);
  });
});

describe("the phone sheet", () => {
  beforeEach(() => mockViewport(false));

  it("rises from the bottom bar's + and turns into the overlay", async () => {
    renderShell();
    const bottom = screen.getByRole("button", { name: "bottom-add" });
    fireEvent.click(bottom);
    const sheet = screen.getByRole("dialog", { name: T.menu.label });
    expect(sheet).toContainElement(screen.getByRole("menu"));
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(T.menu.manual) }));
    expect(await screen.findByRole("dialog", { name: T.title.manual })).toBeInTheDocument();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(search().get("add")).toBe("manual");
  });

  it("a page's Add button also gets the sheet on a phone", () => {
    renderShell();
    fireEvent.click(pageAdd());
    expect(screen.getByRole("dialog", { name: T.menu.label })).toBeInTheDocument();
  });

  it("a link row keeps the sheet's history entry for the navigation", () => {
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: "bottom-add" }));
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(T.menu.accounts) }));
    expect(suppressNextHistoryBack).toHaveBeenCalledTimes(1);
  });
});

describe("the overlay", () => {
  async function openManual() {
    renderShell();
    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "a" });
    await screen.findByTestId("entry-tabs");
  }

  it("mounts today's transaction form, one column, with a styled footer", async () => {
    await openManual();
    expect(lastEntryTabsProps.current).toMatchObject({
      value: "transaction",
      visibleTabs: ["transaction"],
      hideTabList: true,
      stickyFooter: true,
      initialPortfolioId: "p1",
    });
    expect(screen.getByTestId("chrome-probe")).toHaveTextContent("styled");
    expect(screen.getByRole("dialog")).toHaveTextContent(T.line.manual);
  });

  it("switches flows with the pills and keeps ?add= in step", async () => {
    await openManual();
    expect(search().get("add")).toBe("manual");
    fireEvent.click(screen.getByRole("radio", { name: T.pill.event }));
    expect(await screen.findByRole("dialog", { name: T.title.event })).toBeInTheDocument();
    expect(await screen.findByTestId("event-flow")).toBeInTheDocument();
    expect(lastEventProps.current).toMatchObject({ defaultPortfolioId: "p1", isAdmin: false });
    expect(search().get("add")).toBe("event");
    fireEvent.click(screen.getByRole("radio", { name: T.pill.import }));
    expect(await screen.findByTestId("import-flow")).toBeInTheDocument();
    expect(search().get("add")).toBe("import");
  });

  it("closes from × and from Cancel, dropping ?add= and returning focus to +", async () => {
    await openManual();
    fireEvent.click(screen.getByRole("button", { name: messages.A11y.close }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(search().has("add")).toBe(false);
    await waitFor(() => expect(plus()).toHaveFocus());

    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "a" });
    await screen.findByTestId("entry-tabs");
    fireEvent.click(screen.getByRole("button", { name: T.cancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("drops the assistant's ?draft= with the flow it belongs to (switch or close)", async () => {
    await openManual();
    window.history.replaceState(null, "", `${window.location.pathname}?add=manual&draft=imp-1`);
    fireEvent.click(screen.getByRole("radio", { name: T.pill.event }));
    expect(await screen.findByRole("dialog", { name: T.title.event })).toBeInTheDocument();
    expect(search().has("draft")).toBe(false);

    window.history.replaceState(null, "", `${window.location.pathname}?add=event&draft=imp-1`);
    fireEvent.click(screen.getByRole("button", { name: messages.A11y.close }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(search().has("draft")).toBe(false);
  });

  it("Escape closes By hand but not an import in progress", async () => {
    await openManual();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "i" });
    await screen.findByTestId("import-flow");
    fireEvent.click(screen.getByRole("button", { name: "start-reading" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.getByRole("dialog", { name: T.title.import })).toBeInTheDocument();
  });

  it("Escape closes Import while nothing is being read", async () => {
    renderShell();
    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "i" });
    await screen.findByTestId("import-flow");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(search().has("add")).toBe(false);
  });
});

describe("refreshing the Add depot list", () => {
  const second = { ...MAIN, id: "p2", name: "Second depot" };
  const third = { ...MAIN, id: "p3", name: "New depot" };

  function openImport() {
    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "i" });
  }

  async function closeImport() {
    fireEvent.click(screen.getByRole("button", { name: messages.A11y.close }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }

  async function expectChoices(names: string[]) {
    const picker = await screen.findByRole("button", { name: "Import into" });
    fireEvent.keyDown(picker, { key: "Enter" });
    const menu = screen.getByRole("menu");
    const options = within(menu).getAllByRole("menuitem");
    expect(options.map((option) => option.textContent)).toEqual(names);
    fireEvent.keyDown(menu, { key: "Escape" });
  }

  it("offers a newly created depot when reopening Import", async () => {
    listPortfolios.mockResolvedValue([MAIN, second]);
    renderShell();
    openImport();
    await expectChoices([MAIN.name, second.name]);
    await closeImport();

    listPortfolios.mockResolvedValue([MAIN, second, third]);
    openImport();
    await act(async () => {});
    expect(listPortfolios).toHaveBeenCalledTimes(2);
    await expectChoices([MAIN.name, second.name, third.name]);
  });

  it("keeps the previous choices while a refresh is pending and after it fails", async () => {
    listPortfolios.mockResolvedValue([MAIN, second]);
    renderShell();
    openImport();
    await expectChoices([MAIN.name, second.name]);
    await closeImport();

    const refresh = deferred<P[]>();
    listPortfolios.mockReturnValue(refresh.promise);
    openImport();
    expect(listPortfolios).toHaveBeenCalledTimes(2);
    await expectChoices([MAIN.name, second.name]);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      await act(async () => {
        refresh.reject(new Error("offline"));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.removeListener("unhandledRejection", unhandled);
    }
    await expectChoices([MAIN.name, second.name]);
  });

  it("keeps the reopened flow's renamed depots and default when the older opening finishes last", async () => {
    const oldList = deferred<P[]>();
    document.cookie = "pf=p1; path=/";
    listPortfolios
      .mockReturnValueOnce(oldList.promise)
      .mockResolvedValue([{ ...second, name: "Renamed depot" }, third]);
    renderShell();
    openImport();
    await closeImport();
    openImport();

    const picker = await screen.findByRole("button", { name: "Import into" });
    expect(picker).toHaveTextContent("Renamed depot");
    await act(async () => oldList.resolve([MAIN, second]));
    await expectChoices(["Renamed depot", third.name]);
    expect(picker).toHaveTextContent("Renamed depot");
  });
});

describe("URL entry points (shell instance only)", () => {
  it.each([
    ["add=manual", T.title.manual],
    ["add=import", T.title.import],
    ["add=event", T.title.event],
  ])("opens ?%s on arrival", async (query, title) => {
    window.history.replaceState(null, "", `/en/holdings?scope=all&${query}`);
    renderShell();
    expect(await screen.findByRole("dialog", { name: title })).toBeInTheDocument();
    expect(search().get("scope")).toBe("all");
  });

  it("ignores an unknown ?add=", async () => {
    window.history.replaceState(null, "", "/en/holdings?add=bogus");
    renderShell();
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(search().has("add")).toBe(false);
  });

  it("opens Import on ?import=1 and drops the flag", async () => {
    window.history.replaceState(null, "", "/en/transactions?import=1");
    renderShell();
    expect(await screen.findByRole("dialog", { name: T.title.import })).toBeInTheDocument();
    expect(search().has("import")).toBe(false);
  });

  it("opens Import on ?shared=1, hands the share over and drops the flag", async () => {
    window.history.replaceState(null, "", "/en/transactions?scope=all&shared=1");
    renderShell();
    expect(await screen.findByRole("dialog", { name: T.title.import })).toBeInTheDocument();
    expect(await screen.findByTestId("import-flow")).toHaveAttribute("data-shared", "true");
    // Off the arrival entry too, so neither Back nor a reload replays the share.
    expect(search().has("shared")).toBe(false);
    expect(search().get("scope")).toBe("all");
  });

  it("drops ?add= when Forward lands on an entry whose overlay Back closed", async () => {
    renderShell();
    await act(async () => {});
    window.history.replaceState(null, "", "/en/holdings?add=manual");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(search().has("add")).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["transaction", T.title.manual],
    ["import", T.title.import],
    ["corporate-action", T.title.event],
    ["merger", T.title.event],
    ["bogus", T.title.manual],
  ])("maps ?entry=%s and drops it, keeping ?scope=", async (entry, title) => {
    window.history.replaceState(null, "", `/en/holdings?scope=all&entry=${entry}`);
    renderShell();
    expect(await screen.findByRole("dialog", { name: title })).toBeInTheDocument();
    expect(search().has("entry")).toBe(false);
    expect(search().get("scope")).toBe("all");
  });

  it("only the shell instance reacts to the URL", async () => {
    window.history.replaceState(null, "", "/en/holdings?entry=merger");
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionMenu />
      </NextIntlClientProvider>,
    );
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(search().get("entry")).toBe("merger");
  });

  describe("?harvestInstrument=", () => {
    const NVDA = {
      id: "i1",
      symbol: "NVDA",
      name: "NVIDIA Corp",
      assetClass: "equity",
      unit: "shares",
      currency: "USD",
    };

    it("prefills a Sell from the holding's exact quantity in the selected depot", async () => {
      getInstrument.mockResolvedValue(NVDA);
      getSummary.mockResolvedValue({
        holdings: [
          {
            instrumentId: "i1",
            quantity: "5",
            lots: [
              { acqDate: "2024-01-01", qty: "2", unitCost: "10", cost: "20" },
              { acqDate: "2024-06-01", qty: "3", unitCost: "12", cost: "36" },
            ],
          },
        ],
      });
      window.history.replaceState(null, "", "/en/tax?harvestInstrument=i1");
      renderShell();
      await screen.findByTestId("entry-tabs");
      expect(getSummary).toHaveBeenCalledWith("p1");
      expect(lastEntryTabsProps.current).toMatchObject({
        value: "transaction",
        initialTransaction: { type: "sell", instrumentId: "i1", currency: "USD", quantity: "5" },
      });
      expect(search().has("harvestInstrument")).toBe(false);
    });

    it("opens the Sell on harvestDepot with its exact fractional quantity and strips both params", async () => {
      const second = { ...MAIN, id: "p2", name: "Second depot" };
      listPortfolios.mockResolvedValue([MAIN, second]);
      getInstrument.mockResolvedValue(NVDA);
      getSummary.mockResolvedValue({
        holdings: [
          {
            instrumentId: "i1",
            quantity: "5.7708",
            lots: [
              { acqDate: "2024-01-01", qty: "0.3521", unitCost: "10", cost: "3.521" },
              { acqDate: "2024-02-01", qty: "1.2847", unitCost: "10", cost: "12.847" },
              { acqDate: "2024-03-01", qty: "0.9103", unitCost: "10", cost: "9.103" },
              { acqDate: "2024-04-01", qty: "2.0041", unitCost: "10", cost: "20.041" },
              { acqDate: "2024-05-01", qty: "0.4477", unitCost: "10", cost: "4.477" },
              { acqDate: "2024-06-01", qty: "0.7719", unitCost: "10", cost: "7.719" },
            ],
          },
        ],
      });
      window.history.replaceState(null, "", "/en/tax?harvestInstrument=i1&harvestDepot=p2");
      renderShell();
      await screen.findByTestId("entry-tabs");
      expect(getSummary).toHaveBeenCalledWith("p2");
      expect(lastEntryTabsProps.current).toMatchObject({
        initialPortfolioId: "p2",
        initialPortfolioFromScope: false,
        initialTransaction: {
          type: "sell",
          instrumentId: "i1",
          currency: "USD",
          quantity: "5.7708",
        },
      });
      expect(search().has("harvestInstrument")).toBe(false);
      expect(search().has("harvestDepot")).toBe(false);
    });

    it("falls back to the default depot when harvestDepot is unknown", async () => {
      document.cookie = "pf=p2; path=/";
      const second = { ...MAIN, id: "p2", name: "Second depot" };
      listPortfolios.mockResolvedValue([MAIN, second]);
      getInstrument.mockResolvedValue(NVDA);
      getSummary.mockResolvedValue({ holdings: [] });
      window.history.replaceState(null, "", "/en/tax?harvestInstrument=i1&harvestDepot=ghost");
      renderShell();
      await screen.findByTestId("entry-tabs");
      expect(getSummary).toHaveBeenCalledWith("p2");
      expect(lastEntryTabsProps.current).toMatchObject({
        initialPortfolioId: "p2",
        initialPortfolioFromScope: true,
      });
      expect(search().has("harvestDepot")).toBe(false);
    });

    it("opens once a slow lookup returns, after the params are already gone", async () => {
      getInstrument.mockResolvedValue(NVDA);
      getSummary.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ holdings: [] }), 50)),
      );
      window.history.replaceState(null, "", "/en/tax?harvestInstrument=i1");
      renderShell();
      await waitFor(() => expect(search().has("harvestInstrument")).toBe(false));
      expect(await screen.findByTestId("entry-tabs", {}, { timeout: 2000 })).toBeInTheDocument();
      expect(lastEntryTabsProps.current).toMatchObject({
        initialTransaction: { type: "sell", instrumentId: "i1" },
      });
    });

    it("does not replace a newer flow when an older harvest summary finishes", async () => {
      const summary = deferred<{ holdings: [] }>();
      getInstrument.mockResolvedValue(NVDA);
      getSummary.mockReturnValue(summary.promise);
      window.history.replaceState(null, "", "/en/tax?harvestInstrument=i1");
      renderShell();
      await waitFor(() => expect(getSummary).toHaveBeenCalledWith("p1"));

      fireEvent.click(plus());
      fireEvent.keyDown(screen.getByRole("menu"), { key: "i" });
      await screen.findByTestId("import-flow");
      await act(async () => summary.resolve({ holdings: [] }));

      expect(screen.getByRole("dialog", { name: T.title.import })).toBeVisible();
    });

    it("still opens By hand without a prefill when the lookup fails", async () => {
      getInstrument.mockRejectedValue(new Error("not found"));
      getSummary.mockResolvedValue({ holdings: [] });
      window.history.replaceState(null, "", "/en/tax?harvestInstrument=ghost");
      renderShell();
      await screen.findByTestId("entry-tabs");
      expect(lastEntryTabsProps.current).toMatchObject({ initialTransaction: undefined });
    });

    it("uses the scope-selected depot (audit E9)", async () => {
      document.cookie = "pf=p2; path=/";
      listPortfolios.mockResolvedValue([MAIN, { ...MAIN, id: "p2", name: "Second" }]);
      getInstrument.mockResolvedValue(NVDA);
      getSummary.mockResolvedValue({ holdings: [] });
      window.history.replaceState(null, "", "/en/tax?harvestInstrument=i1");
      renderShell();
      await screen.findByTestId("entry-tabs");
      expect(getSummary).toHaveBeenCalledWith("p2");
      expect(lastEntryTabsProps.current).toMatchObject({ initialPortfolioId: "p2" });
    });
  });

  it("a plain open after a harvest starts blank", async () => {
    getInstrument.mockResolvedValue({ id: "i1", symbol: "X", name: "X", currency: "EUR" });
    getSummary.mockResolvedValue({ holdings: [] });
    window.history.replaceState(null, "", "/en/tax?harvestInstrument=i1");
    renderShell();
    await screen.findByTestId("entry-tabs");
    fireEvent.click(screen.getByRole("button", { name: messages.A11y.close }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "a" });
    await screen.findByTestId("entry-tabs");
    expect(lastEntryTabsProps.current).toMatchObject({
      initialTransaction: undefined,
      initialPortfolioFromScope: true,
    });
  });
});

describe("Describe to the assistant", () => {
  beforeEach(() => {
    assistantMock.available = true;
  });

  it("is absent when the assistant is not configured", () => {
    assistantMock.available = false;
    renderShell();
    fireEvent.click(plus());
    expect(screen.queryByRole("menuitem", { name: new RegExp(T.menu.assistant) })).toBeNull();
  });

  it("D opens the dock with add intent and depot scope when user has one depot, without prefill", async () => {
    renderShell();
    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "d" });
    await waitFor(() => expect(assistantMock.open).toHaveBeenCalledTimes(1));
    expect(assistantMock.open).toHaveBeenCalledWith({
      scope: "p:p1",
      intent: "add",
    });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not prefill even when attachments are on", async () => {
    assistantMock.status = { attachments: { enabled: true } };
    renderShell();
    fireEvent.click(plus());
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(T.menu.assistant) }));
    await waitFor(() =>
      expect(assistantMock.open).toHaveBeenCalledWith({
        scope: "p:p1",
        intent: "add",
      }),
    );
  });

  it("uses the refreshed scope default for the hand-off", async () => {
    const latest = { ...MAIN, id: "p2", name: "New depot" };
    document.cookie = "pf=p2; path=/";
    listPortfolios.mockResolvedValueOnce([MAIN]).mockResolvedValueOnce([MAIN, latest]);
    renderShell();
    fireEvent.click(plus());
    await act(async () => {});
    fireEvent.keyDown(screen.getByRole("menu"), { key: "d" });
    await waitFor(() =>
      expect(assistantMock.open).toHaveBeenCalledWith({
        scope: "p:p2",
        intent: "add",
      }),
    );
  });

  it("opens without scope when scope is 'all' with multiple depots, and pins a portfolio scope", async () => {
    const second = { ...MAIN, id: "p2", name: "Second depot" };
    listPortfolios.mockResolvedValue([MAIN, second]);
    window.history.replaceState(null, "", "/en/holdings?scope=all");
    renderShell();
    fireEvent.click(plus());
    await act(async () => {});
    fireEvent.keyDown(screen.getByRole("menu"), { key: "d" });
    await waitFor(() => expect(assistantMock.open).toHaveBeenCalledWith({ intent: "add" }));

    assistantMock.open.mockClear();
    window.history.replaceState(null, "", "/en/holdings?scope=p:p2");
    fireEvent.click(plus());
    await act(async () => {});
    fireEvent.keyDown(screen.getByRole("menu"), { key: "d" });
    await waitFor(() =>
      expect(assistantMock.open).toHaveBeenCalledWith({ scope: "p:p2", intent: "add" }),
    );
  });

  it("pins a holder scope with one depot, and omits scope when the holder has several", async () => {
    const p1 = { ...MAIN, id: "p1", accountHolderId: "h1" };
    const p2 = { ...MAIN, id: "p2", name: "Second", accountHolderId: "h2" };
    const p3 = { ...MAIN, id: "p3", name: "Third", accountHolderId: "h1" };
    listPortfolios.mockResolvedValue([p1, p2, p3]);
    window.history.replaceState(null, "", "/en/holdings?scope=h:h2");
    renderShell();
    fireEvent.click(plus());
    await act(async () => {});
    fireEvent.keyDown(screen.getByRole("menu"), { key: "d" });
    await waitFor(() =>
      expect(assistantMock.open).toHaveBeenCalledWith({ scope: "p:p2", intent: "add" }),
    );

    assistantMock.open.mockClear();
    window.history.replaceState(null, "", "/en/holdings?scope=h:h1");
    fireEvent.click(plus());
    await act(async () => {});
    fireEvent.keyDown(screen.getByRole("menu"), { key: "d" });
    await waitFor(() => expect(assistantMock.open).toHaveBeenCalledWith({ intent: "add" }));
  });

  it("drops the hand-off if the Add menu is dismissed during its refresh", async () => {
    const refresh = deferred<P[]>();
    listPortfolios.mockReturnValueOnce(refresh.promise);
    renderShell();
    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "d" });
    fireEvent.click(plus());
    expect(screen.queryByRole("menu")).toBeNull();
    await act(async () => refresh.resolve([MAIN]));
    expect(assistantMock.open).not.toHaveBeenCalled();
  });

  it("the By hand form's link hands off too and closes the overlay", async () => {
    renderShell();
    fireEvent.click(plus());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "a" });
    await screen.findByTestId("entry-tabs");
    const onHandOff = lastEntryTabsProps.current!.onAssistantHandOff as (p: {
      id: string;
      name: string;
    }) => void;
    act(() => onHandOff({ id: "p1", name: "Main depot" }));
    await waitFor(() => expect(assistantMock.open).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(search().has("add")).toBe(false);
  });
});

describe("opening a flow from outside the overlay (the assistant's draft card)", () => {
  function EditByHand({ draft }: { draft?: string }) {
    const openFlow = useOpenShellFlow();
    return (
      <button type="button" onClick={() => openFlow("manual", draft ? { draft } : undefined)}>
        edit by hand
      </button>
    );
  }

  it("opens By hand and writes ?draft= after ?add=", async () => {
    window.history.replaceState(null, "", "/en/holdings");
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ShellAddProvider>
          <AddTransactionMenu autoOpenFromParams />
          <EditByHand draft="imp-1" />
        </ShellAddProvider>
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "edit by hand" }));
    expect(
      await screen.findByRole("dialog", { name: messages.AddFlow.title.manual }),
    ).toBeVisible();
    await waitFor(() => expect(search().get("draft")).toBe("imp-1"));
    expect(search().get("add")).toBe("manual");
  });

  it("opens By hand without a draft for the intro's form link", async () => {
    window.history.replaceState(null, "", "/en/holdings");
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ShellAddProvider>
          <AddTransactionMenu autoOpenFromParams />
          <EditByHand />
        </ShellAddProvider>
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "edit by hand" }));
    expect(
      await screen.findByRole("dialog", { name: messages.AddFlow.title.manual }),
    ).toBeVisible();
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    expect(search().has("draft")).toBe(false);
  });
});
