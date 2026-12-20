import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Dialog } from "@/components/ui/dialog";
import { AddOverlay } from "@/components/add-flow/add-overlay";
import messages from "../messages/en.json";

const refresh = vi.fn();
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

const OLD = {
  id: "i-old",
  isin: null,
  wkn: null,
  symbol: "OLDF",
  market: "XETRA",
  assetClass: "etf",
  unit: "shares",
  currency: "EUR",
  name: "Old fund",
};
const NEW = { ...OLD, id: "i-new", symbol: "NEWF", name: "New fund" };
const api = {
  searchInstruments: vi.fn(async (q: string) => (q.includes("new") ? [NEW] : [OLD])),
  lookupInstruments: vi.fn(async () => []),
  createCorporateAction: vi.fn(async () => ({})),
  createMerger: vi.fn(async (_portfolioId: string, _body: unknown) => ({})),
  getHoldings: vi.fn(async () => ({
    holdings: [{ instrumentId: "i-old", quantity: "48" }],
    anomalies: [],
  })),
};
vi.mock("@/lib/api", () => ({ useApiClient: () => api }));

import { EventFlow } from "../src/components/record-corporate-action/event-flow";

const m = messages.CorpAction;
const PORTFOLIOS = [
  { id: "p1", name: "Main depot", brokerage: null, accountHolder: "Sample Investor" },
  { id: "p2", name: "Second", brokerage: null, accountHolder: null },
];

function renderOverlay(defaultPortfolioId = "p1") {
  const onClose = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog open>
        <AddOverlay flow="event" onFlowChange={vi.fn()} onClose={onClose}>
          <EventFlow
            portfolios={PORTFOLIOS}
            defaultPortfolioId={defaultPortfolioId}
            isAdmin={false}
          />
        </AddOverlay>
      </Dialog>
    </NextIntlClientProvider>,
  );
  return onClose;
}

describe("EventFlow in the add overlay", () => {
  it("hands the merger's depot picker the host's depot codes", () => {
    const code = { owner: "code-blue", country: "code-red", depot: "code-green" } as const;
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Dialog open>
          <AddOverlay flow="event" onFlowChange={vi.fn()} onClose={vi.fn()}>
            <EventFlow
              portfolios={[{ ...PORTFOLIOS[0]!, depotCode: code, country: "DE" }, PORTFOLIOS[1]!]}
              defaultPortfolioId="p1"
              isAdmin={false}
            />
          </AddOverlay>
        </Dialog>
      </NextIntlClientProvider>,
    );
    const trigger = screen.getByRole("button", { name: /Main depot · Sample Investor · Germany/ });
    expect(trigger.querySelectorAll("[data-token]")).toHaveLength(3);
  });

  it("names the merger's depot in the header line and puts What changes in the side column", () => {
    renderOverlay();
    expect(document.querySelector("[data-add-line]")).toHaveTextContent(
      "Main depot · Sample Investor",
    );
    const side = document.querySelector("[data-add-side]")!;
    expect(side).toHaveTextContent(m.whatChanges.title);
  });

  it("records a merger in the first depot if the default is missing, then closes and refreshes", async () => {
    const onClose = renderOverlay("deleted");
    fireEvent.change(screen.getByLabelText(m.mergerFrom), { target: { value: "old" } });
    fireEvent.click(await screen.findByRole("button", { name: /OLDF/ }));
    fireEvent.change(screen.getByLabelText(m.mergerTo), { target: { value: "new" } });
    fireEvent.click(await screen.findByRole("button", { name: /NEWF/ }));
    fireEvent.change(screen.getByLabelText(m.mergerOutQty), { target: { value: "48" } });
    fireEvent.change(screen.getByLabelText(m.mergerInQty), { target: { value: "24" } });
    fireEvent.change(screen.getByLabelText(m.mergerDate, { selector: "input" }), {
      target: { value: "2026-03-01" },
    });
    const submit = screen.getByRole("button", { name: m.mergerSubmit });
    expect(submit.closest("[data-add-footer]")).not.toBeNull();
    fireEvent.click(submit);
    await waitFor(() => expect(api.createMerger).toHaveBeenCalledTimes(1));
    expect(api.createMerger.mock.calls[0]![0]).toBe("p1");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(refresh).toHaveBeenCalled();
  });
});
