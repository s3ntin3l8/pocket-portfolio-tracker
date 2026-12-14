import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

const refresh = vi.fn();
const push = vi.fn();
let mockPathname = "/";
let mockSearchParams = new URLSearchParams();
const getNetWorth = vi.fn();

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ getNetWorth }),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh, push }),
  usePathname: () => mockPathname,
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: () => void;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
}));

import { PortfolioSwitcher } from "../src/components/portfolio-switcher";

type P = {
  id: string;
  name: string;
  brokerage: string | null;
  accountHolder: string | null;
  accountHolderId?: string | null;
  country?: string | null;
};

function renderSwitcher(
  props: {
    portfolios: P[];
    holders?: { id: string; name: string }[];
    selectedId: string | null;
    selectedHolderId?: string | null;
  },
  locale: "en" | "id" = "en",
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "id" ? idMessages : messages}>
      <PortfolioSwitcher {...props} />
    </NextIntlClientProvider>,
  );
}

const two: P[] = [
  { id: "p1", name: "Main", brokerage: null, accountHolder: null },
  { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
];
// One person with two depots (a scope of their own), one with a single depot, one depot loose.
const household: P[] = [
  {
    id: "p1",
    name: "Main",
    brokerage: null,
    accountHolder: "Ana",
    accountHolderId: "h1",
    country: "DE",
  },
  {
    id: "p2",
    name: "Euro",
    brokerage: null,
    accountHolder: "Ana",
    accountHolderId: "h1",
    country: "DE",
  },
  {
    id: "p3",
    name: "Kid fund",
    brokerage: null,
    accountHolder: "Kid",
    accountHolderId: "h2",
    country: "ID",
  },
  {
    id: "p4",
    name: "Gold",
    brokerage: null,
    accountHolder: null,
    accountHolderId: null,
    country: "ID",
  },
];
const people = [
  { id: "h1", name: "Ana" },
  { id: "h2", name: "Kid" },
];

// The trigger is named by its content: a hidden "Portfolio:" prefix plus the visible scope.
const triggerName = new RegExp(`^${messages.PortfolioSwitcher.label}: `);
const trigger = () => screen.getByRole("button", { name: triggerName });
const openMenu = () => fireEvent.click(trigger());
const panel = () => screen.getByRole("dialog", { name: messages.PortfolioSwitcher.show });

describe("PortfolioSwitcher", () => {
  beforeEach(() => {
    refresh.mockClear();
    push.mockClear();
    getNetWorth.mockReset();
    getNetWorth.mockReturnValue(new Promise(() => {}));
    mockPathname = "/";
    mockSearchParams = new URLSearchParams();
    document.cookie = "pf=; max-age=0; path=/";
  });

  it("renders nothing with no portfolios", () => {
    const { container } = renderSwitcher({ portfolios: [], selectedId: null });
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a static label (no switcher) with one portfolio, even when it has an owner", () => {
    renderSwitcher({
      portfolios: [{ ...two[0]!, accountHolderId: "h1" }],
      holders: [people[0]!],
      selectedId: null,
    });
    expect(screen.queryByRole("button", { name: triggerName })).not.toBeInTheDocument();
    expect(screen.getByTitle("Main")).toHaveTextContent(
      `${messages.PortfolioSwitcher.label}: Main`,
    );
  });

  it("shows the selected portfolio on the trigger, falling back to All", () => {
    const { rerender } = renderSwitcher({ portfolios: two, selectedId: null });
    expect(trigger()).toHaveTextContent(messages.PortfolioSwitcher.all);
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PortfolioSwitcher portfolios={two} selectedId="p2" />
      </NextIntlClientProvider>,
    );
    expect(trigger()).toHaveTextContent("DKB");
  });

  it("names the trigger with its visible scope (WCAG 2.5.3 label in name)", () => {
    renderSwitcher({
      portfolios: [
        two[0]!,
        { id: "p2", name: "Euro", brokerage: "Trade Republic", accountHolder: null },
      ],
      selectedId: "p2",
    });
    const el = trigger();
    expect(el).not.toHaveAttribute("aria-label");
    expect(el).toHaveAccessibleName(`${messages.PortfolioSwitcher.label}: Euro · Trade Republic`);
    expect(el.querySelector('[role="img"]')).toBeNull();
    expect(el.querySelector('[aria-hidden="true"][title="Trade Republic"]')).not.toBeNull();
  });

  it("lists All, each person with their depots under them, the depots without one, and Manage", () => {
    renderSwitcher({ portfolios: household, holders: people, selectedId: "p2" });
    openMenu();
    const p = panel();
    expect(within(p).getByRole("button", { name: messages.PortfolioSwitcher.all })).toBeVisible();
    // Two depots: the person is a scope of their own.
    expect(within(p).getByRole("button", { name: "Ana" })).toBeInTheDocument();
    // One depot: the person is a heading, the depot is the choice.
    expect(within(p).queryByRole("button", { name: "Kid" })).not.toBeInTheDocument();
    expect(within(p).getByText("Kid")).toBeInTheDocument();
    expect(
      within(p).getByRole("button", { name: "Kid fund · Kid · Indonesia" }),
    ).toBeInTheDocument();
    expect(within(p).getByText(messages.PortfolioSwitcher.noOwner)).toBeInTheDocument();
    expect(within(p).getByRole("button", { name: "Euro · Ana · Germany" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(
      within(p).getByRole("link", { name: messages.PortfolioSwitcher.manage }),
    ).toHaveAttribute("href", "/accounts");
  });

  it("writes the cookie and pushes the scope (ScopeSync owns the refresh) when a portfolio is chosen", () => {
    renderSwitcher({ portfolios: two, selectedId: null });
    openMenu();
    fireEvent.click(within(panel()).getByRole("button", { name: "DKB" }));
    expect(document.cookie).toContain("pf=p2");
    expect(push).toHaveBeenCalledWith("/?scope=p%3Ap2");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("writes pf=holder:<id> when a person is chosen", () => {
    renderSwitcher({ portfolios: household, holders: people, selectedId: null });
    openMenu();
    fireEvent.click(within(panel()).getByRole("button", { name: "Ana" }));
    expect(document.cookie).toContain("pf=holder:h1");
    expect(push).toHaveBeenCalledWith("/?scope=h%3Ah1");
  });

  it("shows the person's name on the trigger when their scope is selected", () => {
    renderSwitcher({
      portfolios: household,
      holders: people,
      selectedId: null,
      selectedHolderId: "h1",
    });
    expect(trigger()).toHaveTextContent("Ana");
    expect(trigger()).not.toHaveTextContent(messages.PortfolioSwitcher.all);
  });

  it("lists depots flat without a No owner heading when nobody has a person", () => {
    renderSwitcher({ portfolios: two, selectedId: null });
    openMenu();
    expect(within(panel()).queryByText(messages.PortfolioSwitcher.noOwner)).not.toBeInTheDocument();
  });

  it("from Accounts (which ignores the scope), a pick goes to Holdings in that scope", () => {
    mockPathname = "/accounts/depot/p1";
    mockSearchParams = new URLSearchParams("from=settings");
    renderSwitcher({ portfolios: two, selectedId: null });
    openMenu();
    fireEvent.click(within(panel()).getByRole("button", { name: "Main" }));
    expect(push).toHaveBeenCalledWith("/holdings?scope=p%3Ap1");
  });

  it("shows the drilled-in portfolio on /holdings?portfolio= even when selectedId is null", () => {
    mockPathname = "/holdings";
    mockSearchParams = new URLSearchParams("portfolio=p2");
    renderSwitcher({ portfolios: two, selectedId: null });
    expect(trigger()).toHaveTextContent("DKB");
  });

  it("drops ?portfolio= param when the user picks from the switcher during a drill-in", () => {
    mockPathname = "/holdings";
    mockSearchParams = new URLSearchParams("portfolio=p2");
    renderSwitcher({ portfolios: two, selectedId: null });
    openMenu();
    fireEvent.click(within(panel()).getByRole("button", { name: messages.PortfolioSwitcher.all }));
    expect(push).toHaveBeenCalledWith("/holdings?scope=all");
  });

  it("preserves other params, resets pagination, and pushes (not replaces) a scope change", () => {
    mockPathname = "/transactions";
    mockSearchParams = new URLSearchParams("type=buy&page=3");
    renderSwitcher({ portfolios: two, selectedId: null });
    openMenu();
    fireEvent.click(within(panel()).getByRole("button", { name: "DKB" }));
    expect(push).toHaveBeenCalledWith("/transactions?type=buy&scope=p%3Ap2");
  });

  it("reflects a ?scope= in the URL on the trigger even when the server props lag", () => {
    mockSearchParams = new URLSearchParams("scope=p:p2");
    renderSwitcher({ portfolios: two, selectedId: null });
    expect(trigger()).toHaveTextContent("DKB");
  });

  it("ignores a ?scope= naming an unknown portfolio (falls to All)", () => {
    mockSearchParams = new URLSearchParams("scope=p:gone");
    renderSwitcher({ portfolios: two, selectedId: "p1" });
    expect(trigger()).toHaveTextContent(messages.PortfolioSwitcher.all);
  });

  it("closes from its close button", () => {
    renderSwitcher({ portfolios: two, selectedId: null });
    openMenu();
    fireEvent.click(
      within(panel()).getByRole("button", { name: messages.PortfolioSwitcher.close }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not fetch /networth on mount, fetches once on first open, and keeps the result across reopens", async () => {
    getNetWorth.mockResolvedValue({
      displayCurrency: "EUR",
      netWorth: "3000.00",
      byPortfolio: [
        { portfolioId: "p1", netWorth: "1000.00" },
        { portfolioId: "p2", netWorth: "2000.00" },
      ],
    });
    renderSwitcher({ portfolios: two, selectedId: null });
    expect(getNetWorth).not.toHaveBeenCalled();

    openMenu();
    expect(getNetWorth).toHaveBeenCalledTimes(1);
    expect(getNetWorth).toHaveBeenCalledWith();
    await waitFor(() => {
      expect(within(panel()).getByRole("button", { name: /All portfolios/ })).toHaveTextContent(
        "€3,000.00",
      );
    });

    fireEvent.click(
      within(panel()).getByRole("button", { name: messages.PortfolioSwitcher.close }),
    );
    openMenu();
    expect(getNetWorth).toHaveBeenCalledTimes(1);
    expect(within(panel()).getByRole("button", { name: /All portfolios/ })).toHaveTextContent(
      "€3,000.00",
    );
  });

  it("stays usable while values load and fills in household, person, and depot values with depot codes", async () => {
    let resolveNetWorth!: (value: unknown) => void;
    getNetWorth.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNetWorth = resolve;
        }),
    );

    renderSwitcher({ portfolios: household, holders: people, selectedId: "p2" });
    openMenu();
    const p = panel();
    // Names render immediately while loading and rows are interactive.
    const mainBtn = within(p).getByRole("button", { name: "Main · Ana · Germany" });
    expect(mainBtn).toBeVisible();
    // Each depot row includes its 3-block depot code.
    expect(mainBtn.querySelectorAll("[data-token]").length).toBe(3);
    expect(within(p).queryByText("—")).not.toBeInTheDocument();

    resolveNetWorth({
      displayCurrency: "EUR",
      netWorth: "4500.50",
      byPortfolio: [
        { portfolioId: "p1", netWorth: "1000.25" },
        { portfolioId: "p2", netWorth: "2000.25" },
        { portfolioId: "p3", netWorth: "500.00" },
        { portfolioId: "p4", netWorth: "1000.00" },
      ],
    });

    await waitFor(() => {
      expect(within(p).getByRole("button", { name: /All portfolios/ })).toHaveTextContent(
        "€4,500.50",
      );
    });
    expect(within(p).getByRole("button", { name: /^Ana/ })).toHaveTextContent("€3,000.50");
    expect(within(p).getByText("Kid").closest("p")).toHaveTextContent("€500.00");
    expect(within(p).getByRole("button", { name: /Main/ })).toHaveTextContent("€1,000.25");
    expect(within(p).getByRole("button", { name: /Euro/ })).toHaveTextContent("€2,000.25");
    expect(within(p).getByRole("button", { name: /Kid fund/ })).toHaveTextContent("€500.00");
    expect(within(p).getByRole("button", { name: /Gold/ })).toHaveTextContent("€1,000.00");
  });

  it("shows — for a depot with no convertible FX holdings and excludes it from its person's total", async () => {
    getNetWorth.mockResolvedValue({
      displayCurrency: "EUR",
      netWorth: "1250.00",
      byPortfolio: [
        {
          portfolioId: "p1",
          netWorth: "1250.00",
          cashDisplay: {},
          holdings: [{ fxMissing: false, marketValueDisplay: "1250.00" }],
        },
        {
          portfolioId: "p2",
          netWorth: "0",
          cashDisplay: {},
          holdings: [{ fxMissing: true, marketValueDisplay: null }],
        },
        {
          portfolioId: "p3",
          netWorth: "0",
          cashDisplay: {},
          holdings: [{ fxMissing: true, marketValueDisplay: null }],
        },
        {
          portfolioId: "p4",
          netWorth: "0",
          cashDisplay: {},
          holdings: [],
        },
      ],
    });

    renderSwitcher({ portfolios: household, holders: people, selectedId: null });
    openMenu();
    const p = panel();

    await waitFor(() => {
      expect(within(p).getByRole("button", { name: /Main/ })).toHaveTextContent("€1,250.00");
    });
    expect(within(p).getByRole("button", { name: /Euro/ })).toHaveTextContent("—");
    // Ana has p1 (€1,250.00) and p2 (wholly fxMissing) -> Ana's total is €1,250.00.
    expect(within(p).getByRole("button", { name: /^Ana/ })).toHaveTextContent("€1,250.00");
    // Kid's only depot p3 is wholly fxMissing -> Kid's total is —.
    expect(within(p).getByText("Kid").closest("p")).toHaveTextContent("—");
    expect(within(p).getByRole("button", { name: /Kid fund/ })).toHaveTextContent("—");
    // An empty depot (no holdings, no cash) still renders €0.00 rather than —.
    expect(within(p).getByRole("button", { name: /Gold/ })).toHaveTextContent("€0.00");
  });

  it("keeps a depot's value when holdings are fxMissing but cash is convertible", async () => {
    getNetWorth.mockResolvedValue({
      displayCurrency: "EUR",
      netWorth: "50.00",
      byPortfolio: [
        {
          portfolioId: "p1",
          netWorth: "50.00",
          cashDisplay: { EUR: "50.00" },
          holdings: [{ fxMissing: true, marketValueDisplay: null }],
        },
        { portfolioId: "p2", netWorth: "0", cashDisplay: {}, holdings: [] },
      ],
    });

    renderSwitcher({ portfolios: two, selectedId: null });
    openMenu();
    const p = panel();

    await waitFor(() => {
      expect(within(p).getByRole("button", { name: /Main/ })).toHaveTextContent("€50.00");
    });
  });

  it("shows — when a wholly fxMissing depot has a zero cash entry", async () => {
    getNetWorth.mockResolvedValue({
      displayCurrency: "IDR",
      netWorth: "0",
      byPortfolio: [
        {
          portfolioId: "p1",
          netWorth: "0",
          cashDisplay: { IDR: "0" },
          holdings: [{ fxMissing: true, marketValueDisplay: null }],
        },
        { portfolioId: "p2", netWorth: "0", cashDisplay: {}, holdings: [] },
      ],
    });

    renderSwitcher({ portfolios: two, selectedId: null }, "id");
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${idMessages.PortfolioSwitcher.label}: `) }),
    );
    const p = screen.getByRole("dialog", { name: idMessages.PortfolioSwitcher.show });

    await waitFor(() => {
      expect(within(p).getByRole("button", { name: /Main/ })).toHaveTextContent("—");
    });
    expect(within(p).getByRole("button", { name: /DKB/ })).toHaveTextContent("Rp 0");
  });

  it("keeps a liability-only depot total when all holdings are fxMissing", async () => {
    getNetWorth.mockResolvedValue({
      displayCurrency: "EUR",
      netWorth: "-4000.00",
      byPortfolio: [
        {
          portfolioId: "p1",
          netWorth: "1000.00",
          cashDisplay: {},
          holdings: [{ fxMissing: false, marketValueDisplay: "1000.00" }],
        },
        {
          portfolioId: "p2",
          netWorth: "-5000.00",
          cashDisplay: {},
          holdings: [{ fxMissing: true, marketValueDisplay: null }],
        },
        { portfolioId: "p3", netWorth: "0", cashDisplay: {}, holdings: [] },
        { portfolioId: "p4", netWorth: "0", cashDisplay: {}, holdings: [] },
      ],
    });

    renderSwitcher({ portfolios: household, holders: people, selectedId: null });
    openMenu();
    const p = panel();

    await waitFor(() => {
      expect(within(p).getByRole("button", { name: /Euro/ })).toHaveTextContent("-€5,000.00");
    });
    expect(within(p).getByRole("button", { name: /^Ana/ })).toHaveTextContent("-€4,000.00");
    expect(within(p).getByRole("button", { name: /All portfolios/ })).toHaveTextContent(
      "-€4,000.00",
    );
  });

  it("does not crash when a byPortfolio row has an unparsable netWorth", async () => {
    getNetWorth.mockResolvedValue({
      displayCurrency: "EUR",
      netWorth: "1000.00",
      byPortfolio: [
        {
          portfolioId: "p1",
          netWorth: "1000.00",
          cashDisplay: {},
          holdings: [{ fxMissing: false, marketValueDisplay: "1000.00" }],
        },
        {
          portfolioId: "p2",
          netWorth: "not-a-number",
          cashDisplay: {},
          holdings: [{ fxMissing: true, marketValueDisplay: null }],
        },
      ],
    });

    renderSwitcher({ portfolios: two, selectedId: null });
    openMenu();
    const p = panel();

    await waitFor(() => {
      expect(within(p).getByRole("button", { name: /Main/ })).toHaveTextContent("€1,000.00");
    });
    expect(within(p).getByRole("button", { name: /All portfolios/ })).toHaveTextContent(
      "€1,000.00",
    );
  });

  it("formats values in the Indonesian locale", async () => {
    getNetWorth.mockResolvedValue({
      displayCurrency: "IDR",
      netWorth: "1500000",
      byPortfolio: [
        { portfolioId: "p1", netWorth: "1000000" },
        { portfolioId: "p2", netWorth: "500000" },
      ],
    });

    renderSwitcher({ portfolios: two, selectedId: null }, "id");
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${idMessages.PortfolioSwitcher.label}: `) }),
    );
    const p = screen.getByRole("dialog", { name: idMessages.PortfolioSwitcher.show });

    await waitFor(() => {
      expect(
        within(p).getByRole("button", { name: new RegExp(idMessages.PortfolioSwitcher.all) }),
      ).toHaveTextContent("Rp");
    });
    expect(within(p).getByRole("button", { name: /Main/ })).toHaveTextContent("1.000.000");
    expect(within(p).getByRole("button", { name: /DKB/ })).toHaveTextContent("500.000");
  });

  it("shows — when fetching /networth fails and retries on the next open", async () => {
    getNetWorth.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({
      displayCurrency: "EUR",
      netWorth: "3000.00",
      byPortfolio: [
        { portfolioId: "p1", netWorth: "1000.00", cashDisplay: {}, holdings: [] },
        { portfolioId: "p2", netWorth: "2000.00", cashDisplay: {}, holdings: [] },
      ],
    });
    renderSwitcher({ portfolios: two, selectedId: null });
    openMenu();
    const p = panel();

    await waitFor(() => {
      expect(within(p).getByRole("button", { name: /All portfolios/ })).toHaveTextContent("—");
    });
    expect(within(p).getByRole("button", { name: /Main/ })).toHaveTextContent("—");

    fireEvent.click(within(p).getByRole("button", { name: messages.PortfolioSwitcher.close }));
    openMenu();

    await waitFor(() => {
      expect(within(panel()).getByRole("button", { name: /All portfolios/ })).toHaveTextContent(
        "€3,000.00",
      );
    });
    expect(getNetWorth).toHaveBeenCalledTimes(2);
  });
});
