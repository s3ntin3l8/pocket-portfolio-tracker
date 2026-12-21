import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import {
  AddTransactionForm,
  type AddTransactionClient,
} from "../src/components/add-transaction-form";
import { ApiError, type Instrument, type SourceSummary } from "@portfolio/api-client";
import { useTransactionForm } from "../src/components/add-transaction-form/use-transaction-form";
import messages from "../messages/en.json";

const getSourceDocumentUrl = vi.fn(async () => ({
  url: "https://storage.example/settlement.pdf?sig=test",
  filename: "settlement.pdf",
  mimeType: "application/pdf",
}));

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ getSourceDocumentUrl }),
}));

const m = messages.Manage.tx;

const INSTRUMENT: Instrument = {
  id: "i1",
  isin: null,
  wkn: null,
  symbol: "BBCA",
  market: "IDX",
  assetClass: "equity",
  unit: "shares",
  currency: "IDR",
  name: "Bank Central Asia",
};

function makeClient(over: Partial<AddTransactionClient> = {}): AddTransactionClient {
  return {
    searchInstruments: vi.fn(async () => []),
    lookupInstruments: vi.fn(async () => []),
    createInstrument: vi.fn(async () => INSTRUMENT),
    createTransaction: vi.fn(async () => ({}) as never),
    updateTransaction: vi.fn(async () => ({}) as never),
    getGoldSources: vi.fn(async () => [{ market: "ANTAM", label: "Antam buyback" }]),
    listLoans: vi.fn(async () => []),
    ...over,
  };
}

function renderForm(client: AddTransactionClient, onSuccess = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AddTransactionForm client={client} portfolioId="p1" onSuccess={onSuccess} />
    </NextIntlClientProvider>,
  );
  return onSuccess;
}

const EDIT_INITIAL = {
  type: "buy",
  instrumentId: "i1",
  instrument: {
    symbol: "BBCA",
    name: "Bank Central Asia",
    assetClass: "equity",
    unit: "shares",
  },
  quantity: "100",
  price: "9500",
  fees: "0",
  currency: "IDR",
  executedAt: "2026-02-03T00:00:00.000Z",
};

// ---------------------------------------------------------------------------
// UX helpers for the By hand form: pick a type from the type row (Buy, Sell, Savings plan
// in jsdom, which cannot measure) or from the "More" tray; open the "Can't find it? Add a
// custom instrument" / "Sub-type and exchange rate" collapsibles on demand.
// ---------------------------------------------------------------------------

const tb = messages.ByHand;
const TYPE_LABEL: Record<string, string> = { ...messages.TxType, bonus_cash: tb.bonusCash };

/** The "More" pill (its name is the chosen tray type once one is chosen). */
function morePill(): HTMLElement {
  const row = screen.getByRole("group", { name: tb.typeLabel });
  return row.querySelector<HTMLElement>("button[aria-expanded]")!;
}

/** Choose a type the way a user does: its pill in the row, else from the tray. */
function selectType(label: string) {
  if (label === messages.TxType.bonus_cash) label = tb.bonusCash;
  const row = screen.getByRole("group", { name: tb.typeLabel });
  const pill = [...row.querySelectorAll<HTMLElement>("button[aria-pressed]")].find(
    (b) => b.textContent === label && !b.hasAttribute("aria-expanded"),
  );
  if (pill) {
    fireEvent.click(pill);
    return;
  }
  if (morePill().getAttribute("aria-expanded") !== "true") fireEvent.click(morePill());
  const tray = document.getElementById(morePill().getAttribute("aria-controls")!)!;
  const option = [...tray.querySelectorAll<HTMLElement>("button[aria-pressed]")].find(
    (b) => b.textContent === label,
  );
  if (!option) throw new Error(`type "${label}" is not offered`);
  fireEvent.click(option);
}

/** The retired buckets, as the type each one opened on. */
function selectBucket(label: string) {
  const first: Record<string, string> = {
    [m.bucketCash]: TYPE_LABEL.deposit,
    [m.bucketIncome]: TYPE_LABEL.dividend,
    [m.bucketTrade]: TYPE_LABEL.buy,
    [m.bucketTransfer]: TYPE_LABEL.transfer_in,
  };
  selectType(first[label] ?? label);
}

function selectSubType(label: string) {
  selectType(label);
}

function openCustomInstrument() {
  fireEvent.click(screen.getByRole("button", { name: tb.customLink }));
}

/** Fees and tax sit inline now: nothing to open. */
function openExtras() {}

function openAdvanced() {
  fireEvent.click(screen.getByRole("button", { name: tb.advanced }));
}

describe("AddTransactionForm", () => {
  it("creates a new instrument and records a buy", async () => {
    const client = makeClient();
    const onSuccess = renderForm(client);

    // Trade/Buy is the default bucket+type — just reveal the custom-instrument fields.
    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.symbol), {
      target: { value: "bbca" },
    });
    fireEvent.change(screen.getByLabelText(m.name), {
      target: { value: "Bank Central Asia" },
    });
    fireEvent.change(screen.getByLabelText(m.quantity), {
      target: { value: "100" },
    });
    fireEvent.change(screen.getByLabelText(m.price), {
      target: { value: "9500" },
    });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.createInstrument).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "BBCA", // upper-cased
        market: "IDX",
        assetClass: "equity",
        unit: "shares",
        currency: "IDR",
        name: "Bank Central Asia",
      }),
    );
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        type: "buy",
        instrumentId: "i1",
        quantity: "100",
        price: "9500",
        source: "manual",
      }),
    );
  });

  it("records a gold buy via the dedicated gold flow (source + label, no symbol)", async () => {
    const gold: Instrument = {
      ...INSTRUMENT,
      id: "g1",
      symbol: "ANTAM-5G-BAR",
      market: "ANTAM",
      assetClass: "gold",
      unit: "grams",
      name: "Antam 5g bar",
    };
    const client = makeClient({ createInstrument: vi.fn(async () => gold) });
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.kind), { target: { value: "gold" } });

    // The symbol/search fields are replaced by the gold source + label.
    expect(screen.queryByLabelText(m.symbol)).toBeNull();
    await screen.findByRole("option", { name: "Antam buyback" });

    fireEvent.change(screen.getByLabelText(m.goldLabel), {
      target: { value: "Antam 5g bar" },
    });
    fireEvent.change(screen.getByLabelText(m.grams), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(m.pricePerGram), {
      target: { value: "1150000" },
    });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createInstrument).toHaveBeenCalled());
    expect(client.createInstrument).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "ANTAM-5G-BAR", // derived from the label
        market: "ANTAM", // the chosen source's market
        assetClass: "gold",
        unit: "grams",
        name: "Antam 5g bar",
      }),
    );
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        type: "buy",
        instrumentId: "g1",
        quantity: "5", // grams
        price: "1150000",
      }),
    );
  });

  it("defaults the gold symbol to GOLD when no label is given", async () => {
    const client = makeClient();
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.kind), { target: { value: "gold" } });
    await screen.findByRole("option", { name: "Antam buyback" });
    fireEvent.change(screen.getByLabelText(m.grams), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(m.pricePerGram), {
      target: { value: "1150000" },
    });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createInstrument).toHaveBeenCalled());
    expect(client.createInstrument).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "GOLD",
        market: "ANTAM",
        assetClass: "gold",
        unit: "grams",
        name: "Antam buyback", // falls back to the source label
      }),
    );
  });

  it("blocks a non-gold instrument submitted without a symbol", async () => {
    const client = makeClient();
    renderForm(client);

    // Equity is the default kind; leave the symbol empty (never even opening the
    // custom-instrument collapsible — the guard doesn't depend on it being open).
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    // Never opened the custom panel: the message asks for an instrument, on the search field.
    expect(await screen.findByText(tb.invalid.instrument)).toBeInTheDocument();
    expect(screen.getByLabelText(m.instrument)).toHaveAttribute("aria-invalid", "true");
    expect(client.createInstrument).not.toHaveBeenCalled();
    expect(client.createTransaction).not.toHaveBeenCalled();
  });

  it("shows the API's field-level validation message on the offending field", async () => {
    const client = makeClient({
      createTransaction: vi.fn(async () => {
        throw new ApiError(
          400,
          JSON.stringify({
            error: "validation_error",
            issues: [{ path: ["price"], message: "Expected a decimal string" }],
          }),
        );
      }),
    });
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "bbca" } });
    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "Bank Central Asia" } });
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "9500" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    // The message sits under the price field, and the field announces that it is invalid.
    const price = await screen.findByLabelText(m.price);
    await waitFor(() => expect(price).toHaveAttribute("aria-invalid", "true"));
    const describedBy = price.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const message = describedBy ? document.getElementById(describedBy) : null;
    expect(message).toHaveTextContent("Expected a decimal string");
    // A field-level failure replaces the generic banner — the field says it all.
    expect(screen.queryByText(m.error)).toBeNull();
  });

  it("clears a field's validation message once the field is edited", async () => {
    const client = makeClient({
      createTransaction: vi.fn(async () => {
        throw new ApiError(
          400,
          JSON.stringify({
            error: "validation_error",
            issues: [{ path: ["price"], message: "Expected a decimal string" }],
          }),
        );
      }),
    });
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "bbca" } });
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "9500" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    expect(await screen.findByText("Expected a decimal string")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "9600" } });
    await waitFor(() => expect(screen.queryByText("Expected a decimal string")).toBeNull());
  });

  it("keeps the generic banner for a validation issue the form has no field for", async () => {
    const client = makeClient({
      createTransaction: vi.fn(async () => {
        throw new ApiError(
          400,
          JSON.stringify({
            error: "validation_error",
            issues: [{ path: ["type"], message: "Invalid enum value" }],
          }),
        );
      }),
    });
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "bbca" } });
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "9500" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    expect(await screen.findByText(m.error)).toBeInTheDocument();
  });

  it("keeps the generic banner for a tax issue on a form that shows no tax control", async () => {
    // A cash deposit withholds no tax, so the form has no tax control at all. The tax
    // value is still submitted (a legacy deposit may carry one), so the API can answer
    // with a tax issue — and a message published onto a control that is not on screen
    // reaches nobody while the banner is suppressed. The failure has to be visible.
    const client = makeClient({
      createTransaction: vi.fn(async () => {
        throw new ApiError(
          400,
          JSON.stringify({
            error: "validation_error",
            issues: [{ path: ["tax"], message: "Tax must not be negative" }],
          }),
        );
      }),
    });
    renderForm(client);

    selectBucket(messages.Manage.tx.bucketCash);
    expect(screen.queryByLabelText(m.tax)).toBeNull();
    fireEvent.change(screen.getByLabelText(m.amount), { target: { value: "1000000" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-03-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    // The generic banner carries the failure — the field-level path cannot.
    expect(await screen.findByText(m.error)).toBeInTheDocument();
  });

  it("announces a field-level failure and puts the focus on the offending control", async () => {
    const client = makeClient({
      createTransaction: vi.fn(async () => {
        throw new ApiError(
          400,
          JSON.stringify({
            error: "validation_error",
            issues: [{ path: ["price"], message: "Expected a decimal string" }],
          }),
        );
      }),
    });
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "bbca" } });
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "9500" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    // The message is a live region: it is announced when it appears.
    const message = await screen.findByText("Expected a decimal string");
    expect(message).toHaveAttribute("role", "alert");
    // And the focus moves to the control that has to be fixed — the submit button keeps
    // it otherwise, which tells a screen-reader user nothing.
    const price = screen.getByLabelText(m.price);
    await waitFor(() => expect(price).toHaveFocus());
  });

  it("records a cash deposit without an instrument", async () => {
    const client = makeClient();
    renderForm(client);

    selectBucket(messages.Manage.tx.bucketCash);
    // Instrument section is hidden for cash types; Deposit is the Cash bucket's default.
    expect(screen.queryByLabelText(m.symbol)).toBeNull();

    fireEvent.change(screen.getByLabelText(m.amount), {
      target: { value: "5000000" },
    });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-01-15" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createInstrument).not.toHaveBeenCalled();
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        type: "deposit",
        instrumentId: null,
        price: "5000000",
      }),
    );
  });

  it("records a manual adjustment with a negative (signed) amount, hint shown", async () => {
    // 3b remediation: the adjustment's amount IS the signed cash delta the user enters —
    // unlike every other cash type, the sign is not derived from `type`. Confirm the form
    // treats it as a cash type (no instrument) and passes the negative sign straight through.
    const client = makeClient();
    renderForm(client);

    selectBucket(messages.Manage.tx.bucketCash);
    selectSubType(messages.TxType.adjustment);
    expect(screen.queryByLabelText(m.symbol)).toBeNull();
    expect(screen.getByText(m.adjustmentHint)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(m.amount), {
      target: { value: "-26.70" },
    });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-07-08" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        type: "adjustment",
        instrumentId: null,
        price: "-26.70",
      }),
    );
  });

  it("selects an existing instrument from search results", async () => {
    const client = makeClient({
      searchInstruments: vi.fn(async () => [INSTRUMENT]),
    });
    renderForm(client);

    fireEvent.change(screen.getByLabelText(m.instrument), {
      target: { value: "bbca" },
    });
    await waitFor(() => expect(screen.getByRole("button", { name: /BBCA/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /BBCA/ }));

    fireEvent.change(screen.getByLabelText(m.quantity), {
      target: { value: "50" },
    });
    fireEvent.change(screen.getByLabelText(m.price), {
      target: { value: "9000" },
    });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createInstrument).not.toHaveBeenCalled();
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ instrumentId: "i1" }),
    );
  });

  it("auto-fills the new-instrument fields from a market-data match (and opens the custom-instrument fields to show them)", async () => {
    const client = makeClient({
      lookupInstruments: vi.fn(async () => [
        {
          symbol: "AAPL",
          name: "Apple Inc",
          market: "US",
          assetClass: "equity",
          currency: "USD",
          isin: "US0378331005",
          source: "openfigi",
        },
      ]),
    });
    renderForm(client);

    fireEvent.change(screen.getByLabelText(m.instrument), {
      target: { value: "apple" },
    });
    // Debounced market-data lookup surfaces a discovered match.
    const match = await screen.findByRole("button", { name: /Apple Inc/ });
    fireEvent.click(match);

    // Fields are prefilled (and editable) from the discovery result — the custom-instrument
    // collapsible opens automatically so the prefill is actually visible, a deliberate
    // deviation from the design's own demo state machine (which leaves it closed — see the
    // PR description).
    expect(screen.getByLabelText(m.symbol)).toHaveValue("AAPL");
    expect(screen.getByLabelText(m.name)).toHaveValue("Apple Inc");
    expect(screen.getByLabelText(m.currency)).toHaveValue("USD");

    fireEvent.change(screen.getByLabelText(m.quantity), {
      target: { value: "10" },
    });
    fireEvent.change(screen.getByLabelText(m.price), {
      target: { value: "190" },
    });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-04-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createInstrument).toHaveBeenCalled());
    expect(client.createInstrument).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "AAPL",
        market: "US", // the discovered market, not the IDX default
        assetClass: "equity",
        currency: "USD",
        name: "Apple Inc",
        isin: "US0378331005",
      }),
    );
  });

  it("records a crypto buy, stamping the CRYPTO market and units", async () => {
    const client = makeClient();
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.kind), { target: { value: "crypto" } });
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "btc" } });
    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "Bitcoin" } });
    fireEvent.change(screen.getByLabelText(m.currency), { target: { value: "USD" } });
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "0.5" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "65000" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createInstrument).toHaveBeenCalled());
    expect(client.createInstrument).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "BTC", // upper-cased
        market: "CRYPTO",
        assetClass: "crypto",
        unit: "units",
        currency: "USD",
        name: "Bitcoin",
      }),
    );
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ type: "buy", quantity: "0.5", price: "65000" }),
    );
  });

  it("creates a bond instrument with terms — percent-in coupon rate converts to a fraction", async () => {
    const bondInstrument: Instrument = {
      ...INSTRUMENT,
      id: "b1",
      symbol: "SR021T3",
      market: "IDX",
      assetClass: "bond",
      unit: "units",
      name: "Sukuk Negara Ritel seri SR021T3",
      faceValue: "1000000",
      couponRate: "0.0635",
      couponSchedule: "monthly",
      maturityDate: "2027-09-10",
    };
    const client = makeClient({ createInstrument: vi.fn(async () => bondInstrument) });
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.kind), { target: { value: "bond" } });
    fireEvent.change(screen.getByLabelText(m.symbol), {
      target: { value: "sr021t3" },
    });
    fireEvent.change(screen.getByLabelText(m.name), {
      target: { value: "Sukuk Negara Ritel seri SR021T3" },
    });
    fireEvent.change(screen.getByLabelText(m.bondFaceValueLabel), {
      target: { value: "1000000" },
    });
    fireEvent.change(screen.getByLabelText(m.bondCouponRateLabel), {
      target: { value: "6.35" },
    });
    fireEvent.change(screen.getByLabelText(m.bondCouponSchedule), {
      target: { value: "monthly" },
    });
    fireEvent.change(screen.getByLabelText(m.bondMaturityDate), {
      target: { value: "2027-09-10" },
    });
    fireEvent.change(screen.getByLabelText(m.quantity), {
      target: { value: "10" },
    });
    fireEvent.change(screen.getByLabelText(m.price), {
      target: { value: "1000000" },
    });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createInstrument).toHaveBeenCalled());
    // The percent→fraction inverse is the assertion that matters: typing "6.35" in the
    // percent-labeled field must send couponRate "0.0635", not "6.35" or "635".
    expect(client.createInstrument).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "SR021T3",
        assetClass: "bond",
        unit: "units",
        faceValue: "1000000",
        couponRate: "0.0635",
        couponSchedule: "monthly",
        maturityDate: "2027-09-10",
      }),
    );
  });

  it("records a bond coupon against a new instrument (no quantity/fees)", async () => {
    const client = makeClient();
    renderForm(client);

    selectBucket(messages.Manage.tx.bucketIncome);
    selectSubType(messages.TxType.coupon);
    // Coupon is instrument income, not cash — the instrument section stays.
    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.symbol), {
      target: { value: "sr021" },
    });
    fireEvent.change(screen.getByLabelText(m.netAmount), {
      target: { value: "37500" },
    });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-03-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        type: "coupon",
        instrumentId: "i1",
        quantity: "0",
        fees: "0",
        price: "37500",
        idReinvested: false,
      }),
    );
    expect(screen.queryByRole("checkbox", { name: m.idReinvested })).toBeNull();
  });

  it("attests a dividend as reinvested in Indonesia", async () => {
    const client = makeClient();
    renderForm(client);

    selectBucket(messages.Manage.tx.bucketIncome);
    expect(screen.getByRole("checkbox", { name: m.idReinvested })).toBeInTheDocument();
    expect(screen.getByText(m.idReinvestedHint)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: m.idReinvested }));

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "bbca" } });
    fireEvent.change(screen.getByLabelText(m.netAmount), { target: { value: "1000000" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-04-10" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        type: "dividend",
        price: "1000000",
        quantity: "0",
        idReinvested: true,
      }),
    );
  });

  it("updates an existing transaction in edit mode", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t9"
          initial={EDIT_INITIAL}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );

    // Prefilled from the row, with the instrument already selected.
    expect(screen.getByDisplayValue("100")).toBeInTheDocument();
    expect(screen.getByText("BBCA")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(m.quantity), {
      target: { value: "120" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.createTransaction).not.toHaveBeenCalled();
    expect(client.createInstrument).not.toHaveBeenCalled();
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t9",
      expect.objectContaining({ instrumentId: "i1", quantity: "120" }),
    );
  });

  it("sends tax and notes/tags in the payload for a sell (a buy never withholds tax — v2 design)", async () => {
    const client = makeClient();
    renderForm(client);

    selectSubType(messages.TxType.sell);
    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "BBCA" } });
    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "BCA" } });
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "9500" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-03-01" },
    });
    openExtras();
    fireEvent.change(screen.getByLabelText(m.tax), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText(tb.note), { target: { value: "rebalance run" } });
    fireEvent.change(screen.getByLabelText(m.tags), { target: { value: "rebalance, idt" } });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        tax: "50",
        description: "rebalance run",
        tags: ["rebalance", "idt"],
      }),
    );
  });

  it("omits tax for a cash deposit", async () => {
    const client = makeClient();
    renderForm(client);

    selectBucket(messages.Manage.tx.bucketCash);
    // Tax field should not appear (deposit is a cash type, not a sale or income).
    expect(screen.queryByLabelText(m.tax)).toBeNull();

    fireEvent.change(screen.getByLabelText(m.amount), { target: { value: "1000000" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-03-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ tax: null }),
    );
  });

  // ---------------------------------------------------------------------------
  // New type coverage (the expanded type list)
  // ---------------------------------------------------------------------------

  it("savings_plan shows quantity, price, total and fees, no tax (only sell/income withhold tax)", () => {
    const client = makeClient();
    renderForm(client);

    selectSubType(messages.TxType.savings_plan);
    expect(screen.getByLabelText(m.quantity)).toBeInTheDocument();
    expect(screen.getByLabelText(m.price)).toBeInTheDocument();
    expect(screen.getByLabelText(tb.total)).toBeInTheDocument();
    expect(screen.getByLabelText(m.fees)).toBeInTheDocument();
    // Buy/savings_plan never withholds tax — the fees field says so.
    expect(screen.getByText(tb.buyNoTax)).toBeInTheDocument();
    expect(screen.queryByLabelText(m.tax)).toBeNull();
  });

  it("an existing legacy 'bonus' transaction (no longer creatable — see Instrument events) still renders correctly in edit mode", () => {
    const client = makeClient();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t-legacy-bonus"
          initial={{ ...EDIT_INITIAL, type: "bonus" }}
          onSuccess={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    // A type the row no longer offers shows as the selected last pill (in place of "More"),
    // no core pill is pressed, and the amount fields (quantity/price, no fees/tax) still
    // render correctly for editing.
    expect(morePill()).toHaveTextContent(messages.TxType.bonus);
    expect(morePill()).toHaveAttribute("aria-pressed", "true");
    for (const label of [messages.TxType.buy, messages.TxType.sell]) {
      expect(screen.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "false");
    }
    expect(screen.getByLabelText(m.quantity)).toBeInTheDocument();
    expect(screen.getByLabelText(m.price)).toBeInTheDocument();
    expect(screen.queryByLabelText(m.fees)).toBeNull();
  });

  it("dividend shows instrument and inline tax but no quantity or fees (income)", () => {
    const client = makeClient();
    renderForm(client);

    selectBucket(messages.Manage.tx.bucketIncome);
    // Instrument section present (income, not cash).
    expect(screen.getByLabelText(m.instrument)).toBeInTheDocument();
    // No quantity or fees.
    expect(screen.queryByLabelText(m.quantity)).toBeNull();
    expect(screen.queryByLabelText(m.fees)).toBeNull();
    // Tax is inline for income — no collapsible needed.
    expect(screen.getByLabelText(m.tax)).toBeInTheDocument();
  });

  it("interest hides the instrument section (cash type)", () => {
    const client = makeClient();
    renderForm(client);

    selectBucket(messages.Manage.tx.bucketCash);
    selectSubType(messages.TxType.interest);
    expect(screen.queryByLabelText(m.symbol)).toBeNull();
    expect(screen.queryByLabelText(m.instrument)).toBeNull();
    expect(screen.queryByLabelText(m.quantity)).toBeNull();
  });

  it("bonus_cash hides the instrument section (cash type)", () => {
    const client = makeClient();
    renderForm(client);

    selectBucket(messages.Manage.tx.bucketCash);
    selectSubType(messages.TxType.bonus_cash);
    expect(screen.queryByLabelText(m.instrument)).toBeNull();
    expect(screen.queryByLabelText(m.quantity)).toBeNull();
  });

  it("edit mode preserves import provenance (source + externalId) on submit", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t-import"
          initial={{
            ...EDIT_INITIAL,
            source: "pytr",
            externalId: "tr:exec:abc-123",
          }}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );

    // Change only the notes field — provenance must survive.
    fireEvent.change(screen.getByLabelText(tb.note), { target: { value: "corrected note" } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t-import",
      expect.objectContaining({
        source: "pytr",
        externalId: "tr:exec:abc-123",
        description: "corrected note",
      }),
    );
  });

  it("sets kind in the payload when a sub-type is chosen (Advanced collapsible)", async () => {
    const client = makeClient();
    renderForm(client);

    selectSubType(messages.TxType.savings_plan);
    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "MSFT" } });
    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "Microsoft" } });
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "400" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-05-01" },
    });
    openAdvanced();
    fireEvent.change(screen.getByLabelText(m.subType), { target: { value: "saveback" } });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ kind: "saveback", type: "savings_plan" }),
    );
  });

  it("prefills tax, fxRate, description, tags from initial (edit round-trip guard)", async () => {
    const client = makeClient();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t9"
          initial={{
            ...EDIT_INITIAL,
            // A buy never withholds tax (v2 design) — use sell to round-trip a nonzero tax.
            type: "sell",
            tax: "25",
            fxRate: "15500",
            description: "import note",
            tags: ["tax-loss", "idx"],
          }}
          onSuccess={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    // A nonzero stored tax auto-opens the fees/tax collapsible in edit mode (so editing
    // never silently hides already-filled data behind a click).
    expect(screen.getByLabelText(m.tax)).toHaveValue("25");
    expect(screen.getByLabelText(tb.note)).toHaveValue("import note");
    expect(screen.getByLabelText(m.tags)).toHaveValue("tax-loss, idx");
  });

  it("preserves a legacy transfer's existing nonzero tax on an unrelated edit, even though the field is hidden (review regression)", async () => {
    // A transfer never shows a tax field (neither a trade nor an income event — v2
    // design), but a transaction from before this change (or written directly via the
    // API/an import) can still carry one. Editing it — e.g. just fixing the quantity —
    // must not silently wipe that stored tax value out from under the user just because
    // the field isn't rendered.
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t-legacy-tax"
          initial={{ ...EDIT_INITIAL, type: "transfer_in", tax: "50" }}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );

    // The tax field is genuinely absent for a transfer — this isn't a hidden-but-present
    // input (and there's no "Add fees / tax" collapsible either — transfers don't get one).
    expect(screen.queryByLabelText(m.tax)).toBeNull();
    expect(screen.queryByRole("button", { name: m.extrasFeesTax })).toBeNull();

    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t-legacy-tax",
      expect.objectContaining({ quantity: "150", tax: "50" }),
    );
  });

  it("keeps a loan repayment's margin on edit and lets it be changed (#954)", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t-loan"
          initial={{ ...EDIT_INITIAL, type: "loan_repayment", fees: "50000" }}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );

    // Nonzero stored margin auto-opens the extras and is labelled as margin, not "Fees".
    expect(screen.getByLabelText(m.loanMargin)).toHaveValue("50,000");
    fireEvent.click(screen.getByRole("button", { name: m.save }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t-loan",
      expect.objectContaining({ fees: "50000" }),
    );

    fireEvent.change(screen.getByLabelText(m.loanMargin), { target: { value: "75000" } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));
    await waitFor(() => expect(client.updateTransaction).toHaveBeenCalledTimes(2));
    expect(client.updateTransaction).toHaveBeenLastCalledWith(
      "p1",
      "t-loan",
      expect.objectContaining({ fees: "75000" }),
    );
  });

  describe("linking a loan repayment (#955)", () => {
    const LOAN = {
      loanId: "00000000-0000-4000-8000-000000000001",
      provider: "GALERI24",
      contractNo: "C-1",
      currency: "IDR",
      closedAt: null,
      installments: [
        { n: 1, dueDate: "2026-01-10", principal: "1000", margin: "100", status: "paid" as const },
        {
          n: 2,
          dueDate: "2026-02-10",
          principal: "1000",
          margin: "100",
          status: "overdue" as const,
        },
      ],
    };

    it("offers Loan repayment in Cash only when the portfolio has an open loan", async () => {
      const none = makeClient();
      const { unmount } = render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={none} portfolioId="p1" />
        </NextIntlClientProvider>,
      );
      await waitFor(() => expect(none.listLoans).toHaveBeenCalledWith("p1"));
      fireEvent.click(morePill());
      expect(screen.queryByRole("button", { name: messages.TxType.loan_repayment })).toBeNull();
      unmount();

      const some = makeClient({ listLoans: vi.fn(async () => [LOAN]) });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={some} portfolioId="p1" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(morePill());
      expect(
        await screen.findByRole("button", { name: messages.TxType.loan_repayment }),
      ).toBeInTheDocument();
    });

    it("creates a repayment linked to the chosen loan and installment, prefilling the schedule amounts", async () => {
      const client = makeClient({ listLoans: vi.fn(async () => [LOAN]) });
      const onSuccess = vi.fn();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={client} portfolioId="p1" onSuccess={onSuccess} />
        </NextIntlClientProvider>,
      );
      fireEvent.click(morePill());
      fireEvent.click(await screen.findByRole("button", { name: messages.TxType.loan_repayment }));
      fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
        target: { value: "2026-02-10" },
      });

      fireEvent.change(screen.getByLabelText(m.loan), { target: { value: LOAN.loanId } });
      // Paid installments are not offered.
      expect(screen.queryByRole("option", { name: /#1 /u })).toBeNull();
      fireEvent.change(screen.getByLabelText(m.installment), { target: { value: "2" } });
      fireEvent.click(screen.getByRole("button", { name: m.submit }));

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(client.createTransaction).toHaveBeenCalledWith(
        "p1",
        expect.objectContaining({
          type: "loan_repayment",
          price: "1000",
          fees: "100",
          currency: "IDR",
          loanId: LOAN.loanId,
          installmentN: 2,
        }),
      );
    });

    it.each([
      [409, "installment_already_paid", m.loanErrors.installment_already_paid],
      [409, "loan_closed", m.loanErrors.loan_closed],
      [400, "currency_mismatch", m.loanErrors.currency_mismatch],
      [404, "installment_not_found", m.loanErrors.installment_not_found],
      [404, "loan_not_found", m.loanErrors.loan_not_found],
      [500, "boom", m.error],
    ])("maps a %i %s rejection to its message", async (status, code, text) => {
      const client = makeClient({
        listLoans: vi.fn(async () => [LOAN]),
        createTransaction: vi.fn(async () => {
          throw new ApiError(status, JSON.stringify({ error: code }));
        }),
      });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={client} portfolioId="p1" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(morePill());
      fireEvent.click(await screen.findByRole("button", { name: messages.TxType.loan_repayment }));
      fireEvent.change(screen.getByLabelText(tb.principal), { target: { value: "1000" } });
      fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
        target: { value: "2026-02-10" },
      });
      fireEvent.change(screen.getByLabelText(m.loan), { target: { value: LOAN.loanId } });
      fireEvent.click(screen.getByRole("button", { name: m.submit }));
      expect(await screen.findByText(text)).toBeInTheDocument();
    });

    it("requires a loan to create a repayment", async () => {
      const client = makeClient({ listLoans: vi.fn(async () => [LOAN]) });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm client={client} portfolioId="p1" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(morePill());
      fireEvent.click(await screen.findByRole("button", { name: messages.TxType.loan_repayment }));
      fireEvent.change(screen.getByLabelText(tb.principal), { target: { value: "1000" } });
      fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
        target: { value: "2026-02-10" },
      });
      fireEvent.click(screen.getByRole("button", { name: m.submit }));
      expect(await screen.findByText(m.loanRequired)).toBeInTheDocument();
      expect(client.createTransaction).not.toHaveBeenCalled();
    });

    it("shows an existing link on edit, and keeps an auto-booked one read-only", async () => {
      const client = makeClient({ listLoans: vi.fn(async () => [LOAN]) });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm
            client={client}
            portfolioId="p1"
            transactionId="t-auto"
            initial={{
              ...EDIT_INITIAL,
              type: "loan_repayment",
              loanId: LOAN.loanId,
              installmentN: 1,
              externalId: `loan:${LOAN.loanId}:inst:1`,
            }}
          />
        </NextIntlClientProvider>,
      );
      await waitFor(() => expect(screen.getByLabelText(m.loan)).toHaveValue(LOAN.loanId));
      expect(screen.getByLabelText(m.installment)).toHaveValue("1");
      expect(screen.getByLabelText(m.loan)).toBeDisabled();
      expect(screen.getByLabelText(m.installment)).toBeDisabled();
      expect(screen.getByText(m.loanLinkLocked)).toBeInTheDocument();
    });
  });

  it("shows the tax field for a buy in edit mode (Edit mock: showTax = isAcq || isIncome, unlike Add's sell-only rule)", () => {
    const client = makeClient();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t-buy-tax"
          initial={{ ...EDIT_INITIAL, type: "buy", tax: "12" }}
        />
      </NextIntlClientProvider>,
    );
    // Nonzero tax auto-opens the extras collapsible in edit mode — the field is visible
    // immediately, not just reachable behind a click.
    expect(screen.getByLabelText(m.tax)).toHaveValue("12");
  });

  it("does not show the tax field for a fresh (non-edit) buy — Add keeps its sell-only rule", () => {
    const client = makeClient();
    renderForm(client);
    selectSubType(messages.TxType.buy);
    expect(screen.queryByLabelText(m.tax)).toBeNull();
  });

  it("lays the form out type, instrument, amounts, date, note (STRUCTURE-add §B)", () => {
    const client = makeClient();
    renderForm(client);
    const order = [
      screen.getByRole("group", { name: tb.typeLabel }),
      screen.getByLabelText(m.instrument),
      screen.getByLabelText(m.quantity),
      screen.getByLabelText(m.date, { selector: "input" }),
      screen.getByLabelText(tb.note),
      screen.getByRole("button", { name: tb.advanced }),
    ];
    for (let i = 1; i < order.length; i++)
      expect(
        order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
  });

  it("uses the same layout to edit, with the type row first", () => {
    const client = makeClient();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t-order"
          initial={EDIT_INITIAL}
        />
      </NextIntlClientProvider>,
    );
    const row = screen.getByRole("group", { name: tb.typeLabel });
    const change = screen.getByRole("button", { name: /^Change instrument/u });
    expect(row.compareDocumentPosition(change) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: messages.TxType.buy })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

// ---------------------------------------------------------------------------
// TransactionSourcesSection + enrich hint (edit mode, #230)
// ---------------------------------------------------------------------------

const ms = messages.Transactions.sourcesSection;

const SOURCE_WITH_DOC: SourceSummary = {
  id: "src-pdf-1",
  sourceType: "pdf",
  externalId: "tr:exec:abc-123",
  orderRef: "tr:ord:xyz-456",
  documentId: "doc-1",
  taxComponents: { kapitalertragsteuer: "3.75", solidaritaetszuschlag: "0.21" },
  createdAt: "2026-03-01T12:00:00Z",
  filename: "settlement.pdf",
  hasDocument: true,
};

const SOURCE_NO_DOC: SourceSummary = {
  id: "src-pytr-1",
  sourceType: "pytr",
  externalId: "tr:exec:def-789",
  orderRef: null,
  documentId: null,
  taxComponents: null,
  createdAt: "2026-03-01T10:00:00Z",
  filename: null,
  hasDocument: false,
};

function renderEditForm(sources: SourceSummary[], hasFullTaxDetail: boolean) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AddTransactionForm
        client={makeClient()}
        portfolioId="p1"
        transactionId="tx-edit-1"
        initial={{ ...EDIT_INITIAL, sources, hasFullTaxDetail }}
        onSuccess={vi.fn()}
      />
    </NextIntlClientProvider>,
  );
}

describe("TransactionSourcesSection (edit mode, #230)", () => {
  it("shows source type, imported date + filename (not the raw fingerprint) and tax components", () => {
    renderEditForm([SOURCE_WITH_DOC], true);

    expect(screen.getByText(ms.title)).toBeInTheDocument();
    // Clean localized source-type label (not the raw "pdf")
    expect(screen.getByText(messages.Transactions.sources.pdf)).toBeInTheDocument();
    // Imported date + filename replaces the internal externalId fingerprint
    expect(screen.getByText(/Imported.*settlement\.pdf/)).toBeInTheDocument();
    expect(screen.queryByText("tr:exec:abc-123")).toBeNull();
    // Tax breakdown: KapSt and SolZ labels
    expect(screen.getByText(/KapSt.*3\.75/)).toBeInTheDocument();
    expect(screen.getByText(/SolZ.*0\.21/)).toBeInTheDocument();
  });

  it("shows the download button when a document is available and calls getSourceDocumentUrl on click", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderEditForm([SOURCE_WITH_DOC], true);

    const btn = screen.getByRole("button", { name: ms.download });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);

    await waitFor(() =>
      expect(getSourceDocumentUrl).toHaveBeenCalledWith("p1", "tx-edit-1", "src-pdf-1"),
    );
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        expect.stringContaining("settlement.pdf"),
        "_blank",
        "noopener,noreferrer",
      ),
    );
    open.mockRestore();
  });

  it("download button does not submit the surrounding edit form", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderEditForm([SOURCE_WITH_DOC], true);
    const submitted = vi.fn((e: Event) => e.preventDefault());
    document.addEventListener("submit", submitted);
    const btn = screen.getByRole("button", { name: ms.download });
    expect(btn).toHaveAttribute("type", "button");
    fireEvent.click(btn);
    document.removeEventListener("submit", submitted);
    expect(submitted).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("shows no download button when no document is available for the source", () => {
    renderEditForm([SOURCE_NO_DOC], false);
    expect(screen.queryByRole("button", { name: ms.download })).toBeNull();
  });

  it("shows fullDetailBadge when hasFullTaxDetail", () => {
    renderEditForm([SOURCE_WITH_DOC], true);
    expect(screen.getByText(ms.fullDetailBadge)).toBeInTheDocument();
  });

  it("hides fullDetailBadge and shows enrichHint when !hasFullTaxDetail", () => {
    renderEditForm([SOURCE_NO_DOC], false);
    expect(screen.queryByText(ms.fullDetailBadge)).toBeNull();
    expect(screen.getByText(messages.Manage.tx.enrichHint)).toBeInTheDocument();
  });

  it("shows neither sources section nor enrich hint in create mode (no transactionId)", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm client={makeClient()} portfolioId="p1" onSuccess={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByText(ms.title)).toBeNull();
    expect(screen.queryByText(messages.Manage.tx.enrichHint)).toBeNull();
  });

  // Regression tests for #472: the submit button was buried at the bottom of a long
  // scrolling form with no way to pin it above the fold.
  it("wraps the submit button in a sticky footer when stickyFooter is set", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={makeClient()}
          portfolioId="p1"
          onSuccess={vi.fn()}
          stickyFooter
        />
      </NextIntlClientProvider>,
    );
    const submit = screen.getByRole("button", { name: m.submit });
    expect(submit.closest(".sticky")).not.toBeNull();
  });

  it("does not wrap the submit button in a sticky footer by default", () => {
    renderForm(makeClient());
    const submit = screen.getByRole("button", { name: m.submit });
    expect(submit.closest(".sticky")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Floating-rate bonds (Indonesian retail SBR/ST): the coupon rate RESETS every few
// months while the PAYMENTS keep their own schedule. The toggle swaps the single rate
// for a rate schedule — two independent axes, never merged.
// ---------------------------------------------------------------------------

describe("AddTransactionForm — floating-rate bond terms", () => {
  const tb = messages.BondTerms;

  function openBondForm() {
    const client = makeClient();
    renderForm(client);
    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.kind), { target: { value: "bond" } });
    return client;
  }

  it("hides the rate schedule until the floating-rate toggle is on", () => {
    openBondForm();
    // The flat rate field is the default.
    expect(screen.getByLabelText(m.bondCouponRateLabel)).toBeTruthy();
    expect(screen.queryByLabelText(tb.floorRateLabel)).toBeNull();

    fireEvent.click(screen.getByLabelText(tb.floatingRateLabel));

    // The flat rate field gives way to the schedule editor.
    expect(screen.queryByLabelText(m.bondCouponRateLabel)).toBeNull();
    expect(screen.getByLabelText(tb.floorRateLabel)).toBeTruthy();
  });

  it("creates a floating bond with the rate schedule — percent-in rates convert to fractions", async () => {
    const bondInstrument: Instrument = {
      ...INSTRUMENT,
      id: "sbr1",
      symbol: "SBR015T2",
      market: "IDX",
      assetClass: "bond",
      unit: "units",
      name: "SBR015T2",
      faceValue: "1000000",
      couponSchedule: "monthly",
      maturityDate: "2028-07-10",
    };
    const client = makeClient({ createInstrument: vi.fn(async () => bondInstrument) });
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.kind), { target: { value: "bond" } });
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "SBR015T2" } });
    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "SBR015T2" } });
    fireEvent.change(screen.getByLabelText(m.bondFaceValueLabel), {
      target: { value: "1000000" },
    });
    fireEvent.change(screen.getByLabelText(m.bondCouponSchedule), {
      target: { value: "monthly" },
    });
    fireEvent.change(screen.getByLabelText(m.bondMaturityDate), {
      target: { value: "2028-07-10" },
    });
    fireEvent.click(screen.getByLabelText(tb.floatingRateLabel));
    fireEvent.change(screen.getByLabelText(tb.floorRateLabel), { target: { value: "6.75" } });
    fireEvent.click(screen.getByRole("button", { name: tb.addRatePeriod }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-01-10" } });
    fireEvent.change(screen.getByLabelText("To (exclusive)"), {
      target: { value: "2026-04-10" },
    });
    fireEvent.change(screen.getByLabelText("Rate % p.a."), { target: { value: "6.75" } });
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "1000000" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createInstrument).toHaveBeenCalled());
    // The percent→fraction inverse is the assertion that matters: "6.75" in the
    // percent-labelled field must be sent as "0.0675", never "6.75" or "675".
    expect(client.createInstrument).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "SBR015T2",
        assetClass: "bond",
        faceValue: "1000000",
        couponSchedule: "monthly",
        maturityDate: "2028-07-10",
        couponRateSchedule: {
          floorRate: "0.0675",
          periods: [{ from: "2026-01-10", to: "2026-04-10", rate: "0.0675" }],
        },
      }),
    );
    // A floating bond carries no flat rate — the schedule replaces it.
    const payload = vi.mocked(client.createInstrument).mock.calls[0][0];
    expect(payload.couponRate).toBeUndefined();
  });

  it("blocks the submit when the schedule is half-filled, instead of creating a bond with no rate", async () => {
    const client = makeClient();
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.kind), { target: { value: "bond" } });
    fireEvent.change(screen.getByLabelText(m.symbol), { target: { value: "SBR015T2" } });
    fireEvent.change(screen.getByLabelText(m.name), { target: { value: "SBR015T2" } });
    fireEvent.click(screen.getByLabelText(tb.floatingRateLabel));
    // The floor rate is filled but no period is — the schedule is not ready yet.
    fireEvent.change(screen.getByLabelText(tb.floorRateLabel), { target: { value: "6.75" } });
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "1000000" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    // Nothing is created: a bond with a half-filled schedule would carry no rate at
    // all and silently drop out of the income/tax forecast.
    // The form's error banner and the editor's inline hint both surface the reason.
    await waitFor(() =>
      expect(screen.getAllByRole("alert").some((a) => a.textContent === tb.issue.noPeriods)).toBe(
        true,
      ),
    );
    expect(client.createInstrument).not.toHaveBeenCalled();
    expect(client.createTransaction).not.toHaveBeenCalled();
  });

  it("does not demand a rate schedule when a SAVED instrument is selected", async () => {
    // The floating-rate draft only matters when a NEW instrument is created from it. A
    // picked instrument keeps the schedule it was created with, so an empty draft must
    // not block an ordinary trade — the guard has to ask the same question the payload
    // does.
    const savedBond: Instrument = {
      ...INSTRUMENT,
      id: "sbr1",
      symbol: "SBR015T2",
      market: "IDX",
      assetClass: "bond",
      unit: "units",
      name: "SBR015T2",
      faceValue: "1000000",
      couponSchedule: "monthly",
      maturityDate: "2028-07-10",
    };
    const client = makeClient({
      searchInstruments: vi.fn(async () => [savedBond]),
    });
    renderForm(client);

    openCustomInstrument();
    fireEvent.change(screen.getByLabelText(m.kind), { target: { value: "bond" } });
    // The floating toggle is on, but no schedule is filled in.
    fireEvent.click(screen.getByLabelText(tb.floatingRateLabel));

    // …and then a saved instrument is picked. No instrument is created, so no schedule
    // is sent — the half-filled draft is irrelevant on this path.
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "sbr" } });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /SBR015T2/ })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: /SBR015T2/ }));

    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "1000000" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createInstrument).not.toHaveBeenCalled();
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ instrumentId: "sbr1" }),
    );
  });
});

describe("AddTransactionForm — the debounced instrument lookup", () => {
  it("does not run the pending lookup after the form unmounts", async () => {
    // A debounce that outlives the form fires into a torn-down environment: it updates
    // state on a component that is gone, and in the test suite it raises an unhandled
    // "window is not defined" that fails the whole run.
    vi.useFakeTimers();
    try {
      const lookupInstruments = vi.fn(async () => []);
      const client = makeClient({ lookupInstruments });
      renderForm(client);

      fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "sbr" } });
      cleanup(); // unmount the form with the lookup still pending

      await act(async () => {
        vi.advanceTimersByTime(400);
      });
      expect(lookupInstruments).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * The field setters the form exposes also drop the published validation message for the
 * field they belong to. They are wrapped, so their identity has to survive a render —
 * a child effect keyed on one of them must not re-run on every render.
 */
describe("the form's field setters", () => {
  it("keep their identity between renders", () => {
    // One identity per setter, per render — collected per render, so the assertion is
    // about the property (the identity survives a render) and not about how many times
    // React happens to render.
    const byRender: Array<Array<unknown>> = [];

    function Probe({ tick }: { tick: number }) {
      const form = useTransactionForm({ client: makeClient(), portfolioId: "p1" });
      byRender.push([form.setPrice, form.setQuantity, form.setTax]);
      return <span>{tick}</span>;
    }

    const { rerender } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Probe tick={0} />
      </NextIntlClientProvider>,
    );
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Probe tick={1} />
      </NextIntlClientProvider>,
    );

    const first = byRender[0];
    const last = byRender[byRender.length - 1];
    expect(first).toHaveLength(3);
    // Three setters, two renders — one identity each.
    expect(new Set(byRender.flat()).size).toBe(3);
    expect(last).toEqual(first);
  });
});
