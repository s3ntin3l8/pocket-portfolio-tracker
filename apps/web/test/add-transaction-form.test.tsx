import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { AddTransactionForm } from "../src/components/add-transaction-form";
import { ApiError, type Instrument } from "@portfolio/api-client";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import {
  getSourceDocumentUrl,
  m,
  INSTRUMENT,
  makeClient,
  renderForm,
  EDIT_INITIAL,
  tb,
  morePill,
  selectSubType,
  selectType,
  openCustomInstrument,
  openExtras,
  openAdvanced,
} from "./add-transaction-form-helpers";

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ getSourceDocumentUrl }),
}));

describe("AddTransactionForm", () => {
  it("submits an Indonesian FX rate as a canonical decimal string", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    const labels = idMessages.Manage.tx;
    render(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t1"
          initial={{ ...EDIT_INITIAL, fxRate: "1234.500" }}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );
    const rate = screen.getByLabelText(labels.fxRate);
    expect(rate).toHaveValue("1.234,500");
    fireEvent.change(rate, { target: { value: "1,5" } });
    fireEvent.click(screen.getByRole("button", { name: labels.save }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t1",
      expect.objectContaining({ fxRate: "1.5" }),
    );
  });

  it("drops trailing decimal points from FX and income fields before submitting", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t1"
          initial={{ ...EDIT_INITIAL, type: "dividend", quantity: "0" }}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );
    openAdvanced();
    const rate = screen.getByLabelText(m.fxRate);
    fireEvent.change(rate, { target: { value: "3." } });
    expect(rate).toHaveValue("3.");
    fireEvent.change(screen.getByLabelText(m.shares), { target: { value: "120." } });
    fireEvent.change(screen.getByLabelText(m.perShare), { target: { value: "2." } });
    fireEvent.change(screen.getByLabelText(m.grossNative), { target: { value: "240." } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t1",
      expect.objectContaining({
        fxRate: "3",
        shares: "120",
        perShare: "2",
        grossNative: "240",
      }),
    );
  });

  it("drops trailing decimal points from trade amounts before submitting", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t1"
          initial={EDIT_INITIAL}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "100." } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "12." } });
    fireEvent.change(screen.getByLabelText(m.fees), { target: { value: "3." } });
    fireEvent.change(screen.getByLabelText(m.tax), { target: { value: "4." } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t1",
      expect.objectContaining({ quantity: "100", price: "12", fees: "3", tax: "4" }),
    );
  });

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

    selectType(messages.TxType.deposit);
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

    selectType(messages.TxType.deposit);
    // Instrument section is hidden for cash types; Deposit is a cash type.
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

  it("offers CHF for a deposit and submits that currency", async () => {
    const client = makeClient();
    renderForm(client);

    selectType(messages.TxType.deposit);
    const currency = document.querySelector<HTMLSelectElement>("#tx-currency")!;
    expect(within(currency).getByRole("option", { name: "CHF" })).toBeInTheDocument();
    fireEvent.change(currency, { target: { value: "CHF" } });
    fireEvent.change(screen.getByLabelText(m.amount), { target: { value: "250" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-01-15" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ type: "deposit", currency: "CHF", price: "250" }),
    );
  });

  it("fixes the currency suffix width so the option list cannot squeeze the amount", () => {
    renderForm(makeClient());
    const currency = document.querySelector<HTMLSelectElement>("#tx-currency")!;
    expect(currency.className).toContain("w-12");
    expect(currency).toHaveAttribute("aria-label", m.currency);
  });

  it("records a manual adjustment with a negative (signed) amount, hint shown", async () => {
    // 3b remediation: the adjustment's amount IS the signed cash delta the user enters —
    // unlike every other cash type, the sign is not derived from `type`. Confirm the form
    // treats it as a cash type (no instrument) and passes the negative sign straight through.
    const client = makeClient();
    renderForm(client);

    selectType(messages.TxType.deposit);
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
      target: { value: "1,000,000" },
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

    selectType(messages.TxType.dividend);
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

    selectType(messages.TxType.dividend);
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

  it("keeps a stored time of day when only the tags are edited", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t-time"
          initial={{ ...EDIT_INITIAL, executedAt: "2026-03-02T14:40:11.000Z" }}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );

    fireEvent.change(screen.getByLabelText(m.tags), { target: { value: "tagged" } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t-time",
      expect.objectContaining({
        executedAt: new Date("2026-03-02T14:40:11.000Z"),
        tags: ["tagged"],
      }),
    );
  });

  it("keeps the stored UTC time of day when an edit moves the date", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="t-time-moved"
          initial={{ ...EDIT_INITIAL, executedAt: "2026-03-02T14:40:11.000Z" }}
          onSuccess={onSuccess}
        />
      </NextIntlClientProvider>,
    );

    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-03-05" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t-time-moved",
      expect.objectContaining({ executedAt: new Date("2026-03-05T14:40:11.000Z") }),
    );
  });

  it("records a new transaction at midnight UTC of the chosen date", async () => {
    const client = makeClient();
    renderForm(client);

    selectType(messages.TxType.deposit);
    fireEvent.change(screen.getByLabelText(m.amount), { target: { value: "1000000" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-03-02" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ executedAt: new Date("2026-03-02T00:00:00.000Z") }),
    );
  });

  it("does not treat a prefilled new transaction (no transactionId) as an edit", async () => {
    const client = makeClient();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          initial={{ ...EDIT_INITIAL, executedAt: "2026-03-02T14:40:11.000Z" }}
          onSuccess={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: m.submit }));

    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ executedAt: new Date("2026-03-02T00:00:00.000Z") }),
    );
  });

  it.each(["-0.016", "0.026666666666666666667"])(
    "omits an unchanged out-of-bounds per-share estimate %s when editing",
    async (perShare) => {
      const client = makeClient();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AddTransactionForm
            client={client}
            portfolioId="p1"
            transactionId="t-reversal"
            initial={{
              ...EDIT_INITIAL,
              type: "dividend",
              quantity: "0",
              price: "-0.07",
              tax: "-0.01",
              shares: "5",
              perShare,
            }}
          />
        </NextIntlClientProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: m.save }));
      await waitFor(() => expect(client.updateTransaction).toHaveBeenCalled());
      expect(client.updateTransaction).toHaveBeenCalledWith(
        "p1",
        "t-reversal",
        expect.objectContaining({ price: "-0.07", tax: "-0.01", perShare: undefined, shares: "5" }),
      );
    },
  );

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

    selectType(messages.TxType.deposit);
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

    selectType(messages.TxType.dividend);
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

    selectType(messages.TxType.deposit);
    selectSubType(messages.TxType.interest);
    expect(screen.queryByLabelText(m.symbol)).toBeNull();
    expect(screen.queryByLabelText(m.instrument)).toBeNull();
    expect(screen.queryByLabelText(m.quantity)).toBeNull();
  });

  it("bonus_cash hides the instrument section (cash type)", () => {
    const client = makeClient();
    renderForm(client);

    selectType(messages.TxType.deposit);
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

  it("offers CHF as the native currency of a dividend", () => {
    const client = makeClient();
    renderForm(client);

    selectType(messages.TxType.dividend);
    openAdvanced();
    const native = screen.getByLabelText(m.nativeCurrency);
    expect(within(native).getByRole("option", { name: "CHF" })).toBeInTheDocument();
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

    // The tax field is genuinely absent for a transfer, not hidden but present.
    expect(screen.queryByLabelText(m.tax)).toBeNull();

    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.updateTransaction).toHaveBeenCalledWith(
      "p1",
      "t-legacy-tax",
      expect.objectContaining({ quantity: "150", tax: "50" }),
    );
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
