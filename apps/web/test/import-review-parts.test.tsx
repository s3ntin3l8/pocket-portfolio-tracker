import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import {
  CostBasisInput,
  confirmOutcome,
  formatAmount,
  formatDay,
  formatQty,
  wantsCostBasisInput,
} from "../src/components/import-review/parts";
import {
  PortfolioPicker,
  codedPickerLabel,
  codedPortfolioLabel,
} from "../src/components/portfolio-picker";
import { depotCode } from "../src/lib/holdings-map/depot-code";
import type { ImportDraft } from "../src/components/import-flow/types";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

const base: ImportDraft = {
  assetClass: "etf",
  action: "buy",
  name: "Fund",
  quantity: "1",
  unit: "shares",
  price: "10",
  currency: "EUR",
  executedAt: "2026-02-01",
  confidence: 0.99,
};

describe("confirmOutcome", () => {
  it("never counts the very same record as added, even with a mark", () => {
    const likelyDuplicate = {
      kind: "duplicate" as const,
      source: "csv",
      executedAt: "2026-02-01",
      sameRecord: true,
    };
    const outcome = confirmOutcome([{ ...base, uid: "a", likelyDuplicate }], new Set(["a"]));
    expect(outcome).toMatchObject({ added: 0, addedAnyway: 0, duplicates: 1, sameRecords: 1 });
  });

  it("counts what Confirm adds, skips and folds in, and what needs attention", () => {
    const outcome = confirmOutcome([
      base,
      { ...base, likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-02-01" } },
      { ...base, likelyDuplicate: { kind: "enrichment", source: "pdf", executedAt: "2026-02-01" } },
      // Missing cost basis and low confidence: one draft, counted once under attention.
      { ...base, action: "transfer_in", price: "0", confidence: 0.5 },
      { ...base, confidence: 0.89 },
    ]);
    expect(outcome).toEqual({
      added: 3,
      addedAnyway: 0,
      duplicates: 1,
      sameRecords: 0,
      enrichments: 1,
      costBasis: 1,
      lowConfidence: 2,
      attention: 2,
    });
  });

  it("counts a duplicate marked Add anyway as added, with its own attention", () => {
    const dup = {
      ...base,
      uid: "d1",
      action: "transfer_in",
      price: "0",
      likelyDuplicate: { kind: "duplicate" as const, source: "csv", executedAt: "2026-02-01" },
    };
    expect(confirmOutcome([dup, { ...dup, uid: "d2" }], new Set(["d1"]))).toMatchObject({
      added: 1,
      addedAnyway: 1,
      duplicates: 1,
      costBasis: 1,
      attention: 1,
    });
  });

  it("does not count a duplicate that Confirm leaves out as blocking or needing attention", () => {
    const outcome = confirmOutcome([
      {
        ...base,
        action: "transfer_in",
        price: "0",
        confidence: 0.5,
        likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-02-01" },
      },
    ]);
    expect(outcome).toMatchObject({ duplicates: 1, costBasis: 0, lowConfidence: 0, attention: 0 });
  });

  it("stops counting a transfer once its cost basis is in", () => {
    expect(confirmOutcome([{ ...base, action: "transfer_in", price: "95.20" }]).costBasis).toBe(0);
    // A trailing point is still being typed; the payload strips it, so it counts as priced.
    expect(confirmOutcome([{ ...base, action: "transfer_in", price: "45." }]).costBasis).toBe(0);
  });
});

describe("wantsCostBasisInput", () => {
  it("keeps the input for a priced transfer the parser flagged, but not for other drafts", () => {
    expect(wantsCostBasisInput({ ...base, action: "transfer_in", price: "0" })).toBe(true);
    expect(
      wantsCostBasisInput({ ...base, action: "transfer_in", attention: ["needs_cost_basis"] }),
    ).toBe(true);
    expect(wantsCostBasisInput({ ...base, action: "transfer_out", price: "0" })).toBe(false);
  });
});

describe("formatting", () => {
  it("formats days as day, short month and year in UTC", () => {
    expect(formatDay("2026-11-28", "en")).toBe("28 Nov 2026");
    expect(formatDay("2026-11-28T23:30:00Z", "en", false)).toBe("28 Nov");
    expect(formatDay("not a date", "en")).toBe("not a date");
  });

  it("groups amounts and quantities for the locale and keeps a non-number as is", () => {
    expect(formatAmount("3280", "en")).toBe("3,280.00");
    expect(formatAmount("3280", "id")).toBe("3.280,00");
    expect(formatQty("0.77860", "en")).toBe("0.7786");
    expect(formatAmount("abc", "en")).toBe("abc");
  });
});

describe("PortfolioPicker", () => {
  const portfolios = [
    {
      id: "p1",
      name: "Trade Republic",
      brokerage: "Trade Republic",
      accountHolder: "Sample Investor",
    },
    { id: "p2", name: "Kids", brokerage: "Bibit", accountHolder: "Sample Child" },
  ];

  it("names a depot named after its broker once", () => {
    expect(codedPortfolioLabel(portfolios[0]!)).toBe("Trade Republic · Sample Investor");
    expect(codedPortfolioLabel(portfolios[1]!)).toBe("Kids · Bibit · Sample Child");
  });

  // DESIGN.md "The Blocks Only Rule": with a code, owner AND country are printed (#1380).
  it("adds the country to a coded label when the portfolio carries one", () => {
    const p = { id: "p", name: "Main", brokerage: null, accountHolder: "Sam" };
    expect(codedPickerLabel(p, "en", "No country")).toBe("Main · Sam");
    expect(codedPickerLabel({ ...p, country: "DE" }, "en", "No country")).toBe(
      "Main · Sam · Germany",
    );
    expect(codedPickerLabel({ ...p, country: null }, "en", "No country")).toBe(
      "Main · Sam · No country",
    );
  });

  it("shows the depot code and the full label when codes are given", () => {
    const coded = [
      { id: "p1", accountHolderId: "h1", country: "DE" },
      { id: "p2", accountHolderId: "h2", country: "ID" },
    ];
    const codes = new Map(coded.map((p) => [p.id, depotCode(p, coded)]));
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PortfolioPicker
          portfolios={portfolios}
          value="p1"
          onChange={vi.fn()}
          ariaLabel="Import into"
          depotCodes={codes}
        />
      </NextIntlClientProvider>,
    );
    const trigger = screen.getByRole("button", {
      name: "Import into: Trade Republic · Sample Investor",
    });
    expect(trigger).toHaveTextContent("Trade Republic · Sample Investor");
    expect(container.querySelectorAll("[data-token]")).toHaveLength(3);
  });

  it("shows placeholder when value is empty and placeholder is provided", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PortfolioPicker
          portfolios={portfolios}
          value=""
          onChange={vi.fn()}
          ariaLabel="Into"
          placeholder="Choose a depot"
        />
      </NextIntlClientProvider>,
    );
    const trigger = screen.getByRole("button", { name: "Into: Choose a depot" });
    expect(trigger).toHaveTextContent("Choose a depot");
  });

  it("includes the selected depot name in aria-label in placeholder mode without depotCodes", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PortfolioPicker
          portfolios={portfolios}
          value="p1"
          onChange={vi.fn()}
          ariaLabel="Into"
          placeholder="Choose a depot"
        />
      </NextIntlClientProvider>,
    );
    const trigger = screen.getByRole("button", { name: "Into: Trade Republic" });
    expect(trigger).toHaveTextContent("Trade Republic");
  });
});

describe("CostBasisInput", () => {
  it("types an Indonesian cost basis as a canonical string and clears it to zero", () => {
    const onUpdate = vi.fn();
    function EditableCostBasis() {
      const [price, setPrice] = useState("0");
      return (
        <CostBasisInput
          draft={{
            ...base,
            uid: "transfer",
            importId: "imp1",
            _serverIdx: 0,
            action: "transfer_in",
            price,
          }}
          onUpdate={(uid, patch) => {
            onUpdate(uid, patch);
            setPrice(patch.price!);
          }}
        />
      );
    }
    render(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <EditableCostBasis />
      </NextIntlClientProvider>,
    );
    const input = screen.getByRole("textbox", { name: idMessages.Import.review.costBasisLabel });
    expect(input).toHaveValue("");
    fireEvent.change(input, { target: { value: "45," } });
    expect(input).toHaveProperty("selectionStart", 3);
    fireEvent.change(input, { target: { value: "45,30" } });
    expect(input).toHaveValue("45,30");
    expect(onUpdate).toHaveBeenLastCalledWith("transfer", { price: "45.30" });
    fireEvent.change(input, { target: { value: "" } });
    expect(onUpdate).toHaveBeenLastCalledWith("transfer", { price: "0" });
    expect(input).toHaveValue("");
  });
});
