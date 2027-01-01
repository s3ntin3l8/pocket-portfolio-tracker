import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { ImportReview } from "../src/components/import-review";
import type { ReviewDraft } from "../src/components/import-flow/types";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

const DRAFTS: ReviewDraft[] = [
  {
    uid: "a",
    importId: "imp1",
    _serverIdx: 0,
    assetClass: "gold",
    action: "buy",
    name: "Antam Gold",
    quantity: "5",
    unit: "grams",
    price: "1150000",
    fees: "0",
    currency: "IDR",
    executedAt: "2026-02-08",
    confidence: 0.94,
  },
  {
    uid: "b",
    importId: "imp1",
    _serverIdx: 1,
    assetClass: "stock",
    action: "buy",
    name: "Apple Inc",
    quantity: "3",
    unit: "shares",
    price: "150",
    fees: "0",
    currency: "USD",
    executedAt: "2026-02-07",
    confidence: 0.72,
  },
  {
    uid: "c",
    importId: "imp1",
    _serverIdx: 2,
    assetClass: "bond",
    action: "sell",
    name: "FR Bond",
    quantity: "1",
    unit: "units",
    price: "980",
    fees: "0",
    currency: "EUR",
    executedAt: "2026-02-05",
    confidence: 0.88,
  },
];

function handlers() {
  return {
    onUpdate: vi.fn(),
    onRemove: vi.fn(),
    onRemoveMany: vi.fn(),
    onConfirm: vi.fn(),
    onDiscard: vi.fn(),
  };
}

function renderReview(drafts: ReviewDraft[] = DRAFTS, h: ReturnType<typeof handlers> = handlers()) {
  const utils = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ImportReview drafts={drafts} {...h} />
    </NextIntlClientProvider>,
  );
  // Re-render helper that preserves component state across drafts changes.
  const rerender = (next: ReviewDraft[]) =>
    utils.rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ImportReview drafts={next} {...h} />
      </NextIntlClientProvider>,
    );
  return { ...utils, rerender, ...h };
}

const tr = messages.Import.review;
const tx = messages.TxType;

/** The final Discard/Confirm row under the list (the summary and the phone bar repeat them). */
const endRow = () => within(screen.getByTestId("import-review-end"));
const summary = () => within(screen.getByTestId("import-review-summary"));
const phoneBar = () => within(screen.getByTestId("import-review-phone-bar"));
/** The drafts table (the cards below it are a list). */
const table = () => within(screen.getByRole("table"));
const cards = () => within(screen.getByRole("list", { name: messages.Import.draftsTable }));

describe("ImportReview", () => {
  it("edits a localized quantity and clears fees in the Indonesian dialog", () => {
    const h = handlers();
    const { Import: m } = idMessages;
    render(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <ImportReview drafts={DRAFTS} {...h} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(table().getByRole("button", { name: `${m.review.edit.open}: Apple Inc` }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(m.fields.quantity), { target: { value: "1,5" } });
    expect(h.onUpdate).toHaveBeenCalledWith("b", { quantity: "1.5" });
    fireEvent.change(dialog.getByLabelText(m.fields.fees), { target: { value: "" } });
    expect(h.onUpdate).toHaveBeenCalledWith("b", { fees: null });
  });

  it("renders one table row and one card per draft", () => {
    renderReview();
    expect(table().getByText("Antam Gold")).toBeInTheDocument();
    expect(table().getByText("Apple Inc")).toBeInTheDocument();
    expect(table().getByText("FR Bond")).toBeInTheDocument();
    expect(cards().getAllByRole("listitem")).toHaveLength(3);
  });

  it("select-all then remove-selected (two-step) removes every draft", () => {
    const { onRemoveMany } = renderReview();
    fireEvent.click(screen.getByLabelText(tr.selectAll));
    fireEvent.click(screen.getAllByRole("button", { name: tr.batch.remove })[0]!);
    // Nothing is removed until the second step.
    expect(onRemoveMany).not.toHaveBeenCalled();
    const confirmRegion = screen.getAllByText(tr.batch.removePrompt)[0]!.parentElement!;
    fireEvent.click(within(confirmRegion).getByRole("button", { name: tr.batch.removeConfirm }));
    expect(onRemoveMany).toHaveBeenCalledWith(["a", "b", "c"]);
  });

  it("shows the select-all checkbox as mixed when only some drafts are selected", () => {
    renderReview();
    const selectAll = screen.getByLabelText(tr.selectAll);
    expect(selectAll).toHaveAttribute("aria-checked", "false");
    fireEvent.click(table().getByLabelText(`${tr.selectRow}: Apple Inc`));
    expect(selectAll).toHaveAttribute("aria-checked", "mixed");
  });

  it("keeps a selection on the right draft after the array reindexes", () => {
    const { rerender } = renderReview();
    fireEvent.click(table().getByLabelText(`${tr.selectRow}: Apple Inc`));
    // Remove draft "a" upstream: "b" moves from index 1 to 0 but stays selected.
    rerender([DRAFTS[1]!, DRAFTS[2]!]);
    expect(table().getByLabelText(`${tr.selectRow}: Apple Inc`)).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(table().getByLabelText(`${tr.selectRow}: FR Bond`)).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("filters to low-confidence drafts with the needs-review switch", () => {
    renderReview();
    fireEvent.click(screen.getByLabelText(tr.filters.needsReview));
    expect(table().queryByText("Antam Gold")).not.toBeInTheDocument(); // 0.94
    expect(table().getByText("Apple Inc")).toBeInTheDocument(); // 0.72
    expect(table().getByText("FR Bond")).toBeInTheDocument(); // 0.88
    expect(screen.getByText("Showing 2 of 3")).toBeInTheDocument();
  });

  it("narrows rows with the name search, and clears it", () => {
    renderReview();
    const search = screen.getByLabelText(tr.filters.search);
    fireEvent.change(search, { target: { value: "apple" } });
    expect(table().getByText("Apple Inc")).toBeInTheDocument();
    expect(table().queryByText("Antam Gold")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: tr.filters.searchClear }));
    expect(search).toHaveValue("");
    expect(table().getByText("Antam Gold")).toBeInTheDocument();
  });

  it("searches the symbol, ISIN and WKN too", () => {
    renderReview([
      { ...DRAFTS[0]!, ticker: "ANTM", isin: "ID1000106800" },
      { ...DRAFTS[1]!, wkn: "865985" },
      DRAFTS[2]!,
    ]);
    const search = screen.getByLabelText(tr.filters.search);
    fireEvent.change(search, { target: { value: "antm" } });
    expect(table().getByText("Antam Gold")).toBeInTheDocument();
    expect(table().queryByText("Apple Inc")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "865985" } });
    expect(table().getByText("Apple Inc")).toBeInTheDocument();
    expect(table().queryByText("Antam Gold")).not.toBeInTheDocument();
  });

  it("confirm-selected passes the right uid even while a filter hides other rows", () => {
    const { onConfirm } = renderReview();
    fireEvent.click(table().getByLabelText(`${tr.selectRow}: FR Bond`));
    fireEvent.click(screen.getByRole("button", { name: tr.assetClass.bond }));
    fireEvent.click(screen.getAllByRole("button", { name: tr.batch.confirmSelected })[0]!);
    expect(onConfirm).toHaveBeenCalledWith(["c"], []);
  });

  it("OR-filters within a dimension (buy OR sell shows both), and All clears it", () => {
    renderReview();
    const actions = within(screen.getByRole("group", { name: tr.filters.action }));
    fireEvent.click(actions.getByRole("button", { name: tx.sell }));
    expect(table().queryByText("Apple Inc")).not.toBeInTheDocument();
    expect(table().getByText("FR Bond")).toBeInTheDocument();
    expect(actions.getByRole("button", { name: tr.filters.all })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.click(actions.getByRole("button", { name: tx.buy }));
    expect(table().getByText("Antam Gold")).toBeInTheDocument();
    expect(table().getByText("FR Bond")).toBeInTheDocument();

    fireEvent.click(actions.getByRole("button", { name: tr.filters.all }));
    expect(actions.getByRole("button", { name: tx.sell })).toHaveAttribute("aria-pressed", "false");
    expect(table().getByText("Apple Inc")).toBeInTheDocument();
  });

  it("opens the phone filters behind the Filters button", () => {
    renderReview();
    const button = screen.getByRole("button", { name: tr.filters.button });
    const panel = document.getElementById(button.getAttribute("aria-controls")!)!;
    expect(panel).toHaveClass("hidden");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveClass("flex");
  });

  it("renders attention issues as rows and cards, and maps them via the Map button", () => {
    const onMapIssue = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ImportReview
          drafts={DRAFTS}
          {...handlers()}
          onMapIssue={onMapIssue}
          issues={[
            {
              eventId: "ev-9",
              eventType: "SSP_CORPORATE_ACTION_INSTRUMENT",
              severity: "attention",
              message:
                "SSP_CORPORATE_ACTION_INSTRUMENT without a share count — check the event details",
              raw: {
                name: "Acme Corp",
                isin: "US123",
                currency: "EUR",
                executedAt: "2026-02-01",
                amount: 0,
                shares: 2,
              },
            },
            {
              eventId: "ev-10",
              eventType: "CARD_VERIFICATION",
              severity: "info",
              message: "card verification",
            },
          ]}
        />
      </NextIntlClientProvider>,
    );
    // Ignorable info events are in the <details> disclosure.
    expect(screen.getByText("1 ignored event")).toBeInTheDocument();
    expect(screen.getByText("card verification")).toBeInTheDocument();
    // The attention event is counted in the summary and listed as a row and a card.
    expect(summary().getAllByText("event needs mapping").length).toBeGreaterThan(0);
    expect(table().getByText("Acme Corp")).toBeInTheDocument();
    expect(cards().getByText("Acme Corp")).toBeInTheDocument();
    // Open the map dialog via the row's Map button and save.
    fireEvent.click(table().getByRole("button", { name: tr.issues.map }));
    fireEvent.click(screen.getByRole("button", { name: tr.issues.mapSave }));
    expect(onMapIssue).toHaveBeenCalledTimes(1);
    const [eventId, draft] = onMapIssue.mock.calls[0];
    expect(eventId).toBe("ev-9");
    // SSP_CORPORATE_ACTION_INSTRUMENT prefills as bonus with the raw share count.
    expect(draft).toMatchObject({
      externalId: "ev-9",
      name: "Acme Corp",
      isin: "US123",
      action: "bonus",
      quantity: "2",
      price: "0",
    });
  });

  it("edits a draft via the dialog and reports the right uid", () => {
    const { onUpdate } = renderReview();
    fireEvent.click(table().getByRole("button", { name: `${tr.edit.open}: Apple Inc` }));
    fireEvent.change(screen.getByDisplayValue("Apple Inc"), {
      target: { value: "Apple 2" },
    });
    expect(onUpdate).toHaveBeenCalledWith("b", { name: "Apple 2" });
  });

  it("opens the editor from a card and removes the draft from there", () => {
    const { onRemove } = renderReview();
    fireEvent.click(cards().getByRole("button", { name: "Edit draft FR Bond, 5 Feb 2026" }));
    expect(screen.getByDisplayValue("FR Bond")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: messages.Import.remove }));
    expect(onRemove).toHaveBeenCalledWith("c");
  });

  it("removes a draft with the row's remove button, but never the last one", () => {
    const { onRemove } = renderReview();
    fireEvent.click(table().getByRole("button", { name: `${messages.Import.remove}: FR Bond` }));
    expect(onRemove).toHaveBeenCalledWith("c");
  });

  it("hides the row remove button when only one draft is left", () => {
    renderReview([DRAFTS[0]!]);
    expect(
      table().queryByRole("button", { name: `${messages.Import.remove}: Antam Gold` }),
    ).not.toBeInTheDocument();
  });

  it("confirm-all calls onConfirm with no subset", () => {
    const { onConfirm } = renderReview();
    fireEvent.click(endRow().getByRole("button", { name: messages.Import.confirm }));
    expect(onConfirm).toHaveBeenCalledWith(undefined, []);
  });

  it("discard calls onDiscard", () => {
    const { onDiscard } = renderReview();
    fireEvent.click(endRow().getByRole("button", { name: messages.Import.discard }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it("disables and spins the Confirm button while the write is in flight", () => {
    const h = handlers();
    // A never-resolving promise keeps the write "in flight" for the assertion.
    h.onConfirm.mockReturnValue(new Promise(() => {}));
    renderReview(DRAFTS, h);
    const confirm = endRow().getByRole("button", { name: messages.Import.confirm });
    fireEvent.click(confirm);
    expect(confirm).toBeDisabled();
    expect(confirm.querySelector(".animate-spin")).toBeInTheDocument();
    // Every other copy of the write buttons is blocked too, so a second submit can't fire.
    for (const b of screen.getAllByRole("button", { name: messages.Import.discard })) {
      expect(b).toBeDisabled();
    }
    // The in-flight spinner is labelled, so the button's name gains a prefix.
    expect(
      phoneBar().getByRole("button", { name: new RegExp(`${messages.Import.confirm}$`) }),
    ).toBeDisabled();
  });

  it("the phone bar swaps Discard/Confirm for the selection's actions", () => {
    const { onConfirm } = renderReview();
    expect(phoneBar().getByRole("button", { name: messages.Import.confirm })).toBeInTheDocument();
    fireEvent.click(table().getByLabelText(`${tr.selectRow}: Apple Inc`));
    expect(phoneBar().queryByRole("button", { name: messages.Import.confirm })).toBeNull();
    fireEvent.click(phoneBar().getByRole("button", { name: tr.batch.confirmSelected }));
    expect(onConfirm).toHaveBeenCalledWith(["b"], []);
  });

  it("sorts draft rows by name ascending when name header is clicked", () => {
    renderReview();
    // DRAFTS: Antam Gold (a), Apple Inc (b), FR Bond (c) — already asc by name
    const nameBtn = table().getByRole("button", {
      name: new RegExp(messages.Import.fields.name, "i"),
    });
    fireEvent.click(nameBtn);
    const rows = table().getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("Antam Gold");
    expect(rows[1]).toHaveTextContent("Apple Inc");
    expect(rows[2]).toHaveTextContent("FR Bond");
    // Second click: descending
    fireEvent.click(nameBtn);
    const rowsDesc = table().getAllByRole("row").slice(1);
    expect(rowsDesc[0]).toHaveTextContent("FR Bond");
    expect(rowsDesc[2]).toHaveTextContent("Antam Gold");
  });

  it("sorts draft rows by date (executedAt) ascending", () => {
    renderReview();
    const dateBtn = table().getByRole("button", {
      name: new RegExp(messages.Import.fields.executedAt, "i"),
    });
    fireEvent.click(dateBtn);
    const rows = table().getAllByRole("row").slice(1);
    // DRAFTS dates: a=2026-02-08, b=2026-02-07, c=2026-02-05 → asc: c, b, a
    expect(rows[0]).toHaveTextContent("FR Bond");
    expect(rows[1]).toHaveTextContent("Apple Inc");
    expect(rows[2]).toHaveTextContent("Antam Gold");
  });

  // ── Duplicates and enrichments (#259) ──────────────────────────────────────

  it("flags a duplicate draft with its source and day, in the row and on the card", () => {
    const draftWithDup: ReviewDraft = {
      ...DRAFTS[0]!,
      likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-02-08" },
    };
    renderReview([draftWithDup]);
    expect(table().getByText("Already imported · CSV · 8 Feb")).toBeInTheDocument();
    expect(cards().getByText("Already imported · CSV · 8 Feb")).toBeInTheDocument();
    expect(cards().getByText(tr.card.duplicateSub)).toBeInTheDocument();
  });

  it("flags an enrichment draft", () => {
    const draftWithEnrich: ReviewDraft = {
      ...DRAFTS[0]!,
      likelyDuplicate: { kind: "enrichment", source: "pdf", executedAt: "2026-02-08" },
    };
    renderReview([draftWithEnrich]);
    expect(table().getByText("Enriches existing · PDF · 8 Feb")).toBeInTheDocument();
  });

  it("summarises what Confirm does: added, skipped, enriched and needing attention", () => {
    renderReview([
      {
        ...DRAFTS[0]!,
        likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-02-08" },
      },
      {
        ...DRAFTS[2]!,
        likelyDuplicate: { kind: "enrichment", source: "pdf", executedAt: "2026-02-05" },
      },
      DRAFTS[1]!,
    ]);
    const pills = within(summary().getByRole("list", { name: tr.summary.onConfirm }));
    const items = pills.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual([
      "1added as a new transaction",
      "1already imported, skipped",
      "1enriches an existing transaction",
      // Apple 0.72 and FR Bond 0.88 are under 90% sure.
      "2need attention",
    ]);
    expect(summary().getByText("2 under 90% sure")).toBeInTheDocument();
    expect(
      endRow().getByText(
        "1 draft will be added, 1 skipped as already imported, 1 enriches an existing transaction.",
      ),
    ).toBeInTheDocument();
  });

  it("enrichment draft is included in confirm-all (no subset passed)", () => {
    const { onConfirm } = renderReview([
      {
        ...DRAFTS[0]!,
        likelyDuplicate: { kind: "enrichment", source: "csv", executedAt: "2026-02-08" },
      },
    ]);
    fireEvent.click(endRow().getByRole("button", { name: messages.Import.confirm }));
    // confirm-all passes undefined so the hook applies its own filter
    expect(onConfirm).toHaveBeenCalledWith(undefined, []);
  });

  it("isSubmitting=true disables buttons without unmounting the component", () => {
    const h = handlers();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ImportReview drafts={DRAFTS} {...h} isSubmitting={true} />
      </NextIntlClientProvider>,
    );
    expect(endRow().getByRole("button", { name: messages.Import.confirm })).toBeDisabled();
    expect(endRow().getByRole("button", { name: messages.Import.discard })).toBeDisabled();
    expect(table().getByText("Antam Gold")).toBeInTheDocument();
  });

  it("renders the target picker in the summary", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ImportReview drafts={DRAFTS} {...handlers()} target={<span>Picker here</span>} />
      </NextIntlClientProvider>,
    );
    expect(summary().getByText(messages.Import.targetPortfolio)).toBeInTheDocument();
    expect(summary().getByText("Picker here")).toBeInTheDocument();
  });
});

describe("ImportReview — inbound transfer without cost basis (audit B4)", () => {
  const XFER: ReviewDraft = {
    uid: "x",
    importId: "imp1",
    _serverIdx: 3,
    assetClass: "equity",
    action: "transfer_in",
    name: "Transferred Co",
    quantity: "4",
    unit: "shares",
    price: "0",
    fees: "0",
    currency: "EUR",
    executedAt: "2026-02-04",
    confidence: 0.95,
    attention: ["needs_cost_basis"],
  };

  it("flags the row and lets the cost basis be entered inline", () => {
    const { onUpdate } = renderReview([...DRAFTS, XFER]);
    expect(table().getByText(tr.needsCostBasis)).toBeInTheDocument();
    const input = table().getByLabelText(tr.costBasisLabel);
    fireEvent.change(input, { target: { value: "95.20" } });
    expect(onUpdate).toHaveBeenCalledWith("x", { price: "95.20" });
  });

  it("offers the same input on the card, and says Confirm waits for it", () => {
    const { onUpdate } = renderReview([...DRAFTS, XFER]);
    fireEvent.change(cards().getByLabelText(tr.costBasisLabel), { target: { value: "12" } });
    expect(onUpdate).toHaveBeenCalledWith("x", { price: "12" });
    expect(summary().getByText("1 cost basis needed · 2 under 90% sure")).toBeInTheDocument();
    expect(
      endRow().getByText(
        /Enter the cost basis of 1 transfer first: until then Confirm is refused\./,
      ),
    ).toBeInTheDocument();
  });

  it("a card that is also a match still offers the cost-basis field", () => {
    const { onUpdate } = renderReview([
      ...DRAFTS,
      {
        ...XFER,
        likelyDuplicate: { kind: "enrichment", source: "pdf", executedAt: "2026-02-04" },
      },
    ]);
    expect(cards().getByText("Enriches existing · PDF · 4 Feb")).toBeInTheDocument();
    fireEvent.change(cards().getByLabelText(tr.costBasisLabel), { target: { value: "7" } });
    expect(onUpdate).toHaveBeenCalledWith("x", { price: "7" });
  });

  it("drops the flag once a positive cost basis is set, but keeps the input editable", () => {
    renderReview([...DRAFTS, { ...XFER, price: "95.20" }]);
    expect(table().queryByText(tr.needsCostBasis)).not.toBeInTheDocument();
    expect(table().getByLabelText(tr.costBasisLabel)).toHaveValue("95.20");
  });

  it("does not flag a transfer_out at price 0", () => {
    renderReview([...DRAFTS, { ...XFER, action: "transfer_out", attention: null }]);
    expect(table().queryByText(tr.needsCostBasis)).not.toBeInTheDocument();
    expect(table().queryByLabelText(tr.costBasisLabel)).not.toBeInTheDocument();
    expect(cards().queryByLabelText(tr.costBasisLabel)).not.toBeInTheDocument();
  });

  describe("Add anyway and View (#1362)", () => {
    const dup: ReviewDraft = {
      ...DRAFTS[0]!,
      likelyDuplicate: { kind: "duplicate", source: "csv", executedAt: "2026-02-08" },
    };
    const pills = () =>
      within(summary().getByRole("list", { name: tr.summary.onConfirm }))
        .getAllByRole("listitem")
        .map((li) => li.textContent);

    it("marks a duplicate from its row: the skipped count drops and Confirm sends it", () => {
      const { onConfirm } = renderReview([dup, DRAFTS[1]!]);
      expect(pills()).toContain("1already imported, skipped");
      fireEvent.click(table().getByRole("button", { name: new RegExp(`^${tr.addAnyway}:`) }));
      expect(pills()).toContain("2added as new transactions");
      expect(pills()).not.toContain("1already imported, skipped");
      expect(table().getByText(tr.willAdd)).toBeInTheDocument();
      // The match line stays next to the mark, and the action names its draft.
      expect(table().getByText("Already imported · CSV · 8 Feb")).toBeInTheDocument();
      expect(
        table().getByRole("button", { name: `${tr.undoAddAnyway}: Antam Gold` }),
      ).toBeInTheDocument();
      expect(summary().getByText("1 of them added anyway.")).toBeInTheDocument();
      expect(
        table().getByRole("button", { name: new RegExp(`^${tr.undoAddAnyway}:`) }),
      ).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(endRow().getByRole("button", { name: messages.Import.confirm }));
      expect(onConfirm).toHaveBeenCalledWith(undefined, ["a"]);
    });

    const sameRecord: ReviewDraft = {
      ...dup,
      likelyDuplicate: { ...dup.likelyDuplicate!, sameRecord: true },
    };

    it.each([
      ["en", messages, "The very same record, already imported · CSV · 8 Feb"],
      ["id", idMessages, /^Catatan yang sama persis, sudah diimpor · CSV · 8 /],
    ])("offers no Add anyway on the very same record (%s)", (locale, msgs, notice) => {
      render(
        <NextIntlClientProvider locale={locale} messages={msgs}>
          <ImportReview drafts={[sameRecord]} {...handlers()} />
        </NextIntlClientProvider>,
      );
      const { addAnyway, card, summary: sum } = msgs.Import.review;
      expect(screen.queryByRole("button", { name: new RegExp(`^${addAnyway}:`) })).toBeNull();
      // Table row and card both carry the notice, still skipped.
      expect(screen.getAllByText(notice)).toHaveLength(2);
      expect(screen.getAllByText(card.duplicateSub)).toHaveLength(2);
      expect(screen.queryByText(sum.skippedNote)).toBeNull();
    });

    it("ignores a stale mark once the draft is found to be the same record", () => {
      const { onConfirm, rerender } = renderReview([dup]);
      fireEvent.click(table().getByRole("button", { name: new RegExp(`^${tr.addAnyway}:`) }));
      rerender([sameRecord]);
      expect(pills()).toContain("1already imported, skipped");
      fireEvent.click(endRow().getByRole("button", { name: messages.Import.confirm }));
      expect(onConfirm).toHaveBeenCalledWith(undefined, []);
    });

    it("words a marked economic duplicate plainly in Indonesian", () => {
      render(
        <NextIntlClientProvider locale="id" messages={idMessages}>
          <ImportReview drafts={[dup]} {...handlers()} />
        </NextIntlClientProvider>,
      );
      const { addAnyway, willAdd } = idMessages.Import.review;
      fireEvent.click(screen.getAllByRole("button", { name: new RegExp(`^${addAnyway}:`) })[0]!);
      expect(willAdd).toBe("Akan ditambahkan saat Konfirmasi");
      expect(screen.getAllByText(willAdd)).toHaveLength(2);
    });

    it("marks a duplicate from its card, and Undo puts it back to skipped", () => {
      const { onConfirm } = renderReview([dup]);
      fireEvent.click(cards().getByRole("button", { name: new RegExp(`^${tr.addAnyway}:`) }));
      expect(cards().getByText(tr.willAdd)).toBeInTheDocument();
      expect(pills()).toContain("1added as a new transaction");
      fireEvent.click(cards().getByRole("button", { name: new RegExp(`^${tr.undoAddAnyway}:`) }));
      expect(pills()).toContain("1already imported, skipped");
      fireEvent.click(endRow().getByRole("button", { name: messages.Import.confirm }));
      expect(onConfirm).toHaveBeenCalledWith(undefined, []);
    });

    it("keeps the marks after Confirm, so a failed Confirm can be retried", async () => {
      const { onConfirm } = renderReview([dup]);
      fireEvent.click(table().getByRole("button", { name: new RegExp(`^${tr.addAnyway}:`) }));
      fireEvent.click(endRow().getByRole("button", { name: messages.Import.confirm }));
      await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
      expect(
        table().getByRole("button", { name: new RegExp(`^${tr.undoAddAnyway}:`) }),
      ).toBeInTheDocument();
    });

    it("drops the mark when the draft is re-flagged against another transaction", () => {
      const withMatch = {
        ...dup,
        likelyDuplicate: { ...dup.likelyDuplicate!, matchedTransactionId: "t1" },
      };
      const { onConfirm, rerender } = renderReview([withMatch]);
      fireEvent.click(table().getByRole("button", { name: new RegExp(`^${tr.addAnyway}:`) }));
      rerender([
        {
          ...withMatch,
          likelyDuplicate: { ...withMatch.likelyDuplicate, matchedTransactionId: "t2" },
        },
      ]);
      expect(
        table().getByRole("button", { name: new RegExp(`^${tr.addAnyway}:`) }),
      ).toBeInTheDocument();
      fireEvent.click(endRow().getByRole("button", { name: messages.Import.confirm }));
      expect(onConfirm).toHaveBeenCalledWith(undefined, []);
    });

    it("drops the mark when the draft is no longer flagged", () => {
      const { onConfirm, rerender } = renderReview([dup]);
      fireEvent.click(table().getByRole("button", { name: new RegExp(`^${tr.addAnyway}:`) }));
      rerender([{ ...dup, likelyDuplicate: null }]);
      fireEvent.click(endRow().getByRole("button", { name: messages.Import.confirm }));
      expect(onConfirm).toHaveBeenCalledWith(undefined, []);
    });

    it("View on an enrichment opens the transaction it enriches", () => {
      const onViewMatch = vi.fn();
      const enrich: ReviewDraft = {
        ...DRAFTS[0]!,
        likelyDuplicate: {
          kind: "enrichment",
          source: "pdf",
          executedAt: "2026-02-08",
          matchedTransactionId: "tx-9",
        },
      };
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <ImportReview drafts={[enrich]} {...handlers()} onViewMatch={onViewMatch} />
        </NextIntlClientProvider>,
      );
      fireEvent.click(table().getByRole("button", { name: new RegExp(`^${tr.viewMatch}:`) }));
      fireEvent.click(cards().getByRole("button", { name: new RegExp(`^${tr.viewMatch}:`) }));
      expect(onViewMatch).toHaveBeenNthCalledWith(1, "tx-9");
      expect(onViewMatch).toHaveBeenNthCalledWith(2, "tx-9");
    });

    it("offers no View without a matched id or a handler", () => {
      renderReview([
        {
          ...DRAFTS[0]!,
          likelyDuplicate: { kind: "enrichment", source: "pdf", executedAt: "2026-02-08" },
        },
      ]);
      expect(screen.queryByRole("button", { name: new RegExp(`^${tr.viewMatch}:`) })).toBeNull();
    });
  });
});
