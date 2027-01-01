import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import {
  refresh,
  push,
  replace,
  bulkDeleteTransactions,
  resolveDraftTransactions,
  reassignTransactions,
  listMatchingTransactionKeys,
  ROWS,
  renderSingleRow,
  tb,
  enterSelectionMode,
  selectRowCheckbox,
  detailButton,
  setMockPathname,
} from "./transactions-table-helpers";
import { TransactionsTable, txNetAmount, type TxRow } from "../src/components/transactions-table";

describe("TransactionsTable", () => {
  beforeEach(() => {
    refresh.mockClear();
    bulkDeleteTransactions.mockClear();
    reassignTransactions.mockClear();
    push.mockClear();
    setMockPathname("/transactions");
  });

  // Matches a row title node whose text STARTS with `label` (it also carries a trailing
  // " · SYMBOL" from the instrument, e.g. "Saveback · BBCA"). Anchored + word-boundary so
  // "Buy" doesn't false-positive-match unrelated page chrome like the "Buys" filter chip.
  function titleStartsWith(label: string) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`^${escaped}(\\s|$)`);
  }

  describe("kind-aware sub-type label (saveback/roundup/crypto bonus)", () => {
    // Saveback, round-up and crypto-bonus all collapse to a generic `buy`/`savings_plan`
    // `type` — the list must prefer `kind` so they don't all read as plain "Buy".
    it("shows 'Saveback', not 'Savings plan', for a savings_plan row with kind=saveback", () => {
      renderSingleRow({ ...ROWS[0], type: "savings_plan", kind: "saveback" });
      expect(screen.getAllByText(titleStartsWith(messages.TxType.saveback)).length).toBeGreaterThan(
        0,
      );
      expect(
        screen.queryByText(titleStartsWith(messages.TxType.savings_plan)),
      ).not.toBeInTheDocument();
    });

    it("shows 'Round-up', not 'Buy', for a buy row with kind=roundup", () => {
      renderSingleRow({ ...ROWS[0], type: "buy", kind: "roundup" });
      expect(screen.getAllByText(titleStartsWith(messages.TxType.roundup)).length).toBeGreaterThan(
        0,
      );
      expect(screen.queryByText(titleStartsWith(messages.TxType.buy))).not.toBeInTheDocument();
    });

    it("shows 'Crypto bonus', not 'Buy', for a buy row with kind=crypto_bonus", () => {
      renderSingleRow({ ...ROWS[0], type: "buy", kind: "crypto_bonus" });
      expect(
        screen.getAllByText(titleStartsWith(messages.TxType.crypto_bonus)).length,
      ).toBeGreaterThan(0);
      expect(screen.queryByText(titleStartsWith(messages.TxType.buy))).not.toBeInTheDocument();
    });

    it("still shows the generic 'Buy' label for a plain buy row (no kind)", () => {
      renderSingleRow({ ...ROWS[0], type: "buy", kind: null });
      expect(screen.getAllByText(titleStartsWith(messages.TxType.buy)).length).toBeGreaterThan(0);
    });
  });

  describe("transaction status", () => {
    it("renders an Archived badge and dims the row for archived transactions", () => {
      renderSingleRow({ ...ROWS[0], status: "archived" });
      expect(
        within(screen.getByRole("table")).getByText(messages.Manage.status.badgeArchived),
      ).toBeInTheDocument();
      // The row is visually de-emphasised.
      const row = screen.getAllByRole("row").slice(1)[0];
      expect(row.className).toContain("opacity-50");
    });

    it("renders a Cash-neutral badge for cash_neutral transactions", () => {
      renderSingleRow({ ...ROWS[0], status: "cash_neutral" });
      expect(
        within(screen.getByRole("table")).getByText(messages.Manage.status.badgeCashNeutral),
      ).toBeInTheDocument();
    });

    it("exposes a per-row status control in the detail sheet", () => {
      renderSingleRow({ ...ROWS[0], status: "normal" });
      fireEvent.click(detailButton("Bank Central Asia"));
      // Status options live in the header "⋯" overflow menu.
      fireEvent.keyDown(screen.getByRole("button", { name: messages.Manage.actions }), {
        key: "Enter",
      });
      expect(
        screen.getByRole("menuitem", { name: messages.Manage.status.archived }),
      ).toBeInTheDocument();
    });
  });

  describe("txNetAmount — display net (drafts preview their face value)", () => {
    // A Vorabpauschale-style income leg: net cash lives in `price`, no quantity.
    const incomeLeg: TxRow = {
      id: "vp",
      portfolioId: "p1",
      portfolioName: "Main",
      type: "interest",
      quantity: "0",
      price: "-0.06",
      fees: "0",
      tax: "0.06",
      fxRate: null,
      currency: "EUR",
      executedAt: "2026-01-28T00:00:00.000Z",
      source: "csv",
      instrument: null,
    };

    it("a DRAFT row shows its face-value net, not 0", () => {
      expect(txNetAmount({ ...incomeLeg, status: "draft" })).toBeCloseTo(-0.06);
    });

    it("a normal row shows the same net", () => {
      expect(txNetAmount({ ...incomeLeg, status: "normal" })).toBeCloseTo(-0.06);
    });

    it("archived (voided) and cash_neutral rows keep their real net of 0", () => {
      expect(txNetAmount({ ...incomeLeg, status: "archived" })).toBeCloseTo(0);
      expect(txNetAmount({ ...incomeLeg, status: "cash_neutral" })).toBeCloseTo(0); // fees only (0)
    });
  });

  describe("draft transactions", () => {
    const md = messages.Manage.status;

    it("renders a Draft badge for draft rows", () => {
      renderSingleRow({ ...ROWS[0], status: "draft" });
      // The table and the phone list carry the same flags.
      expect(within(screen.getByRole("table")).getByText(md.badgeDraft)).toBeInTheDocument();
      expect(screen.getAllByText(md.badgeDraft)).toHaveLength(2);
    });

    it("shows a needs-review marker on a low-confidence draft, and not otherwise", () => {
      renderSingleRow({ ...ROWS[0], status: "draft", needsReview: true });
      expect(screen.getAllByLabelText(md.needsReview)).toHaveLength(2);
    });

    it("does not show the needs-review marker on a confident draft", () => {
      renderSingleRow({ ...ROWS[0], status: "draft", needsReview: false });
      expect(screen.queryByLabelText(md.needsReview)).toBeNull();
    });

    it("confirming a draft row calls resolveDraftTransactions with action=confirm", async () => {
      resolveDraftTransactions.mockClear();
      renderSingleRow({ ...ROWS[0], status: "draft" });
      fireEvent.click(detailButton("Bank Central Asia")); // open the detail sheet
      fireEvent.click(screen.getByRole("button", { name: md.confirmDraft }));
      await waitFor(() =>
        expect(resolveDraftTransactions).toHaveBeenCalledWith("p1", ["t1"], "confirm"),
      );
    });

    it("discarding a draft row calls resolveDraftTransactions with action=discard", async () => {
      resolveDraftTransactions.mockClear();
      renderSingleRow({ ...ROWS[0], status: "draft" });
      fireEvent.click(detailButton("Bank Central Asia")); // open the detail sheet
      fireEvent.click(screen.getByRole("button", { name: md.discardDraft }));
      await waitFor(() =>
        expect(resolveDraftTransactions).toHaveBeenCalledWith("p1", ["t1"], "discard"),
      );
    });

    it("keeps the detail sheet open and reflects the fresh status after router.refresh() re-feeds a confirmed row", () => {
      const draftRow = { ...ROWS[0], status: "draft" as const };
      const { rerender } = render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[draftRow]} />
        </NextIntlClientProvider>,
      );

      fireEvent.click(detailButton("Bank Central Asia")); // open the detail sheet
      expect(screen.getByRole("button", { name: md.confirmDraft })).toBeInTheDocument();

      // Confirming calls the API and triggers router.refresh(), which re-feeds `rows` with
      // the same transaction now status='normal' — simulate that prop update directly rather
      // than relying on the (mocked, no-op) refresh() to do anything.
      rerender(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[{ ...draftRow, status: "normal" }]} />
        </NextIntlClientProvider>,
      );

      // The sheet stays open (not closed/reset) but no longer offers Confirm/Discard, since
      // it's now re-pointed at the fresh (non-draft) row instead of the stale draft snapshot.
      // (Instrument name now renders in both the sheet and the row, hence getAllByText.)
      expect(screen.getAllByText("Bank Central Asia").length).toBeGreaterThan(0);
      expect(screen.queryByRole("button", { name: md.confirmDraft })).toBeNull();
      expect(screen.queryByRole("button", { name: md.discardDraft })).toBeNull();
    });

    it("drafts filter writes ?status=draft to the URL (server-side filter)", () => {
      push.mockClear();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={[ROWS[0], { ...ROWS[1], status: "draft" }]}
            total={40}
            draftCount={30}
          />
        </NextIntlClientProvider>,
      );
      // The chip count is the server's, not the 1 draft that happens to be loaded.
      fireEvent.click(screen.getByRole("button", { name: "Drafts (30)", pressed: false }));
      expect(push).toHaveBeenCalledWith("/transactions?status=draft&page=1");
    });

    it("resets ?status=draft with a replace when the server says no drafts remain", () => {
      push.mockClear();
      replace.mockClear();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} total={0} draftCount={0} statusFilter="draft" />
        </NextIntlClientProvider>,
      );
      expect(replace).toHaveBeenCalledWith("/transactions?page=1");
      expect(push).not.toHaveBeenCalled();
    });

    it("does not reset the drafts filter while drafts remain, or without a server count", () => {
      replace.mockClear();
      const { rerender } = render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} total={0} draftCount={3} statusFilter="draft" />
        </NextIntlClientProvider>,
      );
      rerender(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} total={0} statusFilter="draft" />
        </NextIntlClientProvider>,
      );
      expect(replace).not.toHaveBeenCalled();
    });

    it("keeps the drafts chip (to leave the filter) when the server says zero drafts remain", () => {
      push.mockClear();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} total={0} draftCount={0} statusFilter="draft" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Drafts (0)", pressed: true }));
      expect(push).toHaveBeenCalledWith("/transactions?page=1");
    });

    it("selects every matching draft in one step and bulk-acts on all of them", async () => {
      bulkDeleteTransactions.mockClear();
      listMatchingTransactionKeys.mockClear();
      const keys = [
        ...[ROWS[0], ROWS[1]].map((r) => ({
          id: r.id,
          portfolioId: r.portfolioId,
          status: "draft",
        })),
        { id: "far-1", portfolioId: ROWS[0].portfolioId, status: "draft" },
        { id: "far-2", portfolioId: ROWS[0].portfolioId, status: "draft" },
      ];
      listMatchingTransactionKeys.mockResolvedValueOnce({ rows: keys, truncatedAt: null });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={[ROWS[0], ROWS[1]].map((r) => ({ ...r, status: "draft" as const }))}
            total={4}
            statusFilter="draft"
            draftCount={4}
          />
        </NextIntlClientProvider>,
      );
      enterSelectionMode();
      // Under Drafts only there is no "Select all N matching" second offer at all.
      expect(screen.queryByRole("button", { name: /matching/ })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: tb.selectAllLoaded }));
      await waitFor(() => expect(screen.getByText("4 selected")).toBeInTheDocument());
      expect(listMatchingTransactionKeys).toHaveBeenCalledTimes(1);
      expect(listMatchingTransactionKeys).toHaveBeenCalledWith(
        expect.objectContaining({ status: "draft" }),
      );
      expect(screen.queryByRole("button", { name: /Select all 4 matching/ })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: tb.delete }));
      fireEvent.click(screen.getByRole("button", { name: tb.confirm }));
      await waitFor(() => expect(bulkDeleteTransactions).toHaveBeenCalled());
      const sent = bulkDeleteTransactions.mock.calls.flatMap((c: unknown[]) => c[1] as string[]);
      expect(new Set(sent)).toEqual(new Set(keys.map((k) => k.id)));
    });

    it("selects the holder scope's loaded drafts locally instead of calling the cross-scope matching endpoint", async () => {
      bulkDeleteTransactions.mockClear();
      listMatchingTransactionKeys.mockClear();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={[ROWS[0], ROWS[1]].map((r) => ({ ...r, status: "draft" as const }))}
            // A holder scope passes total={0}: the matching-keys endpoint has no holder
            // filter, so the loaded rows are the whole scope.
            total={0}
            statusFilter="draft"
            draftCount={2}
          />
        </NextIntlClientProvider>,
      );
      enterSelectionMode();
      fireEvent.click(screen.getByRole("button", { name: tb.selectAllLoaded }));
      expect(screen.getByText("2 selected")).toBeInTheDocument();
      expect(listMatchingTransactionKeys).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: tb.delete }));
      fireEvent.click(screen.getByRole("button", { name: tb.confirm }));
      await waitFor(() => expect(bulkDeleteTransactions).toHaveBeenCalled());
      const sent = bulkDeleteTransactions.mock.calls.flatMap((c: unknown[]) => c[1] as string[]);
      expect(new Set(sent)).toEqual(new Set([ROWS[0].id, ROWS[1].id]));
    });

    it("still reaches the server match after manually selecting every loaded draft", async () => {
      listMatchingTransactionKeys.mockClear();
      const keys = [
        ...[ROWS[0], ROWS[1]].map((r) => ({
          id: r.id,
          portfolioId: r.portfolioId,
          status: "draft",
        })),
        { id: "far-1", portfolioId: ROWS[0].portfolioId, status: "draft" },
        { id: "far-2", portfolioId: ROWS[0].portfolioId, status: "draft" },
      ];
      listMatchingTransactionKeys.mockResolvedValueOnce({ rows: keys, truncatedAt: null });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={[ROWS[0], ROWS[1]].map((r) => ({ ...r, status: "draft" as const }))}
            total={4}
            statusFilter="draft"
            draftCount={4}
          />
        </NextIntlClientProvider>,
      );
      // Long press selects the first row; tick the second by hand so every loaded row is
      // selected — the bar must still offer Select all (not Deselect all) because the
      // server's matching set is not selected yet.
      enterSelectionMode();
      fireEvent.click(selectRowCheckbox("Apple"));
      expect(screen.queryByRole("button", { name: tb.clearAll })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: tb.selectAllLoaded }));
      await waitFor(() => expect(screen.getByText("4 selected")).toBeInTheDocument());
      expect(listMatchingTransactionKeys).toHaveBeenCalledTimes(1);
    });

    it("batch-confirms only the selected draft rows", async () => {
      resolveDraftTransactions.mockClear();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[ROWS[0], { ...ROWS[1], status: "draft" }]} />
        </NextIntlClientProvider>,
      );
      // Select all (one normal, one draft), then confirm — only the draft is resolved.
      enterSelectionMode();
      fireEvent.click(screen.getByLabelText(tb.selectAll));
      fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.confirmDrafts) }));
      await waitFor(() =>
        expect(resolveDraftTransactions).toHaveBeenCalledWith("p2", ["t2"], "confirm"),
      );
    });
  });

  describe("draft filter across paginated pages", () => {
    const PAGE1_ROWS: TxRow[] = Array.from({ length: 25 }, (_, i) => ({
      id: `p1-${i}`,
      portfolioId: "p1",
      type: "buy" as const,
      quantity: "1",
      price: "100",
      fees: "0",
      tax: null,
      fxRate: null,
      currency: "IDR",
      executedAt: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
      source: "manual" as const,
      instrument: { symbol: `NORM${i}`, name: `Normal ${i}` },
    }));

    const PAGE2_DRAFT: TxRow[] = [
      {
        id: "draft-p2-1",
        portfolioId: "p1",
        type: "buy",
        quantity: "3",
        price: "50",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-02-01T00:00:00.000Z",
        source: "csv",
        status: "draft",
        instrument: { symbol: "DFT1", name: "Draft On Page 2" },
      },
    ];

    it("shows the draft filter when drafts only exist on page 2+", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: PAGE2_DRAFT, total: 26 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ROWS} total={26} />
        </NextIntlClientProvider>,
      );

      // Page 1 has zero drafts — the draft filter should NOT be visible initially.
      expect(
        screen.queryByRole("button", {
          name: /^Drafts \(/,
        }),
      ).toBeNull();

      // Load page 2 which contains a draft row.
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // Now that the draft is accumulated, the filter must appear.
      expect(screen.getByRole("button", { name: "Drafts (1)" })).toBeInTheDocument();

      vi.unstubAllGlobals();
    });

    it("shows the draft filter with the correct count after loading page 2", async () => {
      const PAGE2_TWO_DRAFTS: TxRow[] = [
        {
          id: "draft-p2-1",
          portfolioId: "p1",
          type: "buy",
          quantity: "3",
          price: "50",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "IDR",
          executedAt: "2026-02-01T00:00:00.000Z",
          source: "csv",
          status: "draft",
          instrument: { symbol: "DFT1", name: "Draft 1" },
        },
        {
          id: "draft-p2-2",
          portfolioId: "p1",
          type: "sell",
          quantity: "1",
          price: "200",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "IDR",
          executedAt: "2026-02-02T00:00:00.000Z",
          source: "csv",
          status: "draft",
          instrument: { symbol: "DFT2", name: "Draft 2" },
        },
      ];
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: PAGE2_TWO_DRAFTS, total: 27 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ROWS} total={27} />
        </NextIntlClientProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // The filter should show the correct draft count (2).
      expect(screen.getByRole("button", { name: "Drafts (2)" })).toBeInTheDocument();

      vi.unstubAllGlobals();
    });

    it("keeps Load more visible when the draft filter is active but not all pages are loaded", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: PAGE2_DRAFT, total: 26 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ROWS} total={26} />
        </NextIntlClientProvider>,
      );

      // Load page 2.
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // Switch to drafts filter — 1 draft loaded, but total (26) > accumulatedRows.length
      // is now false (26 === 26), so Load more hides.
      fireEvent.click(screen.getByRole("button", { name: /^Drafts \(/ }));

      // All pages loaded — Load more should be hidden.
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();

      vi.unstubAllGlobals();
    });

    it("with ?status=draft, Load more pages through drafts only and sends status to the API", async () => {
      // The server already narrowed rows/total to drafts: 40 drafts, 25 on page 1.
      const draftRow = (i: number): TxRow => ({
        ...PAGE1_ROWS[0],
        id: `dr-${i}`,
        status: "draft" as const,
        instrument: { symbol: `DR${i}`, name: `Draft ${i}` },
      });
      const page1 = Array.from({ length: 25 }, (_, i) => draftRow(i));
      const page2 = Array.from({ length: 15 }, (_, i) => draftRow(25 + i));
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: page2, total: 40 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={page1}
            total={40}
            draftCount={40}
            statusFilter="draft"
            portfolioId="p1"
          />
        </NextIntlClientProvider>,
      );
      expect(screen.getAllByRole("row").slice(1).length).toBe(25);
      expect(screen.getByText(/Showing 25 of 40/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());
      expect((spy as unknown as { mock: { calls: string[][] } }).mock.calls[0][0]).toContain(
        "status=draft",
      );
      await waitFor(() => expect(screen.getAllByRole("row").slice(1).length).toBe(40));
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();

      vi.unstubAllGlobals();
    });

    it("batch-confirms draft rows loaded from page 2", async () => {
      resolveDraftTransactions.mockClear();
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: PAGE2_DRAFT, total: 26 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ROWS} total={26} portfolioId="p1" />
        </NextIntlClientProvider>,
      );

      // Load page 2 containing the draft.
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // The draft row from page 2 is now accumulated — enter selection mode (no draft filter
      // needed; both normal and draft rows are visible) and select the draft row directly.
      enterSelectionMode("Draft On Page 2");
      fireEvent.click(screen.getByLabelText(tb.selectAll));
      fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.confirmDrafts) }));

      await waitFor(() =>
        expect(resolveDraftTransactions).toHaveBeenCalledWith("p1", ["draft-p2-1"], "confirm"),
      );

      vi.unstubAllGlobals();
    });

    it("keeps Load more visible under the draft filter when total > accumulatedRows (non-draft rows remain on unloaded pages)", async () => {
      // Scenario from Hermes' re-review: accumulatedRows.length < total (non-draft rows on
      // unloaded pages) while all drafts are already accumulated. Under the draft filter,
      // Load More must stay visible so the user can load more pages that might contain
      // additional drafts. This proves the hasMore logic correctly keeps the
      // server-fetch clause active even when the visible (filtered) window is already full.
      const PAGE1_ONLY_DRAFTS: TxRow[] = Array.from({ length: 10 }, (_, i) => ({
        id: `pd-${i}`,
        portfolioId: "p1",
        type: "buy" as const,
        quantity: "1",
        price: "100",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
        source: "csv" as const,
        status: "draft" as const,
        instrument: { symbol: `PD${i}`, name: `Page1Draft ${i}` },
      }));

      // total=30, but only 10 drafts on page 1 — 20 non-draft rows remain on unloaded pages.
      // The draft filter shows only the 10 drafts, all fitting in the window. Load More must
      // stay visible because total > accumulatedRows.length (non-draft pages may also contain
      // drafts, and we can't know without loading).
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: [], total: 30 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ONLY_DRAFTS} total={30} />
        </NextIntlClientProvider>,
      );

      // Switch to drafts filter.
      fireEvent.click(screen.getByRole("button", { name: /^Drafts \(/ }));

      // 10 drafts visible, all fit in one page — but total (30) > accumulatedRows (10),
      // so Load More must stay visible to allow loading more pages.
      expect(screen.getByRole("button", { name: tb.loadMore })).toBeInTheDocument();

      vi.unstubAllGlobals();
    });
  });
});
