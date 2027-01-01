import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { AddTransactionForm } from "../src/components/add-transaction-form";
import { ReceiptPhone, type ReceiptModel } from "../src/components/add-transaction-form/receipt";
import { receiptFigures } from "../src/components/add-transaction-form/totals";
import { TypeRow } from "../src/components/add-transaction-form/type-row";
import { type Instrument, type SourceSummary } from "@portfolio/api-client";
import { useTransactionForm } from "../src/components/add-transaction-form/use-transaction-form";
import messages from "../messages/en.json";
import {
  getSourceDocumentUrl,
  m,
  INSTRUMENT,
  makeClient,
  renderForm,
  EDIT_INITIAL,
  openCustomInstrument,
  tb,
} from "./add-transaction-form-helpers";

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ getSourceDocumentUrl }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty("--transition-collapsible");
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

describe("AddTransactionForm — the custom instrument collapsible", () => {
  it("keeps the panel id mounted, opens the fields and closes them again", () => {
    renderForm(makeClient());
    const toggle = screen.getByRole("button", { name: tb.customLink });
    const panel = document.getElementById("tx-custom-instrument-panel")!;
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("hidden");
    expect(panel).toHaveAttribute("data-open", "false");
    expect(screen.queryByLabelText(m.kind)).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel).not.toHaveAttribute("hidden");
    expect(panel).toHaveAttribute("data-open", "true");
    expect(screen.getByLabelText(m.kind)).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("hidden");
    expect(panel).toHaveAttribute("data-open", "false");
    expect(screen.queryByLabelText(m.kind)).toBeNull();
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

describe("ReceiptPhone collapsible", () => {
  const model: ReceiptModel = {
    type: "buy",
    figures: receiptFigures("buy", "10", "100", "0", "0"),
    currency: "EUR",
    symbol: "VWCE",
    depot: null,
    date: "2026-06-01",
    after: null,
    converted: null,
  };

  function renderPhone() {
    return render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReceiptPhone model={model} />
      </NextIntlClientProvider>,
    );
  }

  it("keeps the full receipt unmounted closed, opens it and unmounts at once under reduced motion", () => {
    const { container } = renderPhone();
    const toggle = screen.getByRole("button");
    const root = container.querySelector(".collapsible")!;
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(root).toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "false");
    expect(screen.queryByRole("region", { name: tb.receipt.title })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(root).not.toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "true");
    expect(screen.getByRole("region", { name: tb.receipt.title })).toBeInTheDocument();

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(root).toHaveAttribute("hidden");
      expect(root).toHaveAttribute("data-open", "false");
      expect(screen.queryByRole("region", { name: tb.receipt.title })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });
});

describe("TypeRow collapsible", () => {
  function renderRow() {
    return render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TypeRow type="buy" onSelect={vi.fn()} loanRepaymentAvailable={false} />
      </NextIntlClientProvider>,
    );
  }

  it("keeps the extra-types tray unmounted closed, opens it and unmounts at once under reduced motion", () => {
    renderRow();
    const toggle = screen.getByRole("button", { name: tb.more });
    const root = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(root).toHaveClass("collapsible");
    expect(root).toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "false");
    expect(screen.queryByRole("group", { name: tb.group.cash })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(root).not.toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "true");
    expect(screen.getByRole("group", { name: tb.group.cash })).toBeInTheDocument();

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(root).toHaveAttribute("hidden");
      expect(root).toHaveAttribute("data-open", "false");
      expect(screen.queryByRole("group", { name: tb.group.cash })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });
});
