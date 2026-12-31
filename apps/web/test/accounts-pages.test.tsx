import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AccountHolder, Portfolio, TxSource } from "@portfolio/api-client";
import messages from "../messages/en.json";

const push = vi.fn();
const refresh = vi.fn();
let searchParams = new URLSearchParams();
const toastMock = { saved: vi.fn(), failed: vi.fn(), done: vi.fn() };
const apiMock = {
  createAccountHolder: vi.fn(),
  updateAccountHolder: vi.fn(),
  deleteAccountHolder: vi.fn(),
  createPortfolio: vi.fn(),
  updatePortfolio: vi.fn(),
  deletePortfolio: vi.fn(),
  getTrConnection: vi.fn(),
  getIbkrConnection: vi.fn(),
};

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, refresh }),
  usePathname: () => "/accounts",
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => searchParams }));
vi.mock("@/lib/api", () => ({ useApiClient: () => apiMock }));
vi.mock("@/components/ui/save-toast", () => ({ useSaveToast: () => toastMock }));

import { buildAccountsModel } from "../src/lib/accounts/model";
import { AccountsPageView } from "../src/components/accounts/accounts-page-view";
import {
  AddDepotDialog,
  AddPersonDialog,
  AssignOwnerDialog,
} from "../src/components/accounts/accounts-dialogs";
import {
  DepotAccounting,
  DepotAllowanceBox,
  DepotConnection,
  DepotDeleteLine,
  DepotDetails,
  changedDetails,
} from "../src/components/accounts/depot-sections";
import {
  HolderDeleteLine,
  HolderDetailsBox,
  HolderFsaBox,
  HolderTaxProfile,
} from "../src/components/accounts/holder-sections";
import { formatSyncDate } from "../src/components/accounts/format";

const holder = (id: string, over: Partial<AccountHolder> = {}): AccountHolder => ({
  id,
  userId: "u",
  name: `Person ${id}`,
  type: "self",
  birthYear: null,
  taxAllowanceAnnual: "1000",
  capitalGainsTaxRate: null,
  churchTax: false,
  taxResidence: "DE",
  sortOrder: 0,
  createdAt: "2026-01-01T00:00:00Z",
  ...over,
});

const pf = (id: string, over: Partial<Portfolio> = {}): Portfolio => ({
  id,
  userId: "u",
  name: `Depot ${id}`,
  baseCurrency: "EUR",
  accountHolderId: null,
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
  transactionCount: 3,
  ...over,
});

function intl(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const sources = (over: Partial<Record<TxSource, number>> = {}): Record<TxSource, number> => ({
  screenshot: 0,
  csv: 0,
  manual: 0,
  pytr: 0,
  pdf: 0,
  ibkr: 0,
  ...over,
});

const holders = [holder("a"), holder("k", { type: "child", birthYear: 2016, name: "Kid" })];
const portfolios = [
  pf("1", {
    accountHolderId: "a",
    accountHolder: "Person a",
    brokerage: "Trade Republic",
    taxAllowanceAnnual: "800",
  }),
  pf("2", {
    accountHolderId: "a",
    accountHolder: "Person a",
    taxAllowanceAnnual: "300",
    sourceCounts: sources({ csv: 2 }),
  }),
  pf("3", {
    accountHolderId: "k",
    accountHolder: "Kid",
    country: "ID",
    sourceCounts: sources({ manual: 1, pdf: 1 }),
  }),
  pf("4", { name: "Loose", sourceCounts: sources({ manual: 3 }) }),
  pf("5", { accountHolderId: "k", accountHolder: "Kid", sourceCounts: sources({ pytr: 2 }) }),
];
const model = buildAccountsModel({
  portfolios,
  holders,
  values: new Map([
    ["1", "600"],
    ["2", "300"],
    ["3", "100"],
  ]),
  householdTotal: "1000",
  tr: {
    status: "expired",
    portfolioId: "1",
    lastSyncAt: "2026-11-28T08:00:00Z",
    lastError: null,
    lastReconciliation: null,
    syncing: false,
    autoBookSynced: false,
  },
  ibkr: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  searchParams = new URLSearchParams();
  window.history.replaceState(null, "", "/en/accounts");
});

describe("AccountsPageView", () => {
  const view = (origin: "settings" | null = null) =>
    intl(
      <AccountsPageView
        model={model}
        holders={holders}
        currency="EUR"
        fxMissingCurrencies={[]}
        origin={origin}
      />,
    );

  it("goes back to Holdings, or to Settings when it came from there", () => {
    const { unmount } = view();
    expect(screen.getByRole("link", { name: "Back to Holdings" })).toHaveAttribute(
      "href",
      "/holdings",
    );
    unmount();
    view("settings");
    expect(screen.getByRole("link", { name: "Back to Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    // Links into the depot and holder pages keep the origin.
    const holderLinks = screen
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"))
      .filter((h) => h?.startsWith("/accounts/holder/"));
    expect(holderLinks).toContain("/accounts/holder/a?from=settings");
  });

  it("lists what needs attention, each with its action", () => {
    view();
    const strip = screen.getByRole("region", { name: "Needs attention" });
    expect(within(strip).getByText("Trade Republic login expired")).toBeInTheDocument();
    expect(within(strip).getByRole("link", { name: "Renew" })).toHaveAttribute(
      "href",
      "/accounts/depot/1#connection",
    );
    expect(
      within(strip).getByText("Person a's allowance is €100 over the cap"),
    ).toBeInTheDocument();
    expect(within(strip).getByRole("link", { name: "Fix" })).toHaveAttribute(
      "href",
      "/accounts/holder/a",
    );
    expect(within(strip).getByText("Loose has no owner")).toBeInTheDocument();
  });

  it("shows people with totals and their depots, and a quiet No owner group", () => {
    view();
    expect(screen.getByRole("heading", { name: "Accounts", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("2 people · 5 depots")).toBeInTheDocument();
    expect(screen.getByText("€1,000.00")).toBeInTheDocument();
    expect(screen.getByText("90% of household")).toBeInTheDocument();
    // The row is named by what it shows (name first), so the name contains the visible text.
    expect(screen.getByRole("link", { name: /^Depot 1/ })).toHaveAttribute(
      "href",
      "/accounts/depot/1#connection",
    );
    expect(screen.getAllByText("No owner").length).toBeGreaterThan(0);
    expect(screen.getByText("How the depots update")).toBeInTheDocument();
  });

  it("shows per-depot source states and splits non-zero update counts in Household", () => {
    view();
    expect(
      within(screen.getByRole("link", { name: /Depot 2/ })).getByText("Import only"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("link", { name: /Depot 3/ })).getByText("Imports and by hand"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("link", { name: /Loose/ })).getByText("Entered by hand"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("link", { name: /Depot 5/ })).getByText("Not connected"),
    ).toBeInTheDocument();

    const updatesHeading = screen.getByRole("heading", { name: "How the depots update" });
    const updatesList = updatesHeading.nextElementSibling as HTMLElement;
    expect(within(updatesList).getByText("Login expired")).toBeInTheDocument();
    expect(within(updatesList).getByText("Import only")).toBeInTheDocument();
    expect(within(updatesList).getByText("Entered by hand")).toBeInTheDocument();
    expect(within(updatesList).getByText("Imports and by hand")).toBeInTheDocument();
    expect(within(updatesList).getByText("Not connected")).toBeInTheDocument();
    expect(within(updatesList).queryByText("Synced automatically")).not.toBeInTheDocument();
    expect(within(updatesList).queryByText("Awaiting approval")).not.toBeInTheDocument();
  });

  it("opens Add person and Add depot (for a person) through the URL", () => {
    const first = view();
    fireEvent.click(screen.getByRole("button", { name: "Add person" }));
    expect(window.location.search).toBe("?sheet=add-person");
    expect(screen.getByRole("dialog", { name: "Add person" })).toBeInTheDocument();
    first.unmount();
    window.history.replaceState(null, "", "/en/accounts");

    const second = view();
    fireEvent.click(screen.getByRole("button", { name: "Add depot for Kid" }));
    expect(window.location.search).toBe("?sheet=add-depot&person=k");
    expect(screen.getByRole("radio", { name: /Kid/ })).toBeChecked();
    second.unmount();
    window.history.replaceState(null, "", "/en/accounts");

    view();
    fireEvent.click(screen.getAllByRole("button", { name: "Assign" })[0]!);
    expect(window.location.search).toBe("?sheet=assign&depot=4");
  });

  it("closing a dialog clears it from the URL", () => {
    searchParams = new URLSearchParams("sheet=add-person");
    window.history.replaceState(null, "", "/en/accounts?sheet=add-person");
    view();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(window.location.search).toBe("");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("draws the dialog the URL names", () => {
    searchParams = new URLSearchParams("sheet=assign&depot=4");
    view();
    expect(screen.getByRole("dialog", { name: "Who owns Loose?" })).toBeInTheDocument();
  });
});

describe("Add and assign dialogs", () => {
  it("Add person creates the person and lands on their page", async () => {
    apiMock.createAccountHolder.mockResolvedValue({ id: "new" });
    const onOpenChange = vi.fn();
    intl(<AddPersonDialog open onOpenChange={onOpenChange} origin="settings" />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Ada " } });
    fireEvent.click(screen.getByRole("radio", { name: "Child" }));
    fireEvent.change(screen.getByLabelText("Birth year"), { target: { value: "1899" } });
    expect(screen.getByText("Enter a year between 1900 and 2100.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create person" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Birth year"), { target: { value: "2019" } });
    fireEvent.click(screen.getByRole("button", { name: "Create person" }));
    await waitFor(() =>
      expect(apiMock.createAccountHolder).toHaveBeenCalledWith({
        name: "Ada",
        type: "child",
        birthYear: 2019,
      }),
    );
    expect(toastMock.done).toHaveBeenCalledWith("Person created");
    expect(push).toHaveBeenCalledWith("/accounts/holder/new?from=settings");
  });

  it("Add depot offers CHF as a base currency", () => {
    intl(
      <AddDepotDialog
        open
        onOpenChange={() => {}}
        holders={holders}
        personId="k"
        defaultCurrency="EUR"
        origin={null}
      />,
    );
    const select = screen.getByLabelText(messages.PortfolioForm.currency);
    expect(within(select).getByRole("option", { name: "CHF" })).toBeInTheDocument();
  });

  it("Add depot preselects the person and creates the depot", async () => {
    apiMock.createPortfolio.mockResolvedValue({ id: "d9" });
    intl(
      <AddDepotDialog
        open
        onOpenChange={() => {}}
        holders={holders}
        personId="k"
        defaultCurrency="EUR"
        origin={null}
      />,
    );
    expect(screen.getByRole("radio", { name: /Kid/ })).toBeChecked();
    fireEvent.change(screen.getByLabelText("Portfolio name"), { target: { value: "Savings" } });
    fireEvent.click(screen.getByRole("switch", { name: "Cash is part of this portfolio" }));
    fireEvent.click(screen.getByRole("button", { name: "Create depot" }));
    await waitFor(() =>
      expect(apiMock.createPortfolio).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Savings",
          accountHolderId: "k",
          baseCurrency: "EUR",
          cashCounted: true,
        }),
      ),
    );
    expect(toastMock.done).toHaveBeenCalledWith("Depot created");
    expect(push).toHaveBeenCalledWith("/accounts/depot/d9");
  });

  it("Add depot can name a new person in place", async () => {
    apiMock.createAccountHolder.mockResolvedValue({ id: "p2" });
    apiMock.createPortfolio.mockResolvedValue({ id: "d2" });
    intl(
      <AddDepotDialog
        open
        onOpenChange={() => {}}
        holders={holders}
        personId={null}
        defaultCurrency="EUR"
        origin={null}
      />,
    );
    // Two people: nothing preselected.
    expect(screen.getByRole("button", { name: "Create depot" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Add a person" }));
    fireEvent.change(screen.getByLabelText("Name of the new person"), {
      target: { value: "Bo" },
    });
    fireEvent.change(screen.getByLabelText("Portfolio name"), { target: { value: "Bo's" } });
    fireEvent.click(screen.getByRole("button", { name: "Create depot" }));
    await waitFor(() => expect(apiMock.createPortfolio).toHaveBeenCalled());
    expect(apiMock.createAccountHolder).toHaveBeenCalledWith({ name: "Bo", type: "other" });
    expect(apiMock.createPortfolio.mock.calls[0]![0].accountHolderId).toBe("p2");
  });

  it("a failed create keeps the dialog open with an error", async () => {
    apiMock.createAccountHolder.mockRejectedValue(new Error("x"));
    const onOpenChange = vi.fn();
    intl(<AddPersonDialog open onOpenChange={onOpenChange} origin={null} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada" } });
    fireEvent.click(screen.getByRole("button", { name: "Create person" }));
    expect(await screen.findByText("Could not create it. Please try again.")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("Assign sets the owner and offers Undo", async () => {
    apiMock.updatePortfolio.mockResolvedValue({});
    intl(
      <AssignOwnerDialog
        open
        onOpenChange={() => {}}
        depot={{ id: "4", name: "Loose" }}
        holders={holders}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: /Person a/ }));
    fireEvent.click(screen.getByRole("button", { name: "Assign" }));
    await waitFor(() =>
      expect(apiMock.updatePortfolio).toHaveBeenCalledWith("4", { accountHolderId: "a" }),
    );
    const undo = toastMock.saved.mock.calls[0]![0] as () => void;
    undo();
    await waitFor(() =>
      expect(apiMock.updatePortfolio).toHaveBeenCalledWith("4", { accountHolderId: null }),
    );
  });
});

describe("depot page sections", () => {
  const depot = portfolios[0]!;

  it("switches save at once and refresh the page", async () => {
    apiMock.updatePortfolio.mockResolvedValue({});
    intl(<DepotAccounting portfolio={depot} showFsa lead={false} />);
    fireEvent.click(screen.getByRole("switch", { name: "Cash is part of this portfolio" }));
    await waitFor(() =>
      expect(apiMock.updatePortfolio).toHaveBeenCalledWith("1", { cashCounted: true }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    // The negative-cash option appears with cash inside.
    expect(screen.getByRole("switch", { name: "Allow transient negative cash" })).toBeVisible();
    expect(toastMock.saved).toHaveBeenCalled();
  });

  it("the FSA field saves on Enter and rejects an invalid amount", async () => {
    apiMock.updatePortfolio.mockResolvedValue({});
    intl(<DepotAccounting portfolio={depot} showFsa lead />);
    const field = screen.getByLabelText("Freistellungsauftrag (FSA)");
    fireEvent.change(field, { target: { value: "-5" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.getByText("Enter an amount of 0 or more.")).toBeInTheDocument();
    expect(apiMock.updatePortfolio).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() =>
      expect(apiMock.updatePortfolio).toHaveBeenCalledWith("1", { taxAllowanceAnnual: null }),
    );
  });

  it("the cash rate field saves a rate, clears to null and rejects an invalid value", async () => {
    apiMock.updatePortfolio.mockResolvedValue({});
    intl(<DepotAccounting portfolio={depot} showFsa={false} lead />);
    const field = screen.getByLabelText("Interest rate on cash");
    for (const invalid of ["-1", "101", "abc"]) {
      fireEvent.change(field, { target: { value: invalid } });
      fireEvent.keyDown(field, { key: "Enter" });
      expect(screen.getByText("Enter a rate between 0 and 100.")).toBeInTheDocument();
    }
    expect(apiMock.updatePortfolio).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "2.5" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() =>
      expect(apiMock.updatePortfolio).toHaveBeenCalledWith("1", { cashInterestRatePct: "2.5" }),
    );
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() =>
      expect(apiMock.updatePortfolio).toHaveBeenCalledWith("1", { cashInterestRatePct: null }),
    );
  });

  it("depot details save only what changed, with Undo", async () => {
    apiMock.updatePortfolio.mockResolvedValue({});
    intl(<DepotDetails portfolio={depot} holders={holders} />);
    expect(screen.getByText(/Person a · Trade Republic · EUR · Germany/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    // No "No holder" choice for a depot that has an owner.
    expect(
      within(screen.getByLabelText("Account holder")).queryByText("No owner"),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Portfolio name"), { target: { value: "Renamed" } });
    fireEvent.change(screen.getByLabelText("IBAN"), { target: { value: " DE00 " } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(apiMock.updatePortfolio).toHaveBeenCalledWith("1", {
        name: "Renamed",
        iban: "DE00",
      }),
    );
    (toastMock.saved.mock.calls[0]![0] as () => void)();
    await waitFor(() =>
      expect(apiMock.updatePortfolio).toHaveBeenCalledWith("1", { name: "Depot 1", iban: null }),
    );
  });

  it("depot details form keeps every field cell top-aligned and spans the hint fields at desk", () => {
    const { container } = intl(<DepotDetails portfolio={depot} holders={holders} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    const grid = container.querySelector("form > div.grid");
    expect(grid).not.toBeNull();
    const cells = Array.from(grid!.children);
    expect(cells).toHaveLength(8);
    for (const cell of cells) {
      expect(cell).toHaveClass("content-start");
    }
    expect(cells[6]).toHaveClass("desk:col-start-1", "desk:col-span-2");
    expect(cells[7]).toHaveClass("desk:col-span-2");
  });

  it("changedDetails compares nulls and empties alike", () => {
    const base = {
      brokerage: null,
      name: "A",
      accountHolderId: "a",
      accountNumber: null,
      iban: null,
      baseCurrency: "EUR",
      country: "DE",
      cryptoTaxVenue: null,
    };
    expect(changedDetails(base, { ...base })).toEqual({});
    expect(changedDetails(base, { ...base, country: null })).toEqual({ country: null });
  });

  it("the allowance box links to the owner, or to Assign without one", () => {
    const { unmount } = intl(
      <DepotAllowanceBox
        holder={{ id: "a", name: "Person a" }}
        allocation={model.people[0]!.fsa}
        portfolioId="1"
        origin={null}
      />,
    );
    expect(screen.getByText("€1,100 of €1,000 cap allocated · €100 over the cap")).toBeVisible();
    expect(screen.getByRole("link", { name: "Spread the allowance" })).toHaveAttribute(
      "href",
      "/accounts/holder/a",
    );
    unmount();
    intl(<DepotAllowanceBox holder={null} allocation={null} portfolioId="4" origin={null} />);
    expect(screen.getByRole("link", { name: "Assign" })).toHaveAttribute(
      "href",
      "/accounts?sheet=assign&depot=4",
    );
  });

  it("a Trade Republic child depot gets the note instead of a connection", () => {
    intl(
      <DepotConnection
        portfolio={{ ...depot, portfolioType: "child" }}
        initialTr={null}
        initialIbkr={null}
      />,
    );
    expect(screen.getByText(/can't sync child accounts/)).toBeInTheDocument();
  });

  it("a depot without a broker has no connection box", () => {
    const { container } = intl(
      <DepotConnection portfolio={portfolios[1]!} initialTr={null} initialIbkr={null} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("deleting a depot confirms, then lands on Accounts with the toast", async () => {
    apiMock.deletePortfolio.mockResolvedValue(undefined);
    intl(<DepotDeleteLine portfolio={depot} origin="settings" />);
    fireEvent.click(screen.getByRole("button", { name: "Delete portfolio" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(apiMock.deletePortfolio).toHaveBeenCalledWith("1"));
    expect(toastMock.done).toHaveBeenCalledWith("Depot deleted");
    expect(push).toHaveBeenCalledWith("/accounts?from=settings");
  });
});

describe("holder page sections", () => {
  const person = model.people[0]!;

  it("shows the cap, the over-allocation warning and an editable row per FSA depot", async () => {
    apiMock.updatePortfolio.mockResolvedValue({});
    intl(<HolderFsaBox allocation={person.fsa} depots={person.depots} year={2026} origin={null} />);
    expect(
      screen.getByRole("heading", { name: "Freistellungsauftrag across depots · 2026" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Over the cap")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Lower one depot by €100.");
    const field = screen.getByLabelText("FSA for Depot 2");
    fireEvent.change(field, { target: { value: "200" } });
    fireEvent.blur(field);
    await waitFor(() =>
      expect(apiMock.updatePortfolio).toHaveBeenCalledWith("2", { taxAllowanceAnnual: "200" }),
    );
  });

  it("lists depots without an FSA as such, and plain depots when none can carry one", () => {
    const kid = model.people[1]!;
    intl(<HolderFsaBox allocation={null} depots={kid.depots} year={2026} origin={null} />);
    expect(screen.getByRole("link", { name: "Depot 3" })).toHaveAttribute(
      "href",
      "/accounts/depot/3",
    );
  });

  it("the tax profile is a form: Save sends it, Undo restores it", async () => {
    apiMock.updateAccountHolder.mockResolvedValue({});
    intl(<HolderTaxProfile holder={holders[0]!} />);
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Capital gains tax rate"), {
      target: { value: "2" },
    });
    expect(screen.getByText("Enter a rate between 0 and 1.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Capital gains tax rate"), {
      target: { value: "0.26375" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(apiMock.updateAccountHolder).toHaveBeenCalledWith("a", {
        taxResidence: "DE",
        taxAllowanceAnnual: "1000",
        capitalGainsTaxRate: "0.26375",
        churchTax: false,
      }),
    );
    (toastMock.saved.mock.calls[0]![0] as () => void)();
    await waitFor(() =>
      expect(apiMock.updateAccountHolder).toHaveBeenLastCalledWith(
        "a",
        expect.objectContaining({ capitalGainsTaxRate: null }),
      ),
    );
  });

  it("name and type save as they change; a child gets a birth year field", async () => {
    apiMock.updateAccountHolder.mockResolvedValue({});
    intl(<HolderDetailsBox holder={holders[0]!} />);
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "  " } });
    fireEvent.blur(name);
    expect(screen.getByText("Enter a name.")).toBeInTheDocument();
    fireEvent.change(name, { target: { value: "New name" } });
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() =>
      expect(apiMock.updateAccountHolder).toHaveBeenCalledWith("a", { name: "New name" }),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Child" }));
    await waitFor(() =>
      expect(apiMock.updateAccountHolder).toHaveBeenCalledWith("a", { type: "child" }),
    );
    expect(screen.getByLabelText("Birth year")).toBeInTheDocument();
  });

  it("deleting a person says their depots stay", async () => {
    apiMock.deleteAccountHolder.mockResolvedValue(undefined);
    intl(<HolderDeleteLine holder={holders[0]!} depotCount={2} origin={null} />);
    expect(screen.getByText(/Person a's 2 depots and their transactions stay/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete Person a" }));
    // The confirm says it once, briefly; the long line stays on the page.
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Their depots and transactions stay, without an owner, until you assign one.",
    );
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(apiMock.deleteAccountHolder).toHaveBeenCalledWith("a"));
    expect(toastMock.done).toHaveBeenCalledWith("Person deleted");
    expect(push).toHaveBeenCalledWith("/accounts");
  });
});

describe("formatSyncDate", () => {
  it("drops the year within the current year", () => {
    const now = new Date("2026-12-06T00:00:00Z");
    expect(formatSyncDate("2026-11-28T08:00:00Z", "en", now)).toBe("Nov 28");
    expect(formatSyncDate("2025-11-28T08:00:00Z", "en", now)).toBe("Nov 28, 2025");
    expect(formatSyncDate(null, "en", now)).toBeNull();
    expect(formatSyncDate("nope", "en", now)).toBeNull();
  });
});
