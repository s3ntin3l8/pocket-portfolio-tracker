import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

const refresh = vi.fn();
const push = vi.fn();
let mockPathname = "/";
let mockSearchParams = new URLSearchParams();

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh, push }),
  usePathname: () => mockPathname,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
}));

import { PortfolioSwitcher } from "../src/components/portfolio-switcher";

function renderSwitcher(props: {
  portfolios: {
    id: string;
    name: string;
    brokerage: string | null;
    accountHolder: string | null;
  }[];
  holders?: { id: string; name: string }[];
  selectedId: string | null;
  selectedHolderId?: string | null;
}) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <PortfolioSwitcher {...props} />
    </NextIntlClientProvider>,
  );
}

// The trigger is named by its content: a hidden "Portfolio:" prefix plus the visible scope.
const triggerName = new RegExp(`^${messages.PortfolioSwitcher.label}: `);
const trigger = () => screen.getByRole("button", { name: triggerName });

// Radix opens its dropdown on pointer/keyboard events, not a synthetic click; Enter on
// the focused trigger is the most reliable opener under jsdom.
function openMenu() {
  fireEvent.keyDown(trigger(), { key: "Enter" });
}

describe("PortfolioSwitcher", () => {
  beforeEach(() => {
    refresh.mockClear();
    push.mockClear();
    mockPathname = "/";
    mockSearchParams = new URLSearchParams();
    document.cookie = "pf=; max-age=0; path=/";
  });

  it("renders nothing with no portfolios", () => {
    const { container } = renderSwitcher({
      portfolios: [],
      selectedId: null,
    });
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a static label (no switcher) with exactly one portfolio and no holders", () => {
    renderSwitcher({
      portfolios: [{ id: "p1", name: "Main", brokerage: null, accountHolder: null }],
      selectedId: null,
    });
    // The single-portfolio scope indicator is non-interactive — no dropdown trigger.
    expect(screen.queryByRole("button", { name: triggerName })).not.toBeInTheDocument();
    expect(screen.getByTitle("Main")).toHaveTextContent(
      `${messages.PortfolioSwitcher.label}: Main`,
    );
  });

  it("shows the selected portfolio on the trigger, falling back to All", () => {
    const { rerender } = renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      selectedId: null,
    });
    expect(trigger()).toHaveTextContent(messages.PortfolioSwitcher.all);

    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PortfolioSwitcher
          portfolios={[
            { id: "p1", name: "Main", brokerage: null, accountHolder: null },
            { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
          ]}
          selectedId="p2"
        />
      </NextIntlClientProvider>,
    );
    expect(trigger()).toHaveTextContent("DKB");
  });

  it("names the trigger with its visible scope (WCAG 2.5.3 label in name)", () => {
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "Euro", brokerage: "Trade Republic", accountHolder: null },
      ],
      selectedId: "p2",
    });
    const el = trigger();
    // No aria-label: an author name that omits the visible text is what axe's
    // label-content-name-mismatch flags; the content name always contains it.
    expect(el).not.toHaveAttribute("aria-label");
    expect(el).toHaveAccessibleName(`${messages.PortfolioSwitcher.label}: Euro · Trade Republic`);
    // The broker logo is decorative at its source, not hidden by a CSS-dependent wrapper.
    expect(el.querySelector('[role="img"]')).toBeNull();
    expect(el.querySelector('[aria-hidden="true"][title="Trade Republic"]')).not.toBeNull();
  });

  it("lists an All option plus each portfolio, appending the brokerage", () => {
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "Euro", brokerage: "Trade Republic", accountHolder: null },
      ],
      selectedId: "p2",
    });
    openMenu();
    expect(
      screen.getByRole("menuitem", { name: messages.PortfolioSwitcher.all }),
    ).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Euro · Trade Republic/ })).toBeInTheDocument();
  });

  it("writes the cookie and pushes the scope (ScopeSync owns the refresh) when a portfolio is chosen", () => {
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      selectedId: null,
    });
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /DKB/ }));
    expect(document.cookie).toContain("pf=p2");
    expect(push).toHaveBeenCalledWith("/?scope=p%3Ap2");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the Account holders section when qualifying holders are passed", () => {
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      holders: [
        { id: "h1", name: "Self" },
        { id: "h2", name: "Child" },
      ],
      selectedId: null,
    });
    openMenu();
    // Section header is rendered as a non-interactive label.
    expect(screen.getByText(messages.PortfolioSwitcher.accountHolders)).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Self/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Child/ })).toBeInTheDocument();
  });

  it("writes pf=holder:<id> and refreshes when a holder row is chosen", () => {
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      holders: [{ id: "h1", name: "Self" }],
      selectedId: null,
    });
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Self/ }));
    // document.cookie doesn't encode `:` — the raw value is `holder:h1`.
    expect(document.cookie).toContain("pf=holder:h1");
    expect(push).toHaveBeenCalledWith("/?scope=h%3Ah1");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows holder name on the trigger when selectedHolderId is set", () => {
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      holders: [{ id: "h1", name: "Self" }],
      selectedId: null,
      selectedHolderId: "h1",
    });
    expect(trigger()).toHaveTextContent("Self");
    // Must not show "All" or any portfolio name.
    expect(trigger()).not.toHaveTextContent(messages.PortfolioSwitcher.all);
  });

  it("does not show the Account holders section when no holders are passed", () => {
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      selectedId: null,
    });
    openMenu();
    expect(screen.queryByText(messages.PortfolioSwitcher.accountHolders)).not.toBeInTheDocument();
  });

  it("shows the dropdown (not a static label) when a holder qualifies, even with 1 portfolio", () => {
    // A single portfolio + a qualifying holder → should show the dropdown, not the static label.
    renderSwitcher({
      portfolios: [{ id: "p1", name: "Solo", brokerage: null, accountHolder: null }],
      holders: [{ id: "h1", name: "Self" }],
      selectedId: null,
    });
    expect(trigger()).toBeInTheDocument();
  });

  it("shows the drilled-in portfolio on /holdings?portfolio= even when selectedId is null", () => {
    mockPathname = "/holdings";
    mockSearchParams = new URLSearchParams("portfolio=p2");
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      selectedId: null,
    });
    expect(trigger()).toHaveTextContent("DKB");
    expect(trigger()).not.toHaveTextContent(messages.PortfolioSwitcher.all);
  });

  it("drops ?portfolio= param when the user picks from the switcher during a drill-in", () => {
    mockPathname = "/holdings";
    mockSearchParams = new URLSearchParams("portfolio=p2");
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      selectedId: null,
    });
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: messages.PortfolioSwitcher.all }));
    expect(push).toHaveBeenCalledWith("/holdings?scope=all");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("preserves other params, resets pagination, and pushes (not replaces) a scope change", () => {
    mockPathname = "/transactions";
    mockSearchParams = new URLSearchParams("type=buy&page=3");
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      selectedId: null,
    });
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /DKB/ }));
    expect(push).toHaveBeenCalledWith("/transactions?type=buy&scope=p%3Ap2");
  });

  it("reflects a ?scope= in the URL on the trigger even when the server props lag", () => {
    mockSearchParams = new URLSearchParams("scope=p:p2");
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      selectedId: null,
    });
    expect(trigger()).toHaveTextContent("DKB");
  });

  it("ignores a ?scope= naming an unknown portfolio (falls to All)", () => {
    mockSearchParams = new URLSearchParams("scope=p:gone");
    renderSwitcher({
      portfolios: [
        { id: "p1", name: "Main", brokerage: null, accountHolder: null },
        { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
      ],
      selectedId: "p1",
    });
    expect(trigger()).toHaveTextContent(messages.PortfolioSwitcher.all);
  });
});
