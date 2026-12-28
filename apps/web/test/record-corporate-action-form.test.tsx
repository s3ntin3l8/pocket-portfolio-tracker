import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import {
  RecordCorporateActionForm,
  type RecordCorpActionClient,
} from "../src/components/record-corporate-action-form";
import type { PickablePortfolio } from "../src/components/portfolio-picker";
import type { Instrument } from "@portfolio/api-client";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

const m = messages.CorpAction;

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

function inst(id: string, symbol: string): Instrument {
  return {
    id,
    isin: null,
    wkn: null,
    symbol,
    market: "XETRA",
    assetClass: "etf",
    unit: "shares",
    currency: "EUR",
    name: symbol,
  };
}
const OLD = inst("i-old", "OLDF");
const NEW = inst("i-new", "NEWF");

function makeClient(over: Partial<RecordCorpActionClient> = {}): RecordCorpActionClient {
  return {
    searchInstruments: vi.fn(async (q?: string) => {
      if (q?.includes("new")) return [NEW];
      if (q?.includes("old")) return [OLD];
      return [INSTRUMENT];
    }),
    lookupInstruments: vi.fn(async () => []),
    createCorporateAction: vi.fn(async () => ({
      id: "ca-1",
      instrumentId: "inst-1",
      type: "split" as const,
      ratio: "1",
      exDate: "2026-01-01",
      terms: null,
    })),
    createMerger: vi.fn(async () => ({
      transactions: [],
      corporateAction: {
        id: "ca-1",
        instrumentId: "inst-1",
        type: "merger" as const,
        ratio: "1",
        exDate: "2026-01-01",
        terms: null,
      },
    })),
    ...over,
  };
}

function renderForm(
  client: RecordCorpActionClient,
  onSuccess = vi.fn(),
  isAdmin?: boolean,
  portfolioId?: string,
) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <RecordCorporateActionForm
        client={client}
        portfolioId={portfolioId}
        onPortfolioChange={vi.fn()}
        onSuccess={onSuccess}
        isAdmin={isAdmin}
      />
    </NextIntlClientProvider>,
  );
  return onSuccess;
}

describe("RecordCorporateActionForm", () => {
  it("records a split against a selected instrument", async () => {
    const client = makeClient();
    const onSuccess = renderForm(client, vi.fn(), true);

    fireEvent.change(screen.getByLabelText(m.search), {
      target: { value: "bbca" },
    });
    await waitFor(() => expect(screen.getByRole("button", { name: /BBCA/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /BBCA/ }));

    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(m.exDate, { selector: "input" }), {
      target: { value: "2026-02-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submitSplit }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.createCorporateAction).toHaveBeenCalledWith(
      expect.objectContaining({ instrumentId: "i1", type: "split", ratio: "2" }),
    );
  });

  it("requires an instrument for split/bonus/rights", async () => {
    const client = makeClient();
    renderForm(client, vi.fn(), true);

    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(m.exDate, { selector: "input" }), {
      target: { value: "2026-02-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submitSplit }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(m.needInstrument));
    expect(client.createCorporateAction).not.toHaveBeenCalled();
  });

  it("records a tax-neutral merger between two selected instruments", async () => {
    const client = makeClient();
    const onSuccess = renderForm(client, vi.fn(), true, "p1");

    // Switch to merger type
    fireEvent.click(screen.getByRole("button", { name: m.pill.merger }));

    // Pick from instrument
    fireEvent.change(screen.getByLabelText(m.mergerFrom), { target: { value: "old" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /OLDF/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /OLDF/ }));

    // Pick to instrument
    fireEvent.change(screen.getByLabelText(m.mergerTo), { target: { value: "new" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /NEWF/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /NEWF/ }));

    fireEvent.change(screen.getByLabelText(m.mergerOutQty), { target: { value: "48.1464" } });
    fireEvent.change(screen.getByLabelText(m.mergerInQty), { target: { value: "360.218" } });
    fireEvent.change(screen.getByLabelText(m.mergerDate, { selector: "input" }), {
      target: { value: "2024-01-23" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.mergerSubmit }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(client.createMerger).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        fromInstrumentId: "i-old",
        toInstrumentId: "i-new",
        outQty: "48.1464",
        inQty: "360.218",
        taxable: false,
        marketValue: undefined,
      }),
    );
  });

  it("requires both instruments for merger", async () => {
    const client = makeClient();
    renderForm(client, vi.fn(), true, "p1");

    // Switch to merger type
    fireEvent.click(screen.getByRole("button", { name: m.pill.merger }));

    fireEvent.change(screen.getByLabelText(m.mergerOutQty), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(m.mergerInQty), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(m.mergerDate, { selector: "input" }), {
      target: { value: "2024-01-23" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.mergerSubmit }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(m.mergerNeedInstruments),
    );
    expect(client.createMerger).not.toHaveBeenCalled();
  });

  async function fillMerger(msgs: typeof messages, locale: "en" | "id") {
    const t = msgs.CorpAction;
    const client = makeClient();
    render(
      <NextIntlClientProvider locale={locale} messages={msgs}>
        <RecordCorporateActionForm
          client={client}
          portfolioId="p1"
          onPortfolioChange={vi.fn()}
          isAdmin
        />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: t.pill.merger }));
    fireEvent.change(screen.getByLabelText(t.mergerFrom), { target: { value: "old" } });
    fireEvent.click(await screen.findByRole("button", { name: /OLDF/ }));
    fireEvent.change(screen.getByLabelText(t.mergerTo), { target: { value: "new" } });
    fireEvent.click(await screen.findByRole("button", { name: /NEWF/ }));
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type(t.mergerOutQty, "100");
    type(t.mergerInQty, "50");
    fireEvent.change(screen.getByLabelText(t.mergerDate, { selector: "input" }), {
      target: { value: "2024-01-23" },
    });
    fireEvent.click(screen.getByLabelText(t.mergerTaxable));
    type(t.mergerMarketValue, "1");
    const submit = () => fireEvent.click(screen.getByRole("button", { name: t.mergerSubmit }));
    return { client, t, type, submit };
  }

  it.each([
    ["en", messages, "mergerMarketValue", "12,500", "marketValue", "12500"],
    ["en", messages, "mergerOutQty", "1250.5", "outQty", "1250.5"],
    ["id", idMessages, "mergerMarketValue", "3.869,77", "marketValue", "3869.77"],
  ] as const)("%s: %s typed %s is sent as %s=%s", async (locale, msgs, field, typed, key, sent) => {
    const { client, t, type, submit } = await fillMerger(msgs, locale);
    type(t[field], typed);
    submit();
    await waitFor(() =>
      expect(client.createMerger).toHaveBeenCalledWith(
        "p1",
        expect.objectContaining({ taxable: true, [key]: sent }),
      ),
    );
  });

  async function fillSplit(msgs: typeof messages, locale: "en" | "id") {
    const t = msgs.CorpAction;
    const client = makeClient();
    render(
      <NextIntlClientProvider locale={locale} messages={msgs}>
        <RecordCorporateActionForm client={client} onPortfolioChange={vi.fn()} isAdmin />
      </NextIntlClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(t.search), { target: { value: "bbca" } });
    fireEvent.click(await screen.findByRole("button", { name: /BBCA/ }));
    fireEvent.change(screen.getByLabelText(t.exDate, { selector: "input" }), {
      target: { value: "2026-02-01" },
    });
    const type = (value: string) =>
      fireEvent.change(screen.getByLabelText(t.ratio), { target: { value } });
    const submit = () => fireEvent.click(screen.getByRole("button", { name: t.submitSplit }));
    return { client, t, type, submit };
  }

  it("id: a ratio typed with a decimal comma is sent dot-decimal", async () => {
    const { client, type, submit } = await fillSplit(idMessages, "id");
    type("1,5");
    submit();
    await waitFor(() =>
      expect(client.createCorporateAction).toHaveBeenCalledWith(
        expect.objectContaining({ ratio: "1.5" }),
      ),
    );
  });

  it.each(["", "0", "abc"])("sends nothing for ratio %j and says why on the field", async (raw) => {
    const { client, t, type, submit } = await fillSplit(messages, "en");
    type("2");
    type(raw);
    submit();
    expect(await screen.findByText(t.ratioError)).toBeInTheDocument();
    expect(screen.getByLabelText(t.ratio)).toHaveAttribute("aria-invalid", "true");
    expect(client.createCorporateAction).not.toHaveBeenCalled();
    type("2");
    expect(screen.queryByText(t.ratioError)).toBeNull();
  });

  it("allows non-admin users to record mergers", async () => {
    const client = makeClient();
    const onSuccess = renderForm(client, vi.fn(), false, "p1");

    // Non-admin should see the merger form (not the admin-only message)
    expect(screen.getByLabelText(m.mergerFrom)).toBeInTheDocument();

    // Pick from instrument
    fireEvent.change(screen.getByLabelText(m.mergerFrom), { target: { value: "old" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /OLDF/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /OLDF/ }));

    // Pick to instrument
    fireEvent.change(screen.getByLabelText(m.mergerTo), { target: { value: "new" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /NEWF/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /NEWF/ }));

    fireEvent.change(screen.getByLabelText(m.mergerOutQty), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(m.mergerInQty), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(m.mergerDate, { selector: "input" }), {
      target: { value: "2024-01-23" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.mergerSubmit }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  it("wraps the submit button in a sticky footer when stickyFooter is set", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RecordCorporateActionForm
          client={makeClient()}
          onPortfolioChange={vi.fn()}
          onSuccess={vi.fn()}
          stickyFooter
          isAdmin
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("button", { name: m.submitSplit }).closest(".sticky")).not.toBeNull();
  });

  it("renders the portfolio picker for mergers when multiple portfolios are available", () => {
    const portfolios: PickablePortfolio[] = [
      { id: "p1", name: "Portfolio 1", brokerage: "DKB", accountHolder: "Alice" },
      { id: "p2", name: "Portfolio 2", brokerage: "IBKR", accountHolder: "Bob" },
    ];
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RecordCorporateActionForm
          client={makeClient()}
          portfolioId="p1"
          portfolios={portfolios}
          onPortfolioChange={vi.fn()}
          onSuccess={vi.fn()}
          isAdmin
        />
      </NextIntlClientProvider>,
    );
    // Default for admin is "split" — picker must NOT show yet
    expect(screen.queryByLabelText(m.portfolio)).not.toBeInTheDocument();

    // Switch to merger — picker appears
    fireEvent.click(screen.getByRole("button", { name: m.pill.merger }));
    expect(screen.getByLabelText(m.portfolio)).toBeInTheDocument();
    expect(screen.getByText("Portfolio 1")).toBeInTheDocument();
  });

  it("does not render the portfolio picker for mergers with a single portfolio", () => {
    const portfolios: PickablePortfolio[] = [
      { id: "p1", name: "Only Portfolio", brokerage: "DKB", accountHolder: "Alice" },
    ];
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RecordCorporateActionForm
          client={makeClient()}
          portfolioId="p1"
          portfolios={portfolios}
          onPortfolioChange={vi.fn()}
          onSuccess={vi.fn()}
          isAdmin
        />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: m.pill.merger }));
    expect(screen.queryByLabelText(m.portfolio)).not.toBeInTheDocument();
  });

  it("does not render the portfolio picker for non-merger types even with multiple portfolios", () => {
    const portfolios: PickablePortfolio[] = [
      { id: "p1", name: "Portfolio 1", brokerage: "DKB", accountHolder: "Alice" },
      { id: "p2", name: "Portfolio 2", brokerage: "IBKR", accountHolder: "Bob" },
    ];
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RecordCorporateActionForm
          client={makeClient()}
          portfolioId="p1"
          portfolios={portfolios}
          onPortfolioChange={vi.fn()}
          onSuccess={vi.fn()}
          isAdmin
        />
      </NextIntlClientProvider>,
    );
    // Default type is "split" for admin — picker must not show
    expect(screen.queryByLabelText(m.portfolio)).not.toBeInTheDocument();
  });

  it("calls onPortfolioChange when the user picks a different portfolio in the merger picker", () => {
    const portfolios: PickablePortfolio[] = [
      { id: "p1", name: "Portfolio 1", brokerage: "DKB", accountHolder: "Alice" },
      { id: "p2", name: "Portfolio 2", brokerage: "IBKR", accountHolder: "Bob" },
    ];
    const onPortfolioChange = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RecordCorporateActionForm
          client={makeClient()}
          portfolioId="p1"
          portfolios={portfolios}
          onPortfolioChange={onPortfolioChange}
          onSuccess={vi.fn()}
          isAdmin
        />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: m.pill.merger }));
    // Open the dropdown (Radix trigger needs keyDown, not click) and select the second portfolio
    fireEvent.keyDown(screen.getByLabelText(m.portfolio), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: /Portfolio 2/ }));
    expect(onPortfolioChange).toHaveBeenCalledWith("p2");
  });
});
