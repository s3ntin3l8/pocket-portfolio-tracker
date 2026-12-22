import { vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import {
  AddTransactionForm,
  type AddTransactionClient,
} from "../src/components/add-transaction-form";
import { type Instrument } from "@portfolio/api-client";
import messages from "../messages/en.json";

export const getSourceDocumentUrl = vi.fn(async () => ({
  url: "https://storage.example/settlement.pdf?sig=test",
  filename: "settlement.pdf",
  mimeType: "application/pdf",
}));

export const m = messages.Manage.tx;

export const INSTRUMENT: Instrument = {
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

export function makeClient(over: Partial<AddTransactionClient> = {}): AddTransactionClient {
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

export function renderForm(client: AddTransactionClient, onSuccess = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AddTransactionForm client={client} portfolioId="p1" onSuccess={onSuccess} />
    </NextIntlClientProvider>,
  );
  return onSuccess;
}

export const EDIT_INITIAL = {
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

export const tb = messages.ByHand;
export const TYPE_LABEL: Record<string, string> = { ...messages.TxType, bonus_cash: tb.bonusCash };

/** The "More" pill (its name is the chosen tray type once one is chosen). */
export function morePill(): HTMLElement {
  const row = screen.getByRole("group", { name: tb.typeLabel });
  return row.querySelector<HTMLElement>("button[aria-expanded]")!;
}

/** Choose a type the way a user does: its pill in the row, else from the tray. */
export function selectType(label: string) {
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
export function selectBucket(label: string) {
  const first: Record<string, string> = {
    [m.bucketCash]: TYPE_LABEL.deposit,
    [m.bucketIncome]: TYPE_LABEL.dividend,
    [m.bucketTrade]: TYPE_LABEL.buy,
    [m.bucketTransfer]: TYPE_LABEL.transfer_in,
  };
  selectType(first[label] ?? label);
}

export function selectSubType(label: string) {
  selectType(label);
}

export function openCustomInstrument() {
  fireEvent.click(screen.getByRole("button", { name: tb.customLink }));
}

/** Fees and tax sit inline now: nothing to open. */
export function openExtras() {}

export function openAdvanced() {
  fireEvent.click(screen.getByRole("button", { name: tb.advanced }));
}
