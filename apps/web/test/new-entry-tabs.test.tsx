import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

// Both inner form wrappers wire the real client + router via these hooks.
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    searchInstruments: vi.fn(async () => []),
    lookupInstruments: vi.fn(async () => []),
    createInstrument: vi.fn(async () => ({})),
    createTransaction: vi.fn(async () => ({})),
    updateTransaction: vi.fn(async () => ({})),
    getGoldSources: vi.fn(async () => [{ market: "ANTAM", label: "Antam buyback" }]),
    listLoans: vi.fn(async () => []),
    createCorporateAction: vi.fn(async () => ({})),
    createMerger: vi.fn(async () => []),
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { NewEntryTabs, type NewEntryTab } from "../src/components/new-entry-tabs";

const tx = messages.Manage.tx;
const ca = messages.CorpAction;

type TestPortfolio = {
  id: string;
  name: string;
  brokerage: string | null;
  accountHolder: string | null;
};

function renderTabs(
  initialTab: NewEntryTab = "transaction",
  portfolios: TestPortfolio[] = [{ id: "p1", name: "Main", brokerage: null, accountHolder: null }],
  isAdmin?: boolean,
) {
  function Harness() {
    const [tab, setTab] = useState<NewEntryTab>(initialTab);
    return (
      <NewEntryTabs
        portfolios={portfolios}
        initialPortfolioId={portfolios[0]?.id ?? ""}
        value={tab}
        onValueChange={setTab}
        isAdmin={isAdmin}
      />
    );
  }
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Harness />
    </NextIntlClientProvider>,
  );
}

describe("NewEntryTabs", () => {
  it("shows the transaction form by default and switches to the corporate-action form", () => {
    renderTabs("transaction", undefined, true);

    // Transaction tab active: the manual form's submit button is shown; the corp form
    // (inactive tab) is unmounted, so its Ratio field is absent.
    expect(screen.getByRole("button", { name: tx.submit })).toBeInTheDocument();
    expect(screen.queryByLabelText(ca.ratio)).not.toBeInTheDocument();

    // Radix tab triggers activate on mouseDown (primary button), not a synthetic click.
    fireEvent.mouseDown(screen.getByRole("tab", { name: ca.link }));

    expect(screen.getByLabelText(ca.ratio)).toBeInTheDocument();
  });

  it("starts on the corporate-action tab when requested", () => {
    renderTabs("corporate-action", undefined, true);
    expect(screen.getByLabelText(ca.ratio)).toBeInTheDocument();
  });

  it("shows the depot as a field row, a menu only when there is a choice", () => {
    // Single portfolio: the depot is shown (named "Depot Main"), not a menu.
    const { unmount } = renderTabs();
    expect(screen.getByRole("group", { name: "Depot Main" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Depot/u })).not.toBeInTheDocument();
    unmount();

    // Two portfolios: a menu trigger whose name is the label plus exactly what it shows
    // (WCAG 2.5.3); opening it lists both.
    renderTabs("transaction", [
      { id: "p1", name: "Main", brokerage: null, accountHolder: "Sample Investor" },
      { id: "p2", name: "DKB", brokerage: "DKB", accountHolder: null },
    ]);
    const trigger = screen.getByRole("button", { name: "Depot Main Sample Investor" });
    // It opened on the scope's depot: the quiet line says where it came from.
    expect(screen.getByText(messages.ByHand.fromScope)).toBeInTheDocument();
    // Radix opens on pointer/keyboard events, not a synthetic click.
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: /DKB/u }));
    expect(screen.getByRole("button", { name: "Depot DKB" })).toBeInTheDocument();
    expect(screen.queryByText(messages.ByHand.fromScope)).not.toBeInTheDocument();
  });

  it("hides the scope note when the initial depot is pinned by the caller", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <NewEntryTabs
          portfolios={[
            { id: "p1", name: "Main", brokerage: null, accountHolder: null },
            { id: "p2", name: "DKB", brokerage: "DKB", accountHolder: null },
          ]}
          initialPortfolioId="p2"
          initialPortfolioFromScope={false}
          value="transaction"
          onValueChange={() => {}}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByText(messages.ByHand.fromScope)).not.toBeInTheDocument();
  });

  it("places the depot between the type row and the instrument field", () => {
    renderTabs("transaction", [
      { id: "p1", name: "Main", brokerage: null, accountHolder: null },
      { id: "p2", name: "DKB", brokerage: "DKB", accountHolder: null },
    ]);
    const typeRow = screen.getByRole("group", { name: messages.ByHand.typeLabel });
    const picker = screen.getByRole("button", { name: /^Depot/u });
    const instrument = screen.getByLabelText(tx.instrument);

    expect(typeRow.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      picker.compareDocumentPosition(instrument) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("preserves a selected depot through a rename and switches to the refreshed default if deleted", () => {
    const main = { id: "p1", name: "Main", brokerage: null, accountHolder: null };
    const second = { ...main, id: "p2", name: "Second" };
    const scoped = { ...main, id: "p3", name: "Scoped" };
    const tabs = (portfolios: TestPortfolio[], initialPortfolioId: string) => (
      <NextIntlClientProvider locale="en" messages={messages}>
        <NewEntryTabs
          portfolios={portfolios}
          initialPortfolioId={initialPortfolioId}
          value="transaction"
          onValueChange={() => {}}
        />
      </NextIntlClientProvider>
    );
    const { rerender } = render(tabs([main, second], main.id));
    fireEvent.keyDown(screen.getByRole("button", { name: "Depot Main" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Second" }));

    rerender(tabs([main, { ...second, name: "Renamed" }, scoped], scoped.id));
    expect(screen.getByRole("button", { name: "Depot Renamed" })).toBeInTheDocument();

    rerender(tabs([main, scoped], scoped.id));
    expect(screen.getByRole("button", { name: "Depot Scoped" })).toBeInTheDocument();
  });

  // Regression test for #472: the tab bar used to shrink-wrap and hug the left edge
  // instead of spreading evenly across the sheet width.
  it("renders the tab bar as a full-width segmented control", () => {
    renderTabs();
    expect(screen.getByRole("tablist")).toHaveClass("flex", "w-full");
    screen.getAllByRole("tab").forEach((tab) => expect(tab).toHaveClass("flex-1"));
  });
});
