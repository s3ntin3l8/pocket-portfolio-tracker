import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Instrument } from "@portfolio/api-client";
import {
  RecordCorporateActionForm,
  type RecordCorpActionClient,
} from "../src/components/record-corporate-action-form";
import messages from "../messages/en.json";

const m = messages.CorpAction;

const BBRI: Instrument = {
  id: "i-bbri",
  isin: "ID1000118201",
  wkn: null,
  symbol: "BBRI",
  market: "IDX",
  assetClass: "equity",
  unit: "shares",
  currency: "IDR",
  name: "Bank Rakyat Indonesia",
};
const NCGX: Instrument = { ...BBRI, id: "i-ncgx", symbol: "NCGX", name: "New Co", isin: null };

const PORTFOLIOS = [
  { id: "p1", name: "Stockbit", brokerage: null, accountHolder: "Sample Investor" },
  { id: "p2", name: "Bibit", brokerage: null, accountHolder: "Sample Investor" },
  { id: "p3", name: "Empty", brokerage: null, accountHolder: null },
];

function client(over: Partial<RecordCorpActionClient> = {}): RecordCorpActionClient {
  const holdings: Record<string, { instrumentId: string; quantity: string }[]> = {
    p1: [{ instrumentId: "i-bbri", quantity: "6400" }],
    p2: [{ instrumentId: "i-bbri", quantity: "10" }],
    p3: [],
  };
  return {
    searchInstruments: vi.fn(async (q: string) => (q.includes("n") ? [NCGX] : [BBRI])),
    lookupInstruments: vi.fn(async () => []),
    createCorporateAction: vi.fn(),
    createMerger: vi.fn(),
    getHoldings: vi.fn(async (id: string) => ({
      holdings: (holdings[id] ?? []).map((h) => ({
        ...h,
        avgCost: "0",
        costBasis: "0",
        realizedPnL: "0",
        costCurrency: "IDR",
      })),
      anomalies: [],
    })),
    ...over,
  } as unknown as RecordCorpActionClient;
}

function renderForm(c: RecordCorpActionClient, isAdmin = true) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <RecordCorporateActionForm
        client={c}
        portfolioId="p1"
        portfolios={PORTFOLIOS}
        onPortfolioChange={vi.fn()}
        isAdmin={isAdmin}
      />
    </NextIntlClientProvider>,
  );
}

const panel = () => screen.getByRole("region", { name: m.whatChanges.title });

async function pickBbri() {
  fireEvent.change(screen.getByLabelText(m.search), { target: { value: "bb" } });
  fireEvent.click(await screen.findByRole("button", { name: /BBRI/ }));
}

describe("instrument event: type pills", () => {
  it("shows the four types to an admin, the selected one pressed, and names the submit after it", () => {
    renderForm(client());
    const group = screen.getByRole("group", { name: m.eventType });
    const pills = within(group).getAllByRole("button");
    expect(pills.map((p) => p.textContent)).toEqual([
      m.pill.split,
      m.pill.bonus,
      m.pill.rights,
      m.pill.merger,
    ]);
    expect(within(group).getByRole("button", { name: m.pill.split })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: m.submitSplit })).toBeInTheDocument();
    fireEvent.click(within(group).getByRole("button", { name: m.pill.bonus }));
    expect(screen.getByRole("button", { name: m.submitBonus })).toBeInTheDocument();
    fireEvent.click(within(group).getByRole("button", { name: m.pill.rights }));
    expect(screen.getByRole("button", { name: m.submitRights })).toBeInTheDocument();
  });

  it("offers a non-admin the Merger pill only", () => {
    renderForm(client(), false);
    const pills = within(screen.getByRole("group", { name: m.eventType })).getAllByRole("button");
    expect(pills.map((p) => p.textContent)).toEqual([m.pill.merger]);
  });
});

describe("instrument event: What changes", () => {
  it("hints until an instrument and a ratio are there, without reading holdings", () => {
    const c = client();
    renderForm(c);
    expect(panel()).toHaveTextContent(m.whatChanges.hint);
    expect(c.getHoldings).not.toHaveBeenCalled();
  });

  it("applies a split to every depot that holds the instrument", async () => {
    renderForm(client());
    await pickBbri();
    // The context line under the picked instrument: two depots, 6,410 shares in all.
    expect(await screen.findByText("Held in 2 depots · 6,410 shares")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
    await waitFor(() => expect(panel()).toHaveTextContent("StockbitSample Investor6,400 → 12,800"));
    expect(panel()).toHaveTextContent("BibitSample Investor10 → 20");
    expect(panel()).not.toHaveTextContent("Empty");
    expect(panel()).toHaveTextContent("Every share becomes 2; the total cost stays the same.");
  });

  it("adds a bonus on top of the holding (0.1 per share, not ×0.1)", async () => {
    renderForm(client());
    fireEvent.click(screen.getByRole("button", { name: m.pill.bonus }));
    await pickBbri();
    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "0.1" } });
    await waitFor(() => expect(panel()).toHaveTextContent("StockbitSample Investor6,400 → 7,040"));
    expect(panel()).toHaveTextContent("BibitSample Investor10 → 11");
  });

  it("says a rights issue changes no quantity", () => {
    renderForm(client());
    fireEvent.click(screen.getByRole("button", { name: m.pill.rights }));
    expect(panel()).toHaveTextContent(m.whatChanges.rights);
  });

  it("says when no depot holds the instrument", async () => {
    renderForm(client({ getHoldings: vi.fn(async () => ({ holdings: [], anomalies: [] })) }));
    await pickBbri();
    expect(await screen.findByText(m.heldNowhere)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
    await waitFor(() =>
      expect(panel()).toHaveTextContent("No depot holds BBRI now, so no quantity changes."),
    );
  });

  it("stays a hint for a ratio that is not a positive number", async () => {
    renderForm(client());
    await pickBbri();
    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "-2" } });
    expect(panel()).toHaveTextContent(m.whatChanges.hint);
  });

  it("shows a merger as shares out → shares in for its one depot", async () => {
    renderForm(client());
    fireEvent.click(screen.getByRole("button", { name: m.pill.merger }));
    expect(panel()).toHaveTextContent(m.whatChanges.mergerHint);
    expect(screen.getByText(m.mergerScope)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(m.mergerFrom), { target: { value: "bb" } });
    fireEvent.click(await screen.findByRole("button", { name: /BBRI/ }));
    expect(await screen.findByText("You hold 6,400 in this depot")).toBeInTheDocument();
    expect(
      screen.getByText(
        "A merger is recorded for one depot. Another depot holding BBRI needs its own.",
      ),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(m.mergerTo), { target: { value: "n" } });
    fireEvent.click(await screen.findByRole("button", { name: /NCGX/ }));
    fireEvent.change(screen.getByLabelText(m.mergerOutQty), { target: { value: "4700" } });
    fireEvent.change(screen.getByLabelText(m.mergerInQty), { target: { value: "940" } });
    expect(panel()).toHaveTextContent("StockbitSample Investor4,700 BBRI → 940 NCGX");
    expect(panel()).toHaveTextContent("Cost basis carries over to NCGX; no sale is booked.");
    fireEvent.click(screen.getByLabelText(m.mergerTaxable));
    expect(panel()).toHaveTextContent(
      "The gain is realised at the market value, which becomes the cost basis of NCGX.",
    );
  });

  it("leaves the panel a hint when the client cannot read holdings", async () => {
    renderForm(client({ getHoldings: undefined }));
    await pickBbri();
    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
    expect(screen.queryByText(/Held in/)).toBeNull();
    expect(panel()).toHaveTextContent(m.whatChanges.hint);
  });

  it("shows no quantities, not 'not held', when a depot's holdings can't be read", async () => {
    const getHoldings = vi.fn(async (id: string) => {
      if (id === "p2") throw new Error("429");
      return { holdings: [], anomalies: [] };
    });
    renderForm(client({ getHoldings } as Partial<RecordCorpActionClient>));
    await pickBbri();
    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
    await waitFor(() => expect(panel()).toHaveTextContent(m.whatChanges.unreadable));
    expect(screen.queryByText(m.heldNowhere)).toBeNull();
  });

  it("names each depot's owner and says a past ex-date applies to today's quantities", async () => {
    renderForm(client());
    await pickBbri();
    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
    await waitFor(() => expect(panel()).toHaveTextContent("StockbitSample Investor6,400 → 12,800"));
    expect(panel()).not.toHaveTextContent(m.whatChanges.past);
    fireEvent.change(screen.getByLabelText(m.exDate, { selector: "input" }), {
      target: { value: "2020-01-02" },
    });
    expect(panel()).toHaveTextContent(m.whatChanges.past);
  });

  describe("quantities on the ex-date", () => {
    const exDateInput = () => screen.getByLabelText(m.exDate, { selector: "input" });
    const asOf = (positions: { portfolioId: string; quantity: string }[]) =>
      vi.fn(async () => ({ positions }));

    it("shows each depot's quantity on a past ex-date, without the 'today's' note", async () => {
      const getHoldingsAsOf = asOf([{ portfolioId: "p1", quantity: "40" }]);
      renderForm(client({ getHoldingsAsOf } as Partial<RecordCorpActionClient>));
      await pickBbri();
      fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
      fireEvent.change(exDateInput(), { target: { value: "2020-01-02" } });
      await waitFor(() => expect(panel()).toHaveTextContent("Stockbit"));
      await waitFor(() => expect(panel()).toHaveTextContent("40 → 80"));
      expect(panel()).not.toHaveTextContent("6,400");
      expect(panel()).not.toHaveTextContent(m.whatChanges.past);
      expect(getHoldingsAsOf).toHaveBeenCalledWith("i-bbri", "2020-01-02");
    });

    it("says nothing was held on the ex-date when the read comes back empty", async () => {
      renderForm(client({ getHoldingsAsOf: asOf([]) } as Partial<RecordCorpActionClient>));
      await pickBbri();
      fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
      fireEvent.change(exDateInput(), { target: { value: "2020-01-02" } });
      await waitFor(() => expect(panel()).toHaveTextContent("No depot held BBRI on the ex-date"));
    });

    it("keeps today's holdings for a future ex-date and never asks for an as-of figure", async () => {
      const getHoldingsAsOf = asOf([{ portfolioId: "p1", quantity: "40" }]);
      renderForm(client({ getHoldingsAsOf } as Partial<RecordCorpActionClient>));
      await pickBbri();
      fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
      fireEvent.change(exDateInput(), { target: { value: "2999-01-02" } });
      await waitFor(() => expect(panel()).toHaveTextContent("6,400 → 12,800"));
      expect(panel()).not.toHaveTextContent(m.whatChanges.past);
      expect(getHoldingsAsOf).not.toHaveBeenCalled();
    });

    it("falls back to today's quantities and its note when the as-of read fails", async () => {
      const getHoldingsAsOf = vi.fn(async () => {
        throw new Error("500");
      });
      renderForm(client({ getHoldingsAsOf } as Partial<RecordCorpActionClient>));
      await pickBbri();
      fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2" } });
      fireEvent.change(exDateInput(), { target: { value: "2020-01-02" } });
      await waitFor(() => expect(panel()).toHaveTextContent(m.whatChanges.past));
      expect(panel()).toHaveTextContent("6,400 → 12,800");
      expect(panel()).not.toHaveTextContent(m.whatChanges.notHeldAsOf.slice(0, 12));
    });
  });
});
