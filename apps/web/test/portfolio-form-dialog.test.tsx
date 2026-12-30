import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AccountHolder, IbkrConnection, Portfolio, TrConnection } from "@portfolio/api-client";
import messages from "../messages/en.json";

const refresh = vi.fn();
const createPortfolio = vi.fn(
  async () =>
    ({
      id: "p-new",
      name: "Test",
      baseCurrency: "IDR",
      accountHolderId: null,
      portfolioType: "standard",
      birthYear: null,
      brokerage: null,
      accountHolder: null,
      accountNumber: null,
      userId: "u1",
    }) as unknown as Portfolio,
);
const updatePortfolio = vi.fn(async () => ({}) as never);
const deletePortfolio = vi.fn(async () => undefined);
// Holders the picker offers, and the holder created when the user adds one inline.
const listAccountHolders = vi.fn(async (): Promise<AccountHolder[]> => []);
const listPortfolios = vi.fn(async (): Promise<Portfolio[]> => []);
const createAccountHolder = vi.fn(
  async (input: {
    name: string;
    type: string;
    birthYear: number | null;
  }): Promise<AccountHolder> => ({
    id: "h-new",
    userId: "u1",
    name: input.name,
    type: input.type as AccountHolder["type"],
    birthYear: input.birthYear,
    taxAllowanceAnnual: null,
    capitalGainsTaxRate: null,
    churchTax: null,
    taxResidence: null,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
  }),
);
const getTrConnection = vi.fn(async (): Promise<TrConnection> => ({
  status: "disconnected",
  portfolioId: null,
  lastSyncAt: null,
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
}));
const getIbkrConnection = vi.fn(async (): Promise<IbkrConnection> => ({
  status: "disconnected",
  portfolioId: null,
  flexAccountId: null,
  lastSyncAt: null,
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
}));

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    createPortfolio,
    updatePortfolio,
    deletePortfolio,
    getTrConnection,
    getIbkrConnection,
    listAccountHolders,
    listPortfolios,
    createAccountHolder,
  }),
}));

import {
  PortfolioFormDialog,
  type EditablePortfolio,
} from "../src/components/portfolio-form-dialog";
import { Button } from "../src/components/ui/button";

const m = messages.PortfolioForm;

// The standard create payload the form sends (no holder picked).
const baseInput = {
  baseCurrency: "IDR",
  accountHolderId: null,
  brokerage: null,
  accountNumber: null,
  iban: null,
  cashCounted: false,
  allowNegativeCash: false,
  documentRetention: false,
  taxAllowanceAnnual: null,
  country: null,
  cryptoTaxVenue: null,
};

/**
 * Queries scoped to the account-holder <select>. The form also renders the country select
 * (#1057, ~250 options), and an unscoped `findByRole("option")` computes the role and
 * accessible name of every one of them on each poll — ~1.4 s per call idle, 15 s+ (the
 * test timeout) on a loaded host. The holder select has a handful of options.
 */
async function holderOptions() {
  // findBy, not getBy: keeps the retry the unscoped findByRole had, should the form ever mount
  // after the trigger click rather than with it.
  return within(await screen.findByLabelText(m.accountHolder));
}

function renderCreate() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <PortfolioFormDialog mode="create" trigger={<Button>{m.new}</Button>} />
    </NextIntlClientProvider>,
  );
}

function renderEdit(
  portfolio: EditablePortfolio = {
    id: "p1",
    name: "Main",
    baseCurrency: "IDR",
    accountHolderId: null,
    portfolioType: "standard",
    brokerage: null,
    accountNumber: null,
    iban: null,
    cashCounted: false,
    allowNegativeCash: false,
    documentRetention: false,
    taxAllowanceAnnual: null,
    country: null,
  },
) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <PortfolioFormDialog mode="edit" portfolio={portfolio} trigger={<Button>{m.edit}</Button>} />
    </NextIntlClientProvider>,
  );
}

describe("PortfolioFormDialog", () => {
  beforeEach(() => {
    refresh.mockClear();
    createPortfolio.mockClear();
    updatePortfolio.mockClear();
    deletePortfolio.mockClear();
    getTrConnection.mockClear();
    getIbkrConnection.mockClear();
    listAccountHolders.mockClear();
    listAccountHolders.mockResolvedValue([]);
    listPortfolios.mockClear();
    listPortfolios.mockResolvedValue([]);
    createAccountHolder.mockClear();
    document.cookie = "pf=; max-age=0; path=/";
  });

  it("creates a standard portfolio with the entered name and currency", async () => {
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));

    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "Stockbit" } });
    fireEvent.click(screen.getByRole("button", { name: m.create }));

    await waitFor(() => expect(createPortfolio).toHaveBeenCalled());
    expect(createPortfolio).toHaveBeenCalledWith({ name: "Stockbit", ...baseInput });
    expect(refresh).toHaveBeenCalled();
  });

  it("captures the entered brokerage", async () => {
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));

    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "Euro" } });
    fireEvent.change(screen.getByLabelText(m.brokerage), {
      target: { value: "Interactive Brokers" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.create }));

    await waitFor(() => expect(createPortfolio).toHaveBeenCalled());
    expect(createPortfolio).toHaveBeenCalledWith({
      name: "Euro",
      ...baseInput,
      brokerage: "Interactive Brokers",
    });
  });

  it("links an existing account holder when one is picked", async () => {
    listAccountHolders.mockResolvedValue([
      {
        id: "h1",
        userId: "u1",
        name: "Emma",
        type: "child",
        birthYear: 2017,
        taxAllowanceAnnual: null,
        capitalGainsTaxRate: null,
        churchTax: null,
        taxResidence: null,
        sortOrder: 0,
        createdAt: "x",
      },
    ]);
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));
    // Wait for the picker to be populated from listAccountHolders.
    await (await holderOptions()).findByRole("option", { name: /Emma/ });

    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "Kids Savings" } });
    fireEvent.change(screen.getByLabelText(m.accountHolder), { target: { value: "h1" } });
    fireEvent.click(screen.getByRole("button", { name: m.create }));

    await waitFor(() => expect(createPortfolio).toHaveBeenCalled());
    expect(createPortfolio).toHaveBeenCalledWith({
      name: "Kids Savings",
      ...baseInput,
      accountHolderId: "h1",
    });
    expect(createAccountHolder).not.toHaveBeenCalled();
  });

  it("reveals the birth-year field only when a new child holder is being added", async () => {
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));

    expect(screen.queryByLabelText(m.holderName)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(m.birthYear)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(m.accountHolder), { target: { value: "__new__" } });
    expect(screen.getByLabelText(m.holderName)).toBeInTheDocument();
    // Default type is "self" → no birth year yet.
    expect(screen.queryByLabelText(m.birthYear)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: m.holderTypeChild }));
    expect(screen.getByLabelText(m.birthYear)).toBeInTheDocument();
  });

  it("creates a new child holder inline and links it to the portfolio", async () => {
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));

    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "Kid" } });
    fireEvent.change(screen.getByLabelText(m.accountHolder), { target: { value: "__new__" } });
    fireEvent.change(screen.getByLabelText(m.holderName), { target: { value: "Luca" } });
    fireEvent.click(screen.getByRole("radio", { name: m.holderTypeChild }));
    fireEvent.change(screen.getByLabelText(m.birthYear), { target: { value: "2017" } });
    fireEvent.click(screen.getByRole("button", { name: m.create }));

    await waitFor(() =>
      expect(createAccountHolder).toHaveBeenCalledWith({
        name: "Luca",
        type: "child",
        birthYear: 2017,
      }),
    );
    await waitFor(() =>
      expect(createPortfolio).toHaveBeenCalledWith({
        name: "Kid",
        ...baseInput,
        accountHolderId: "h-new",
      }),
    );
  });

  it("edits an existing portfolio via PATCH", async () => {
    renderEdit();
    fireEvent.click(screen.getByRole("button", { name: m.edit }));

    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "Growth" } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(updatePortfolio).toHaveBeenCalled());
    expect(updatePortfolio).toHaveBeenCalledWith("p1", { name: "Growth", ...baseInput });
    expect(refresh).toHaveBeenCalled();
  });

  it("deletes only after the two-step confirm", async () => {
    renderEdit();
    fireEvent.click(screen.getByRole("button", { name: m.edit }));

    fireEvent.click(screen.getByRole("button", { name: m.delete }));
    expect(deletePortfolio).not.toHaveBeenCalled();
    expect(screen.getByText(new RegExp(m.deleteRelatedNote))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: m.confirmDelete }));
    await waitFor(() => expect(deletePortfolio).toHaveBeenCalledWith("p1"));
    expect(refresh).toHaveBeenCalled();
  });

  it("shows a hint in create mode when brokerage is Trade Republic (save first)", async () => {
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));

    fireEvent.change(screen.getByLabelText(m.brokerage), {
      target: { value: "Trade Republic" },
    });

    expect(screen.getByText(m.trConnectAfterSave)).toBeInTheDocument();
  });

  it("stays open and shows TR section after creating a Trade Republic portfolio", async () => {
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));

    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "TR Portfolio" } });
    fireEvent.change(screen.getByLabelText(m.brokerage), {
      target: { value: "Trade Republic" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.create }));

    await waitFor(() =>
      expect(createPortfolio).toHaveBeenCalledWith({
        name: "TR Portfolio",
        ...baseInput,
        brokerage: "Trade Republic",
      }),
    );
    // Dialog stays open — TR section appears with Done button (no create button anymore)
    await waitFor(() => expect(screen.getByRole("button", { name: m.done })).toBeInTheDocument());
    // TR section title is visible
    expect(screen.getByText(m.trSectionTitle)).toBeInTheDocument();
    // The TR connect form is fetching the connection
    expect(getTrConnection).toHaveBeenCalled();
  });

  it("shows the TR connect section immediately in edit mode for a TR portfolio", async () => {
    renderEdit({
      id: "p-tr",
      name: "TR Portfolio",
      baseCurrency: "EUR",
      accountHolderId: null,
      portfolioType: "standard",
      brokerage: "Trade Republic",
      accountNumber: null,
      iban: null,
      cashCounted: false,
      allowNegativeCash: false,
      documentRetention: false,
      taxAllowanceAnnual: null,
      country: null,
    });
    fireEvent.click(screen.getByRole("button", { name: m.edit }));

    // TR section is fetched and rendered
    await waitFor(() => expect(getTrConnection).toHaveBeenCalled());
    expect(screen.getByText(m.trSectionTitle)).toBeInTheDocument();
    // The connect form's phone field should appear (disconnected initial state)
    await waitFor(() =>
      expect(screen.getByLabelText(messages.TradeRepublic.phone)).toBeInTheDocument(),
    );
  });

  it("puts the broker connection in a card ABOVE the form, with its state at a glance", async () => {
    renderEdit({
      id: "p-tr",
      name: "TR Portfolio",
      baseCurrency: "EUR",
      accountHolderId: null,
      portfolioType: "standard",
      brokerage: "Trade Republic",
      accountNumber: null,
      iban: null,
      cashCounted: false,
      allowNegativeCash: false,
      documentRetention: false,
      taxAllowanceAnnual: null,
      country: null,
    });
    fireEvent.click(screen.getByRole("button", { name: m.edit }));
    await waitFor(() =>
      expect(screen.getByLabelText(messages.TradeRepublic.phone)).toBeInTheDocument(),
    );

    const card = screen.getByText(m.trSectionTitle).closest("section")!;
    const save = screen.getByRole("button", { name: m.save });
    const nameField = screen.getByLabelText(m.name);
    // The card precedes both the form fields and the Save button in document order — it was
    // a trailing section after Save, reading as if Save covered it.
    expect(card.compareDocumentPosition(nameField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // ...and shows its state without opening anything.
    expect(within(card).getByText(m.connectionNotConnected)).toBeInTheDocument();
  });

  const TR_PORTFOLIO = {
    id: "p-tr",
    name: "TR Portfolio",
    baseCurrency: "EUR",
    accountHolderId: null,
    portfolioType: "standard" as const,
    brokerage: "Trade Republic",
    accountNumber: null,
    iban: null,
    cashCounted: false,
    allowNegativeCash: false,
    documentRetention: false,
    taxAllowanceAnnual: null,
    country: null,
  };

  it("collapses a connected broker to a compact row (last sync, Sync, ⋯ menu)", async () => {
    getTrConnection.mockResolvedValueOnce({
      status: "connected",
      portfolioId: "p-tr",
      lastSyncAt: "2026-10-01T10:00:00Z",
      lastError: null,
      lastReconciliation: null,
      syncing: false,
      autoBookSynced: false,
    });
    renderEdit(TR_PORTFOLIO);
    fireEvent.click(screen.getByRole("button", { name: m.edit }));
    const card = (await screen.findByText(m.trSectionTitle)).closest("section")!;
    expect(await within(card).findByText(m.connectionConnected)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /Sync now/ })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "More options" })).toBeInTheDocument();
    // Disconnect / re-import live in the ⋯ menu now, not as inline buttons.
    expect(within(card).queryByRole("button", { name: "Disconnect" })).toBeNull();
  });

  it("shows 'Not connected' (not 'Connected') when the TR account is bound to another portfolio", async () => {
    getTrConnection.mockResolvedValueOnce({
      status: "connected",
      portfolioId: "some-other-portfolio",
      lastSyncAt: null,
      lastError: null,
      lastReconciliation: null,
      syncing: false,
      autoBookSynced: false,
    });
    renderEdit(TR_PORTFOLIO);
    fireEvent.click(screen.getByRole("button", { name: m.edit }));
    const card = (await screen.findByText(m.trSectionTitle)).closest("section")!;
    await waitFor(() =>
      expect(within(card).getByText(messages.TradeRepublic.boundElsewhere)).toBeInTheDocument(),
    );
    expect(within(card).getByText(m.connectionNotConnected)).toBeInTheDocument();
    expect(within(card).queryByText(m.connectionConnected)).toBeNull();
  });

  it("offers a fresh IBKR connect form when another portfolio owns the connection", async () => {
    const ibkr = messages.InteractiveBrokers;
    getIbkrConnection.mockResolvedValueOnce({
      status: "connected",
      portfolioId: "some-other-portfolio",
      flexAccountId: "test-account",
      lastSyncAt: null,
      lastError: null,
      lastReconciliation: null,
      syncing: false,
      autoBookSynced: false,
    });
    renderEdit({
      ...TR_PORTFOLIO,
      id: "p-ibkr",
      name: "IBKR Portfolio",
      brokerage: "Interactive Brokers",
    });
    fireEvent.click(screen.getByRole("button", { name: m.edit }));
    const card = (await screen.findByText(ibkr.sectionTitle)).closest("section")!;
    expect(await within(card).findByRole("note")).toHaveTextContent(ibkr.boundElsewhere);
    expect(within(card).getByText(m.connectionNotConnected)).toBeInTheDocument();
    expect(within(card).queryByText(m.connectionConnected)).not.toBeInTheDocument();
    expect(within(card).getByLabelText(ibkr.flexToken)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: ibkr.connect })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: ibkr.syncNow })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "More options" })).not.toBeInTheDocument();
  });

  it("does not offer the TR connection for a TR child account (Kinderdepot)", async () => {
    renderEdit({
      id: "p-tr-kid",
      name: "TR Kinderdepot",
      baseCurrency: "EUR",
      accountHolderId: "h-kid",
      portfolioType: "child",
      brokerage: "Trade Republic",
      accountNumber: null,
      iban: null,
      cashCounted: false,
      allowNegativeCash: false,
      documentRetention: false,
      taxAllowanceAnnual: null,
      country: null,
    });
    fireEvent.click(screen.getByRole("button", { name: m.edit }));

    // The connect section is suppressed and an explanatory note is shown instead.
    expect(screen.getByText(m.trChildUnsupported)).toBeInTheDocument();
    expect(screen.queryByText(m.trSectionTitle)).not.toBeInTheDocument();
    expect(getTrConnection).not.toHaveBeenCalled();
  });

  it("closes the dialog after saving a TR child account (no TR section to keep open)", async () => {
    renderEdit({
      id: "p-tr-kid",
      name: "TR Kinderdepot",
      baseCurrency: "EUR",
      accountHolderId: "h-kid",
      portfolioType: "child",
      brokerage: "Trade Republic",
      accountNumber: null,
      iban: null,
      cashCounted: false,
      allowNegativeCash: false,
      documentRetention: false,
      taxAllowanceAnnual: null,
      country: null,
    });
    fireEvent.click(screen.getByRole("button", { name: m.edit }));

    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() =>
      expect(updatePortfolio).toHaveBeenCalledWith("p-tr-kid", expect.anything()),
    );
    // Dialog closed — the name field and Save button are gone.
    await waitFor(() => expect(screen.queryByLabelText(m.name)).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: m.save })).not.toBeInTheDocument();
  });

  it("closes the dialog after saving a standard TR account in edit mode", async () => {
    renderEdit({
      id: "p-tr",
      name: "TR Portfolio",
      baseCurrency: "EUR",
      accountHolderId: null,
      portfolioType: "standard",
      brokerage: "Trade Republic",
      accountNumber: null,
      iban: null,
      cashCounted: false,
      allowNegativeCash: false,
      documentRetention: false,
      taxAllowanceAnnual: null,
      country: null,
    });
    fireEvent.click(screen.getByRole("button", { name: m.edit }));

    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(updatePortfolio).toHaveBeenCalledWith("p-tr", expect.anything()));
    // Dialog closes after saving in edit mode (TR section only stays for create-then-connect).
    await waitFor(() => expect(screen.queryByLabelText(m.name)).not.toBeInTheDocument());
    expect(screen.queryByText(m.trSectionTitle)).not.toBeInTheDocument();
  });

  it("does not show the TR section for a non-TR portfolio", async () => {
    renderEdit({
      id: "p1",
      name: "Stockbit",
      baseCurrency: "IDR",
      accountHolderId: null,
      portfolioType: "standard",
      brokerage: "Stockbit",
      accountNumber: null,
      iban: null,
      cashCounted: false,
      allowNegativeCash: false,
      documentRetention: false,
      taxAllowanceAnnual: null,
      country: null,
    });
    fireEvent.click(screen.getByRole("button", { name: m.edit }));

    expect(screen.queryByText(m.trSectionTitle)).not.toBeInTheDocument();
    expect(getTrConnection).not.toHaveBeenCalled();
  });

  it("does not fetch the TR connection until the dialog is opened", async () => {
    renderEdit({
      id: "p-tr",
      name: "TR Portfolio",
      baseCurrency: "EUR",
      accountHolderId: null,
      portfolioType: "standard",
      brokerage: "Trade Republic",
      accountNumber: null,
      iban: null,
      cashCounted: false,
      allowNegativeCash: false,
      documentRetention: false,
      taxAllowanceAnnual: null,
      country: null,
    });
    // Dialog is closed on mount — the fetch must be gated on `open`.
    expect(getTrConnection).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: m.edit }));
    await waitFor(() => expect(getTrConnection).toHaveBeenCalled());
  });

  // ---------------------------------------------------------------------------
  // FSA allocation helper tests
  // ---------------------------------------------------------------------------

  it("shows the FSA allocation helper when a holder with sibling portfolios is selected", async () => {
    // Holder "FSA Holder" has a €1,000 cap; one sibling portfolio has €600 FSA allocated.
    listAccountHolders.mockResolvedValue([
      {
        id: "h-fsa",
        userId: "u1",
        name: "FSA Holder",
        type: "self",
        birthYear: null,
        taxAllowanceAnnual: "1000",
        capitalGainsTaxRate: null,
        churchTax: null,
        taxResidence: null,
        sortOrder: 0,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    listPortfolios.mockResolvedValue([
      {
        id: "p-sibling",
        name: "Depot A",
        baseCurrency: "EUR",
        accountHolderId: "h-fsa",
        portfolioType: "standard",
        brokerage: null,
        accountNumber: null,
        cashCounted: false,
        allowNegativeCash: false,
        documentRetention: false,
        taxAllowanceAnnual: "600",
        country: null,
        userId: "u1",
      } as unknown as Portfolio,
    ]);

    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));

    // Wait for holders to load (from open), then select the holder.
    await (await holderOptions()).findByRole("option", { name: /FSA Holder/ });
    fireEvent.change(screen.getByLabelText(m.accountHolder), { target: { value: "h-fsa" } });

    // Helper text should show the sibling allocation vs. cap.
    await waitFor(() =>
      expect(screen.getByText(/€600 of €1000 cap allocated/)).toBeInTheDocument(),
    );
    // Remaining should be €400 (1000 - 600 = 400).
    expect(screen.getByText(/€400 left/)).toBeInTheDocument();
  });

  it("shows the over-allocation warning when entered FSA would exceed the holder cap", async () => {
    listAccountHolders.mockResolvedValue([
      {
        id: "h-fsa2",
        userId: "u1",
        name: "Over Holder",
        type: "self",
        birthYear: null,
        taxAllowanceAnnual: "1000",
        capitalGainsTaxRate: null,
        churchTax: null,
        taxResidence: null,
        sortOrder: 0,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    // Sibling already has €600 allocated; typing €500 more pushes total to €1,100.
    listPortfolios.mockResolvedValue([
      {
        id: "p-sib2",
        name: "Depot B",
        baseCurrency: "EUR",
        accountHolderId: "h-fsa2",
        portfolioType: "standard",
        brokerage: null,
        accountNumber: null,
        cashCounted: false,
        allowNegativeCash: false,
        documentRetention: false,
        taxAllowanceAnnual: "600",
        country: null,
        userId: "u1",
      } as unknown as Portfolio,
    ]);

    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));

    await (await holderOptions()).findByRole("option", { name: /Over Holder/ });
    fireEvent.change(screen.getByLabelText(m.accountHolder), { target: { value: "h-fsa2" } });

    // Wait for sibling portfolios to resolve (the helper appears first).
    await waitFor(() =>
      expect(screen.getByText(/€600 of €1000 cap allocated/)).toBeInTheDocument(),
    );

    // Enter a value that pushes the total over €1,000.
    fireEvent.change(screen.getByLabelText(m.taxAllowanceAnnual), { target: { value: "500" } });

    // The over-allocation warning should replace the helper.
    await waitFor(() =>
      expect(screen.getByText(/Total allocation exceeds the €1000 cap/)).toBeInTheDocument(),
    );
    // Normal helper text should be gone.
    expect(screen.queryByText(/€400 left/)).not.toBeInTheDocument();
  });

  it("shows the reconnect form for an expired connection (not a stuck loading spinner)", async () => {
    getTrConnection.mockResolvedValueOnce({
      status: "expired" as const,
      portfolioId: "p-tr",
      lastSyncAt: null,
      lastError: null,
      lastReconciliation: null,
      syncing: false,
      autoBookSynced: false,
    });
    renderEdit({
      id: "p-tr",
      name: "TR Portfolio",
      baseCurrency: "EUR",
      accountHolderId: null,
      portfolioType: "standard",
      brokerage: "Trade Republic",
      accountNumber: null,
      iban: null,
      cashCounted: false,
      allowNegativeCash: false,
      documentRetention: false,
      taxAllowanceAnnual: null,
      country: null,
    });
    fireEvent.click(screen.getByRole("button", { name: m.edit }));

    // The expired status resolves into the renew action (the form is behind a disclosure)…
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: messages.TradeRepublic.renew }),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByLabelText(messages.TradeRepublic.phone)).not.toBeInTheDocument();
    // …and the loading placeholder is gone (not stuck).
    expect(screen.queryByText(m.trLoading)).not.toBeInTheDocument();
  });

  // Regression test for #472: the submit button stays visible while scrolling a long
  // form. Was a `.sticky` div inside the Sheet; the overlay chrome migration (#625)
  // replaced that with DialogContent's own footer slot (a flex sibling of the
  // scrollable body, not part of it) — same guarantee, different mechanism.
  it("keeps the submit button in DialogContent's persistent footer, not the scrollable body", () => {
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));
    const submitBtn = screen.getByRole("button", { name: m.create });
    expect(submitBtn.closest('[data-slot="dialog-footer"]')).not.toBeNull();
  });

  // Regression test for #472: FSA helper is not rendered on mount when no holder is selected
  it("does not render the FSA helper on mount when no holder is selected", async () => {
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: m.new }));
    // Wait for async calls (holders/sibling portfolios) to resolve
    await waitFor(() => expect(listAccountHolders).toHaveBeenCalled());
    expect(screen.queryByText(/across/)).toBeNull();
  });

  describe("overlay chrome (#625 migration)", () => {
    it("renders as a DialogContent sized md, not the old unconditional bottom Sheet", () => {
      renderCreate();
      fireEvent.click(screen.getByRole("button", { name: m.new }));
      const content = screen.getByRole("dialog");
      expect(content.className).toContain("md:max-w-[600px]");
      // Full-screen-on-mobile geometry (the default) — was a Sheet at every width.
      expect(content.className).toContain("inset-0");
      expect(content.className).toContain("md:rounded-xl");
    });

    it("shows the mobile back-chevron header with the create/edit title", () => {
      renderCreate();
      fireEvent.click(screen.getByRole("button", { name: m.new }));
      expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
      // Two headings legitimately exist: the visible mobile h1 and the accessible
      // DialogTitle shown at md:+ — see dialog.test.tsx for why there are two.
      expect(screen.getAllByRole("heading", { name: m.createTitle }).length).toBeGreaterThan(0);
    });

    it("keeps the delete-confirm flow in the scrollable body, separate from the pinned primary button", async () => {
      renderEdit();
      fireEvent.click(screen.getByRole("button", { name: m.edit }));
      await waitFor(() => expect(listAccountHolders).toHaveBeenCalled());

      fireEvent.click(screen.getByRole("button", { name: m.delete }));
      const confirmBtn = await screen.findByRole("button", { name: m.confirmDelete });
      expect(confirmBtn.closest('[data-slot="dialog-footer"]')).toBeNull();
    });
  });
});
