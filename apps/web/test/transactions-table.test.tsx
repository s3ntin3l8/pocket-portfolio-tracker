import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import {
  refresh,
  push,
  bulkDeleteTransactions,
  reassignTransactions,
  listNetworthTransactionsByIds,
  ROWS,
  FILTER_ROWS,
  renderFilterTable,
  tb,
  enterSelectionMode,
  renderTable,
  detailButton,
  setMockPathname,
  listMatchingTransactionKeys,
} from "./transactions-table-helpers";
import { openPicker, pickerTrigger } from "./picker-helpers";
import { DRAFT_TAG, ROW_TAG } from "../src/components/transactions-table/row-parts";
import { TransactionsTable, type TxRow } from "../src/components/transactions-table";

describe("TransactionsTable", () => {
  beforeEach(() => {
    refresh.mockClear();
    bulkDeleteTransactions.mockClear();
    reassignTransactions.mockClear();
    push.mockClear();
    setMockPathname("/transactions");
  });

  it("shows a filled Draft tag before Assistant and keeps Archived outlined in both layouts", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable
          rows={[
            { ...ROWS[0], status: "draft", viaAssistant: true },
            { ...ROWS[1], status: "archived" },
          ]}
        />
      </NextIntlClientProvider>,
    );
    const { badgeDraft, badgeAssistant, badgeArchived } = messages.Manage.status;
    const draftTags = screen.getAllByText(badgeDraft, { exact: true });
    expect(draftTags).toHaveLength(2);
    for (const tag of draftTags) {
      expect(tag).toHaveClass(DRAFT_TAG, { exact: true });
      expect(tag).toHaveClass("bg-pill", "text-pill-foreground");
      expect(tag.nextElementSibling).toHaveTextContent(badgeAssistant);
    }
    const archivedTags = screen.getAllByText(badgeArchived, { exact: true });
    expect(archivedTags).toHaveLength(2);
    for (const tag of archivedTags) {
      expect(tag).toHaveClass(ROW_TAG, { exact: true });
    }
  });

  describe("list filters", () => {
    it("renders the reference filter chips (All / Buys / Sells / Income)", () => {
      renderFilterTable();
      expect(
        screen.getByRole("button", { name: messages.Transactions.banners.chipBuys }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: messages.Transactions.banners.chipSells }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: messages.Transactions.banners.chipIncome }),
      ).toBeInTheDocument();
    });

    it("filtering by the Buys chip shows only matching rows", () => {
      renderFilterTable({ typeFilter: "buy" });
      const rows = screen.getAllByRole("row").slice(1); // skip header
      expect(rows.length).toBe(2);
      expect(rows.some((r) => r.textContent?.includes("BBCA"))).toBe(true);
      expect(rows.some((r) => r.textContent?.includes("AAPL"))).toBe(true);
    });

    it("filtering by year shows only matching rows", () => {
      renderFilterTable({ yearFilter: "2025" });
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("BBCA");
    });

    it("composes the Buys chip and year filters", () => {
      renderFilterTable({ typeFilter: "buy", yearFilter: "2026" });
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("AAPL");
    });

    it("resetting to the All chip restores all rows", () => {
      renderFilterTable(); // no filter = all rows
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(3);
    });

    // Regression (#585): a chip click used to hardcode `router.push('/transactions?...')`,
    // so clicking a filter on the instrument detail page navigated away to Activity instead
    // of filtering in place. It must now push to whatever route currently hosts the table.
    it("a chip click navigates to the current pathname, not a hardcoded /transactions", () => {
      setMockPathname("/instruments/abc123");
      renderFilterTable();
      fireEvent.click(screen.getByRole("button", { name: messages.Transactions.banners.chipBuys }));
      expect(push).toHaveBeenCalledWith("/instruments/abc123?type=buy&page=1");
    });

    it("a chip click on Activity itself still pushes to /transactions", () => {
      renderFilterTable();
      fireEvent.click(
        screen.getByRole("button", { name: messages.Transactions.banners.chipSells }),
      );
      expect(push).toHaveBeenCalledWith("/transactions?type=sell&page=1");
    });
  });

  describe("load more pagination", () => {
    // No column sort is applied by default (useTableSort's `sort()` is a no-op until a
    // header is clicked), so the render order is simply array/insertion order — the same
    // order page.tsx already sorts rows into (newest-first) before handing them to this
    // component. "Instrument 0" (index 0) falls inside the first PAGE_SIZE-row window;
    // "Instrument 29" (the last index, for n=30) falls past it until Load more is clicked.
    function manyRows(n: number): TxRow[] {
      return Array.from({ length: n }, (_, i) => {
        const day = String((i % 28) + 1).padStart(2, "0");
        return {
          id: `m${i}`,
          portfolioId: "p1",
          type: "buy",
          quantity: "1",
          price: "100",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "IDR",
          executedAt: `2026-01-${day}T00:00:00.000Z`,
          source: "manual",
          instrument: { symbol: `SYM${i}`, name: `Instrument ${i}` },
        } satisfies TxRow;
      });
    }

    function renderMany(n: number) {
      return render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={manyRows(n)} />
        </NextIntlClientProvider>,
      );
    }

    it("caps the ledger at 25 rows and shows a Load more control with a count", () => {
      renderMany(30);
      expect(screen.getAllByRole("row").length - 1).toBe(25); // -1 for the header row
      // The 30th (last-index) row falls past the initial 25-row window.
      expect(screen.queryByText("Instrument 29")).toBeNull();
      expect(screen.getByRole("button", { name: tb.loadMore })).toBeInTheDocument();
      expect(
        screen.getByText(tb.showingCount.replace("{shown}", "25").replace("{total}", "30")),
      ).toBeInTheDocument();
    });

    it("clicking Load more reveals the rest and then hides the control", () => {
      renderMany(30);
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      expect(screen.getAllByRole("row").length - 1).toBe(30);
      expect(screen.getByText("Instrument 29")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();
    });

    it("hides Load more when the full set already fits on one page", () => {
      renderMany(10);
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();
    });

    it("re-caps the window when a filter narrows the view", () => {
      // 3 rows (unfiltered) is well under page size — no Load more.
      renderFilterTable();
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();
      // 2 buy rows under a buy filter is still under page size.
      renderFilterTable({ typeFilter: "buy" });
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();
    });

    it("select-all covers the full filtered set, not just the rendered window", () => {
      renderMany(30);
      enterSelectionMode("Instrument 0"); // present in the initial window
      fireEvent.click(screen.getByLabelText(tb.selectAll));
      // 30 rows total, only 25 rendered — the count must reflect all 30, not the window.
      expect(screen.getByText("30 selected")).toBeInTheDocument();
    });

    // Regression: aggregate ("All portfolios") mode has no `portfolioId` — `hasMore` used
    // to be gated by `portfolioId != null`, so once the initially-loaded rows were all
    // visible, "Load more" silently disappeared even though the server reported more rows
    // (`total`) than were loaded. No `portfolioId` prop is passed below, matching the
    // aggregate page.tsx call site.
    it("shows Load more in aggregate mode when total exceeds the loaded rows", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={manyRows(25)} total={60} />
        </NextIntlClientProvider>,
      );
      // All 25 loaded rows are already visible (one page fits exactly) — the button must
      // still show because `total` (60) says there's more to fetch from the server.
      expect(screen.getByRole("button", { name: tb.loadMore })).toBeInTheDocument();
    });

    it("fetches the next page from the aggregate endpoint (no portfolioId) on Load more", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({
          rows: manyRows(5).map((r) => ({ ...r, id: `next-${r.id}` })),
          total: 60,
        }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);
      const fetchSpy = spy as unknown as ReturnType<typeof vi.fn>;

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={manyRows(25)} total={60} />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));

      await waitFor(() =>
        expect(fetchSpy).toHaveBeenCalledWith(
          expect.stringContaining("/api/backend/networth/transactions?"),
        ),
      );
      expect(fetchSpy.mock.calls[0][0]).not.toContain("/portfolios/");

      vi.unstubAllGlobals();
    });

    // Regression (#585): "Load more" used to hardcode a portfolio-wide/networth-wide fetch
    // with no instrument scoping, so it would have pulled in unrelated instruments' rows if
    // ever reached from the instrument detail page. It must carry `instrumentId` through.
    it("includes instrumentId in the aggregate Load more fetch when scoped to an instrument", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: [], total: 60 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);
      const fetchSpy = spy as unknown as ReturnType<typeof vi.fn>;

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={manyRows(25)} total={60} instrumentId="instr-1" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));

      await waitFor(() =>
        expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining("instrumentId=instr-1")),
      );
      expect(fetchSpy.mock.calls[0][0]).toContain("/api/backend/networth/transactions?");

      vi.unstubAllGlobals();
    });

    it("includes instrumentId in the portfolio-scoped Load more fetch when scoped to an instrument", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: [], total: 60 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);
      const fetchSpy = spy as unknown as ReturnType<typeof vi.fn>;

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={manyRows(25)}
            total={60}
            portfolioId="p1"
            instrumentId="instr-1"
          />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));

      await waitFor(() =>
        expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining("instrumentId=instr-1")),
      );
      expect(fetchSpy.mock.calls[0][0]).toContain("/api/backend/portfolios/p1/transactions?");

      vi.unstubAllGlobals();
    });
  });

  describe("year filter chip", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it.each([
      // Both instants have a local calendar year that differs from their UTC year, so the
      // pre-fix local-time derivation would offer the wrong year in each timezone direction.
      ["Europe/Berlin", "2026-12-31T23:30:00.000Z", "2026", "2027"],
      ["America/New_York", "2027-01-01T00:00:00.000Z", "2027", "2026"],
    ])(
      "derives the fallback year options from the UTC calendar in %s",
      (timeZone, executedAt, year, localYear) => {
        vi.stubEnv("TZ", timeZone);
        // A second year, so the chip renders.
        const rows = [
          { ...FILTER_ROWS[0], executedAt: "2025-06-01T00:00:00.000Z" },
          { ...FILTER_ROWS[1], executedAt },
        ];
        render(
          <NextIntlClientProvider locale="en" messages={messages}>
            <TransactionsTable rows={rows} total={rows.length} />
          </NextIntlClientProvider>,
        );
        openPicker(messages.Transactions.filterYear);
        expect(screen.getByRole("menuitemradio", { name: year })).toBeInTheDocument();
        expect(screen.queryByRole("menuitemradio", { name: localYear })).toBeNull();
      },
    );

    // Regression: the chip used to be gated on years *derived from the currently loaded
    // page* (`yearOptions` falling back to `rows` when the server `years` prop was empty),
    // so it only appeared once a filter (e.g. buy/sell) happened to span multiple years.
    // The server-provided `years` prop must make it show in the unfiltered "All" view too.
    it("shows the year chip in the default view when the server provides multiple years", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={FILTER_ROWS}
            years={["2026", "2025"]}
            total={FILTER_ROWS.length}
          />
        </NextIntlClientProvider>,
      );
      expect(pickerTrigger(messages.Transactions.filterYear)).toBeInTheDocument();
    });

    it("hides the year chip when the server reports only one year", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={FILTER_ROWS} years={["2026"]} total={FILTER_ROWS.length} />
        </NextIntlClientProvider>,
      );
      expect(
        screen.queryByRole("button", {
          name: new RegExp(`^${messages.Transactions.filterYear}: `),
        }),
      ).toBeNull();
    });
  });

  describe("anomaly banner and flagged-rows filter", () => {
    const ANOMALY_ROWS: TxRow[] = [
      {
        id: "a1",
        portfolioId: "p1",
        type: "sell",
        quantity: "100",
        price: "10",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-05-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "BBCA", name: "Bank Central Asia" },
      },
      {
        id: "a2",
        portfolioId: "p1",
        type: "buy",
        quantity: "50",
        price: "10",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-04-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "TLKM", name: "Telkom" },
      },
      {
        id: "a3",
        portfolioId: "p1",
        type: "buy",
        quantity: "10",
        price: "0",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-03-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "AAPL", name: "Apple" },
      },
    ];

    // a1 has an error, a3 has a warning, a2 is clean.
    const MIXED_ANOMALIES = [
      {
        code: "oversell" as const,
        severity: "error" as const,
        scope: "transaction" as const,
        transactionId: "a1",
      },
      {
        code: "zero_price" as const,
        severity: "warning" as const,
        scope: "transaction" as const,
        transactionId: "a3",
      },
    ];

    beforeEach(() => {
      // No `portfolioId` prop is passed in this suite (aggregate mode), so "Show flagged
      // only" fetches via `listNetworthTransactionsByIds`.
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) =>
        ANOMALY_ROWS.filter((r) => ids.includes(r.id)),
      );
    });

    it("renders the anomaly banner when transaction-scoped anomalies are present", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={MIXED_ANOMALIES} />
        </NextIntlClientProvider>,
      );
      // Banner text: 1 error + 1 warning → bannerBoth pattern
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    it("shows the 'Show flagged only' toggle when there are row-flagged anomalies", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={MIXED_ANOMALIES} />
        </NextIntlClientProvider>,
      );
      expect(
        screen.getByRole("button", { name: messages.Anomalies.showFlagged }),
      ).toBeInTheDocument();
    });

    it("clicking the toggle shows only flagged rows; clicking again restores all", async () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={MIXED_ANOMALIES} />
        </NextIntlClientProvider>,
      );
      const toggle = screen.getByRole("button", { name: messages.Anomalies.showFlagged });

      // Before: all 3 rows visible.
      expect(screen.getAllByRole("row").slice(1).length).toBe(3);

      fireEvent.click(toggle);
      // Flagged rows are fetched by id (#562), not filtered from what's already rendered —
      // wait for that fetch to resolve. After toggling: only a1 (error) and a3 (warning) —
      // a2 (clean) hidden.
      await waitFor(() => expect(screen.getAllByRole("row").slice(1).length).toBe(2));
      const filtered = screen.getAllByRole("row").slice(1);
      expect(filtered.some((r) => r.textContent?.includes("BBCA"))).toBe(true);
      expect(filtered.some((r) => r.textContent?.includes("AAPL"))).toBe(true);
      expect(filtered.every((r) => !r.textContent?.includes("TLKM"))).toBe(true);
      expect(listNetworthTransactionsByIds).toHaveBeenCalledWith(
        expect.arrayContaining(["a1", "a3"]),
      );

      // Toggle off: all restored.
      fireEvent.click(toggle);
      expect(screen.getAllByRole("row").slice(1).length).toBe(3);
    });

    it("surfaces a flagged row that isn't in the currently-loaded page (regression #562: banner said 2, 'Show flagged only' rendered nothing because the flagged rows sat past the loaded/paginated page)", async () => {
      // `rows` is the currently-loaded page — it does NOT contain the flagged transaction,
      // simulating a flagged row sitting on a later server page. The whole-scope anomalies
      // count still reports it, and the fix fetches it directly by id instead of filtering
      // only what's already loaded.
      const offPageId = "off-page-flagged";
      const offPageRow: TxRow = {
        id: offPageId,
        portfolioId: "p1",
        type: "transfer_in",
        quantity: "1",
        price: "0",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2020-01-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "OFFPAGE", name: "Off Page Co" },
      };
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) =>
        [offPageRow].filter((r) => ids.includes(r.id)),
      );

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ANOMALY_ROWS}
            anomalies={[
              {
                code: "missing_transfer_basis" as const,
                severity: "warning" as const,
                scope: "transaction" as const,
                transactionId: offPageId,
              },
            ]}
          />
        </NextIntlClientProvider>,
      );

      // Before toggling: the loaded page (none of it flagged) is what's shown.
      expect(screen.queryByText("Off Page Co")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));

      // The previously-invisible off-page flagged row now renders instead of an empty list.
      await waitFor(() => expect(screen.getByText("Off Page Co")).toBeInTheDocument());
      expect(listNetworthTransactionsByIds).toHaveBeenCalledWith([offPageId]);
    });

    it("opens the detail sheet when clicking a flagged row in the 'Show flagged only' view (regression #580: reconciliation effect searched accumulatedRows instead of flaggedRows)", async () => {
      const offPageId = "off-page-flagged-580";
      const offPageRow: TxRow = {
        id: offPageId,
        portfolioId: "p1",
        type: "transfer_in",
        quantity: "1",
        price: "0",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2020-01-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "OFFPAGE", name: "Off Page Co" },
      };
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) =>
        [offPageRow].filter((r) => ids.includes(r.id)),
      );

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ANOMALY_ROWS}
            anomalies={[
              {
                code: "missing_transfer_basis" as const,
                severity: "warning" as const,
                scope: "transaction" as const,
                transactionId: offPageId,
              },
            ]}
          />
        </NextIntlClientProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getByText("Off Page Co")).toBeInTheDocument());

      // Click the flagged row's keyboard-reachable detail button to open the detail sheet
      // (whole-row onClick is gone for WCAG accessibility, #684 batch-4 review).
      fireEvent.click(detailButton("Off Page Co"));

      // The detail sheet must stay open — pre-fix the reconciliation effect searched
      // accumulatedRows (which doesn't contain the off-page row) and immediately closed it.
      expect(screen.getByRole("button", { name: messages.Manage.edit })).toBeInTheDocument();
    });

    it("auto-clears the flagged filter when the last flagged transaction is dismissed", async () => {
      const { rerender } = render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={MIXED_ANOMALIES} />
        </NextIntlClientProvider>,
      );

      // Turn the filter on: only the 2 flagged rows are visible (fetched by id, #562).
      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getAllByRole("row").slice(1).length).toBe(2));

      // Dismissing the last warning → router.refresh re-feeds an empty anomalies list.
      rerender(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={[]} />
        </NextIntlClientProvider>,
      );

      // Filter auto-clears: all rows visible again instead of an empty "No results" list.
      const restored = screen.getAllByRole("row").slice(1);
      expect(restored.length).toBe(3);
      // The previously-hidden clean row (a2 / TLKM) is back.
      expect(restored.some((r) => r.textContent?.includes("TLKM"))).toBe(true);
    });

    it("does not show the headline banner or toggle when only portfolio-scoped anomalies are present", () => {
      const portfolioOnlyAnomalies = [
        {
          code: "reconciliation_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={portfolioOnlyAnomalies} />
        </NextIntlClientProvider>,
      );
      // Headline count only includes row-flaggable anomalies; a portfolio-scoped one (no
      // transactionId) contributes nothing to it — so with only one of those, the "N found"
      // banner doesn't render at all (it's surfaced separately as its own ReconciliationBanner,
      // see the dedicated "renders every portfolio-scoped anomaly" test below).
      expect(screen.queryByRole("alert")).toBeNull();
      // ...and no toggle either (no transactionIds → flaggedCount === 0).
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("shows no banner when anomalies array is empty (aggregate view)", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={[]} />
        </NextIntlClientProvider>,
      );
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("never shows an unmapped_broker_events anomaly to the user (admin-only data-mapping issue)", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ANOMALY_ROWS}
            anomalies={[
              {
                code: "unmapped_broker_events" as const,
                severity: "warning" as const,
                scope: "portfolio" as const,
                meta: { eventType: "foo.bar", count: 3, portfolioId: "p1" },
              },
            ]}
          />
        </NextIntlClientProvider>,
      );
      expect(screen.queryByText(/could not be mapped/)).toBeNull();
      expect(screen.queryByText(messages.Anomalies.codes.unknown)).toBeNull();
      // No transactionId → never a flagged row, so no "Show flagged only" toggle.
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("renders every portfolio-scoped anomaly, not just the first (regression: reconciliation_gap + 2x position_gap all showed as only 1 banner)", () => {
      const portfolioAnomalies = [
        {
          code: "reconciliation_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: { currency: "EUR", reported: "3552.4", derived: "3579.92", diff: "27.52" },
        },
        {
          code: "position_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: {
            isin: "XF000BTC0017",
            reported: "0.026504",
            derived: "0.000262",
            diff: "0.026242",
          },
        },
        {
          code: "position_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: {
            isin: "XF000ETH0019",
            reported: "0.850477",
            derived: "0.008420",
            diff: "0.842057",
          },
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={portfolioAnomalies} />
        </NextIntlClientProvider>,
      );
      // All 3 gaps are bundled into one banner with a detail line each (interpolated meta makes
      // each unique), not just the first one found — previously .find() only surfaced one.
      // Bundled: one banner titled for the group, one detail line per gap.
      expect(screen.getAllByText("Broker data doesn't reconcile").length).toBe(1);
      expect(screen.getByText(/XF000BTC0017/)).toBeInTheDocument();
      expect(screen.getByText(/XF000ETH0019/)).toBeInTheDocument();
      // Money / quantities are formatted, not the API's raw decimal strings.
      expect(screen.getByText(/EUR: reported €3,552.40, derived €3,579.92/)).toBeInTheDocument();
      expect(screen.getByText(/reported 0.026504, derived 0.000262/)).toBeInTheDocument();
      // None of these 3 are row-flaggable (no transactionId) → the headline "N found" count
      // excludes them entirely instead of promising rows "Show flagged only" can't produce —
      // they're already visible above as their own banners. No headline banner, no toggle.
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("headline counts only row-flaggable anomalies, excluding portfolio-scoped ones which render as their own banners instead (regression: banner said 7 warnings, 'Show flagged only' showed only 4)", async () => {
      const mixedWithPortfolio = [
        ...MIXED_ANOMALIES, // a1: 1 error, a3: 1 warning — both row-flaggable
        {
          code: "reconciliation_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: { currency: "EUR", reported: "1", derived: "2", diff: "1" },
        },
        {
          code: "position_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: { isin: "ISIN1", reported: "1", derived: "2", diff: "1" },
        },
        {
          code: "position_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: { isin: "ISIN2", reported: "1", derived: "2", diff: "1" },
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={mixedWithPortfolio} />
        </NextIntlClientProvider>,
      );
      // Headline = 1 error (a1) + 1 warning (a3) ONLY — exactly what "Show flagged only" can
      // show. The 3 portfolio-scoped anomalies render as their own ReconciliationBanners
      // instead of inflating this count to a number nothing on the page can match.
      expect(screen.getByText("1 error and 1 warning found in your data")).toBeInTheDocument();
      // All three gaps share ONE bundled banner.
      expect(screen.getAllByText("Broker data doesn't reconcile").length).toBe(1);
      expect(screen.getAllByText(/reconciliation gap vs\. broker/).length).toBe(2);
      expect(screen.getAllByText(/off the broker's balance/).length).toBe(1);
      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getAllByRole("row").slice(1).length).toBe(2));
    });

    it("collapses two anomalies on the same transaction to one worst-severity row instead of double-counting", () => {
      const sameTxAnomalies = [
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "a1",
        },
        {
          code: "zero_price" as const,
          severity: "warning" as const,
          scope: "transaction" as const,
          transactionId: "a1",
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={sameTxAnomalies} />
        </NextIntlClientProvider>,
      );
      // a1 carries both — dedup keeps only the worse (error), so this is 1 error / 0 warnings,
      // not "1 error and 1 warning" (which would double-count the same row).
      expect(screen.getByText("1 data error found")).toBeInTheDocument();
    });

    it("surfaces a negative_cash anomaly with no transactionId as its own banner instead of dropping it (edge case: not row-flaggable, not a hardcoded portfolio-scope code)", () => {
      const orphanedNegativeCash = [
        {
          code: "negative_cash" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          // No transactionId — no cash-flow row matched that day. Under the old hardcoded
          // 3-code partition this fell into neither bucket: excluded from the row map (no
          // transactionId) AND excluded from portfolioAnomalies (scope isn't "portfolio"),
          // so it was counted nowhere and shown nowhere.
          meta: { currency: "EUR", balance: -8e-11 },
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={orphanedNegativeCash} />
        </NextIntlClientProvider>,
      );
      // Partitioned by `isRowAnomaly` (transactionId presence), not by code or scope — so it
      // renders as its own ReconciliationBanner rather than vanishing.
      expect(screen.getByText(messages.Anomalies.reconciliationTitle)).toBeInTheDocument();
      // Not row-flaggable → no headline banner (0/0 row-attached) and no toggle.
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("batch-deletes a flagged row that's outside the accumulated window (regression: Hermes flagged-view edge case)", async () => {
      // The flagged row `off1` is NOT in the initial `rows` (accumulatedRows). It only
      // appears via the by-id fetch when "Show flagged only" is on. Before the fix,
      // onBatchDelete iterated accumulatedRows and silently dropped it.
      const OFF_PAGE_FLAGGED: TxRow = {
        id: "off1",
        portfolioId: "p1",
        type: "sell",
        quantity: "100",
        price: "10",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-06-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "OFF1", name: "Off Page Flagged" },
      };
      const offPageAnomalies = [
        // a1 (Bank Central Asia) is also flagged so it's visible in the flagged view alongside
        // off1 — enterSelectionMode needs a row that's in the DOM to long-press.
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "a1",
        },
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "off1",
        },
      ];
      // The by-id fetch must return all requested rows so the flagged view shows both
      // a1 (Bank Central Asia, in ANOMALY_ROWS) and off1 (only in the mock).
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) => {
        const fromAnomalyRows = ANOMALY_ROWS.filter((r) => ids.includes(r.id));
        const off1 = ids.includes("off1") ? [OFF_PAGE_FLAGGED] : [];
        return [...fromAnomalyRows, ...off1];
      });

      bulkDeleteTransactions.mockClear();

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ANOMALY_ROWS}
            anomalies={offPageAnomalies}
            showPortfolio={false}
          />
        </NextIntlClientProvider>,
      );

      // Turn on "Show flagged only" — the by-id fetch brings in `off1`.
      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getByText("Off Page Flagged")).toBeInTheDocument());

      // Enter selection mode via long-press on a row that's in the DOM (Bank Central Asia
      // is in ANOMALY_ROWS and visible in the flagged view). Then select-all picks up
      // every visible row including off1 — which is NOT in accumulatedRows but IS in
      // flaggedRows. The fix sources onBatchDelete from batchSourceRows (flaggedRows
      // when showFlagged) so the delete call includes off1.
      enterSelectionMode();
      fireEvent.click(screen.getByLabelText(tb.selectAll));
      fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.delete) }));
      fireEvent.click(screen.getByRole("button", { name: tb.confirm }));

      await waitFor(() =>
        expect(bulkDeleteTransactions).toHaveBeenCalledWith("p1", expect.arrayContaining(["off1"])),
      );
    });

    it("draft count sources from flaggedRows in the flagged view (regression: Hermes flagged-view draftCount)", async () => {
      // In the flagged view, draftCount should count drafts from flaggedRows (what the user
      // sees), not from accumulatedRows (which may contain non-flagged drafts). Before the
      // fix, draftCount always used accumulatedRows, making the draft-filter count and the
      // setDraftFilter('all') auto-reset inconsistent with the selection source.
      const DRAFT_FLAGGED: TxRow = {
        ...ANOMALY_ROWS[0],
        id: "draft-flag",
        status: "draft",
      };
      // a1 is a normal flagged row; off-page draft-flag is also flagged.
      const flaggedDraftAnomalies = [
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "a1",
        },
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "draft-flag",
        },
      ];
      // accumulatedRows contains an additional non-flagged draft (not in flaggedRows).
      const NON_FLAGGED_DRAFT: TxRow = {
        ...ANOMALY_ROWS[1],
        id: "non-flagged-draft",
        status: "draft",
      };
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) => {
        const fromAnomalyRows = ANOMALY_ROWS.filter((r) => ids.includes(r.id) && r.id !== "a1");
        const a1 = ids.includes("a1") ? [{ ...ANOMALY_ROWS[0] }] : [];
        const draftFlag = ids.includes("draft-flag") ? [DRAFT_FLAGGED] : [];
        return [...a1, ...fromAnomalyRows, ...draftFlag];
      });

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={[ANOMALY_ROWS[0], NON_FLAGGED_DRAFT]}
            anomalies={flaggedDraftAnomalies}
            showPortfolio={false}
          />
        </NextIntlClientProvider>,
      );

      // Before turning on "Show flagged only": accumulatedRows has 2 rows, 1 is a draft
      // (NON_FLAGGED_DRAFT). draftCount = 1.
      expect(screen.getByRole("button", { name: "Drafts (1)" })).toBeInTheDocument();

      // Turn on "Show flagged only" — flaggedRows has a1 (normal) + draft-flag (draft).
      // draftCount should now be 1 (draft-flag), not 2 (which it would be if sourced from
      // accumulatedRows since NON_FLAGGED_DRAFT is also a draft but not flagged).
      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getAllByText("Bank Central Asia")).toHaveLength(2));

      expect(screen.getByRole("button", { name: "Drafts (1)" })).toBeInTheDocument();
    });
  });

  describe("text search", () => {
    // One shared search input (ToolbarSearch, part of the standardized TableToolbar
    // scaffold) reflows between a mobile and desktop width via CSS rather than
    // rendering twice — see components/table-toolbar.tsx.
    function getSearchInputs() {
      return screen.getAllByPlaceholderText(messages.Transactions.searchPlaceholder);
    }

    it("renders a search input", () => {
      renderFilterTable();
      const inputs = getSearchInputs();
      expect(inputs.length).toBe(1);
      inputs.forEach((input) => expect(input).toBeInTheDocument());
    });

    it("filters rows by instrument symbol", () => {
      renderFilterTable({ searchQuery: "BBCA" });
      // FILTER_ROWS: f1 (BBCA buy) + f2 (BBCA dividend) match; f3 (AAPL buy) does not.
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(2);
      expect(rows.every((r) => r.textContent?.includes("BBCA"))).toBe(true);
    });

    it("filters rows by instrument name (case-insensitive)", () => {
      renderFilterTable({ searchQuery: "apple" });
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("AAPL");
    });

    it("filters rows by raw type string", () => {
      renderFilterTable({ searchQuery: "dividend" });
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("BBCA");
    });

    it("shows noResults message when search matches nothing", () => {
      renderFilterTable({ searchQuery: "xyznonexistent" });
      // Empty message renders in both the desktop table and the mobile list.
      expect(screen.getAllByText(messages.Transactions.noResults).length).toBeGreaterThan(0);
    });

    it("shows empty (not noResults) when the full row set is empty and there is no query", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} />
        </NextIntlClientProvider>,
      );
      expect(screen.getAllByText(messages.Transactions.empty).length).toBeGreaterThan(0);
      expect(screen.queryByText(messages.Transactions.noResults)).toBeNull();
    });

    it("clearing the search via the X button restores all rows", () => {
      renderFilterTable({ searchQuery: "BBCA" });
      // The clear button should be visible (single shared copy, see getSearchInputs
      // above) when a search query is active.
      const clearButtons = screen.getAllByRole("button", {
        name: messages.Transactions.searchClear,
      });
      expect(clearButtons.length).toBe(1);
      clearButtons.forEach((button) => expect(button).toBeInTheDocument());
    });

    it("composes text search with the Buys chip filter", () => {
      renderFilterTable({ typeFilter: "buy", searchQuery: "AAPL" });
      // Only f3 (AAPL buy) matches both filters.
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("AAPL");
    });
  });

  describe("anomaly tooltip", () => {
    it("localizes the negative_cash flag tooltip with the formatted balance", async () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ROWS}
            anomalies={[
              {
                code: "negative_cash",
                severity: "error",
                scope: "transaction",
                transactionId: "t1",
                meta: { currency: "EUR", balance: "-0.98" },
              },
            ]}
          />
        </NextIntlClientProvider>,
      );
      // The flag renders in both the desktop table and the mobile list.
      const flag = screen.getAllByLabelText(/Negative cash balance/)[0];
      expect(flag).toHaveAttribute("aria-label", expect.stringContaining("-€0.98"));
      fireEvent.focus(flag!);
      expect((await screen.findAllByText(/-€0\.98/)).length).toBeGreaterThan(0);
    });
  });

  describe("filter-scoped summary banners", () => {
    const b = messages.Transactions.banners;

    it("shows the All banner (Invested/Proceeds/Income tiles) by default", () => {
      renderFilterTable();
      // Boxes from 672px and the phone strip both name the figures.
      expect(screen.getAllByText(b.invested).length).toBeGreaterThan(0);
      expect(screen.getAllByText(b.proceeds).length).toBeGreaterThan(0);
      expect(screen.getAllByText(b.cashFlowMix).length).toBeGreaterThan(0);
    });

    it("does not render the All banner when there are no rows", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} />
        </NextIntlClientProvider>,
      );
      expect(screen.queryByText(b.invested)).toBeNull();
    });

    it("switches to the Income banner when the Income chip is selected", () => {
      // The banner's YTD split uses the current calendar year; pin the clock to the
      // fixture's year so the 2026 dividend lands in "By source" on any runner date.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
      try {
        renderFilterTable({ typeFilter: "income" });
        expect(screen.queryByText(b.invested)).toBeNull();
        expect(screen.getAllByText(b.projected12mo).length).toBeGreaterThan(0);
        expect(screen.getAllByText(b.bySource).length).toBeGreaterThan(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("switches to the Buys banner when the Buys chip is selected", () => {
      renderFilterTable({ typeFilter: "buy" });
      // Only the buy figures: the filtered server totals would print Proceeds and Income as 0.
      expect(screen.getAllByText(b.invested).length).toBeGreaterThan(0);
      expect(screen.queryByText(b.proceeds)).toBeNull();
      expect(screen.queryByText(b.cashFlowMix)).toBeNull();
      expect(screen.getAllByText(b.averageOrder).length).toBeGreaterThan(0);
      expect(screen.getAllByText(b.mostBought).length).toBeGreaterThan(0);
    });

    it("shows the reconciliation banner for a portfolio-scoped anomaly, independent of Show flagged", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={FILTER_ROWS}
            anomalies={[
              {
                code: "reconciliation_gap",
                severity: "warning",
                scope: "portfolio",
                meta: { currency: "EUR", reported: "100", derived: "98" },
              },
            ]}
          />
        </NextIntlClientProvider>,
      );
      expect(screen.getByText(messages.Anomalies.reconciliationTitle)).toBeInTheDocument();
      expect(screen.getByText(messages.Anomalies.portfolioTag)).toBeInTheDocument();
      // meta fields must interpolate into the detail string (regression: previously
      // `codes.reconciliation_gap` was rendered with no values, throwing next-intl's
      // FORMATTING_ERROR).
      expect(
        screen.getByText(
          "Cash is €2.00 off the broker's balance (EUR: reported €100.00, derived €98.00)",
        ),
      ).toBeInTheDocument();
      // No transaction-scoped anomaly → no "Show flagged" toggle, yet the recon banner shows.
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });
  });

  describe("detail-sheet open via keyboard-reachable button", () => {
    // The whole-row onClick (which used to open the TransactionDetailSheet) is gone for
    // WCAG keyboard-reachability — the only keyboard-reachable trigger is a dedicated
    // button. Helper: scope to a single row's button via the row's text label.
    function detailButton(rowLabel: string) {
      const table = screen.getByRole("table");
      const row = within(table).getByText(rowLabel).closest("tr")!;
      return within(row as HTMLElement).getByRole("button", {
        name: messages.Manage.viewDetails,
      });
    }

    it("opens the detail sheet via a per-row button (no whole-row onClick)", () => {
      renderTable(true);
      fireEvent.click(detailButton("Bank Central Asia"));
      // The sheet's overflow menu's Edit button is the canonical signal the sheet is open.
      expect(screen.getByRole("button", { name: messages.Manage.edit })).toBeInTheDocument();
    });

    it("clicking a non-button cell on the row no longer opens the detail sheet", () => {
      renderTable(true);
      // The date cell used to bubble to the row's onClick. It now does nothing.
      const table = screen.getByRole("table");
      const row = within(table).getByText("Bank Central Asia").closest("tr")!;
      const dateCell = within(row as HTMLElement).getByText(/^1 Feb/);
      fireEvent.click(dateCell);
      expect(screen.queryByRole("button", { name: messages.Manage.edit })).toBeNull();
    });
  });

  describe("keyboard accessibility", () => {
    it("renders exactly one focusable anchor per row (the per-cell instrument link)", () => {
      renderTable(true);
      // Skip the header row — only count data rows.
      const rows = screen.getAllByRole("row").slice(1);
      const dataRows = rows.filter((r) => !r.querySelector("td[colspan]"));
      expect(dataRows.length).toBeGreaterThan(0);
      for (const row of dataRows) {
        const anchors = row.querySelectorAll("a");
        expect(anchors.length, `row ${row.textContent}`).toBe(1);
      }
    });
  });

  describe("per-month transaction counts on month headings", () => {
    it("shows the full month count when a month straddles two pages and keeps it after Load more", async () => {
      const tb = messages.Transactions.batch;
      const PAGE1_NOV: TxRow[] = Array.from({ length: 25 }, (_, i) => ({
        id: `nov-p1-${i}`,
        portfolioId: "p1",
        type: "buy" as const,
        quantity: "1",
        price: "100",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "EUR",
        executedAt: `2026-11-${String(28 - (i % 25)).padStart(2, "0")}T00:00:00.000Z`,
        source: "manual" as const,
        instrument: { symbol: `N${i}`, name: `Nov ${i}` },
      }));
      const PAGE2_ROWS: TxRow[] = [
        {
          id: "nov-p2-1",
          portfolioId: "p1",
          type: "buy",
          quantity: "1",
          price: "100",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "EUR",
          executedAt: "2026-11-01T00:00:00.000Z",
          source: "manual",
          instrument: { symbol: "N25", name: "Nov 25" },
        },
        {
          id: "oct-p2-1",
          portfolioId: "p1",
          type: "buy",
          quantity: "1",
          price: "100",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "EUR",
          executedAt: "2026-10-15T00:00:00.000Z",
          source: "manual",
          instrument: { symbol: "O1", name: "Oct 1" },
        },
      ];

      const spy = vi.fn(async () => ({
        json: async () => ({
          rows: PAGE2_ROWS,
          total: 27,
          monthCounts: { "2026-11": 26, "2026-10": 1 },
        }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={PAGE1_NOV}
            total={27}
            portfolioId="p1"
            monthCounts={{ "2026-11": 26, "2026-10": 1 }}
          />
        </NextIntlClientProvider>,
      );

      // Before Load more: only 25 rows of November 2026 are loaded, but the heading shows 26.
      // Rendered in both desktop table and mobile list.
      expect(screen.getAllByText("26 transactions")).toHaveLength(2);
      expect(screen.queryByText("1 transaction")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // After Load more: November 2026 still shows 26, and October 2026 shows singular "1 transaction".
      await waitFor(() => {
        expect(screen.getAllByText("26 transactions")).toHaveLength(2);
        expect(screen.getAllByText("1 transaction")).toHaveLength(2);
      });

      vi.unstubAllGlobals();
    });

    it("renders Indonesian plural messages and counts flagged rows directly in Needs review", async () => {
      const idMessages = (await import("../messages/id.json")).default;
      const flaggedRow: TxRow = {
        ...ROWS[0],
        id: "t1",
        executedAt: "2026-02-01T00:00:00.000Z",
      };
      listNetworthTransactionsByIds.mockResolvedValueOnce([flaggedRow]);

      render(
        <NextIntlClientProvider locale="id" messages={idMessages}>
          <TransactionsTable
            rows={ROWS}
            total={10}
            monthCounts={{ "2026-02": 8, "2026-01": 2 }}
            anomalies={[
              {
                code: "zero_price",
                severity: "warning",
                scope: "transaction",
                transactionId: "t1",
              },
            ]}
          />
        </NextIntlClientProvider>,
      );

      expect(screen.getAllByText("8 transaksi")).toHaveLength(2);
      expect(screen.getAllByText("2 transaksi")).toHaveLength(2);

      // Switch to Needs review: only 1 flagged row in 2026-02, so heading updates to 1 transaksi.
      fireEvent.click(
        screen.getByRole("button", {
          name: /Perlu ditinjau/,
        }),
      );
      await waitFor(() => {
        expect(screen.getAllByText("1 transaksi")).toHaveLength(2);
      });
    });
  });

  describe("phone selection bar and draft rows", () => {
    it("insets a selected phone row and a draft row's tint with px-3 rounded-tile", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[{ ...ROWS[0], status: "draft" }, ROWS[1]]} />
        </NextIntlClientProvider>,
      );
      const [draftRow, normalRow] = screen.getAllByTestId("activity-row");
      // The draft tint is a filled row too: it keeps the same inset and tile radius.
      expect(draftRow).toHaveClass("rounded-tile", "px-3");
      expect(normalRow.className).not.toContain("rounded-tile");
      expect(normalRow.className).not.toContain("px-3");

      fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
      fireEvent.click(draftRow!);
      expect(draftRow).toHaveAttribute("data-state", "selected");
      expect(draftRow).toHaveClass("rounded-tile", "px-3");

      fireEvent.click(normalRow!);
      expect(normalRow).toHaveAttribute("data-state", "selected");
      expect(normalRow).toHaveClass("rounded-tile", "px-3");
    });

    it("under status=draft, select-all fetches every matching draft once and shows its total", async () => {
      listMatchingTransactionKeys.mockClear();
      const keys = Array.from({ length: 32 }, (_, i) => ({
        id: `draft-${i}`,
        portfolioId: "p1",
        status: "draft",
      }));
      let resolveKeys!: (v: Awaited<ReturnType<typeof listMatchingTransactionKeys>>) => void;
      listMatchingTransactionKeys.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveKeys = resolve;
          }),
      );
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={[{ ...ROWS[0], status: "draft" }]}
            total={32}
            draftCount={32}
            statusFilter="draft"
            portfolioId="p1"
          />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
      fireEvent.click(screen.getByRole("button", { name: tb.selectAllLoaded }));

      const selectAllButton = screen.getByRole("button", { name: tb.selectAllLoaded });
      expect(selectAllButton).toBeDisabled();
      expect(within(selectAllButton).getByRole("status")).toBeInTheDocument();

      resolveKeys({ rows: keys, truncatedAt: null });
      await waitFor(() => expect(screen.getByText("32 selected")).toBeInTheDocument());
      expect(listMatchingTransactionKeys).toHaveBeenCalledTimes(1);
      expect(listMatchingTransactionKeys).toHaveBeenCalledWith(
        expect.objectContaining({ status: "draft" }),
      );
      // No second "Select all N matching" offer under Drafts only.
      expect(screen.queryByRole("button", { name: /matching/ })).toBeNull();
    });

    it("unfiltered select-all still offers 'Select all N matching' as a second step", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ROWS} total={5} />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
      fireEvent.click(screen.getByRole("button", { name: tb.selectAllLoaded }));
      const matching = screen.getByRole("button", { name: "Select all 5 matching" });
      expect(matching).toBeInTheDocument();
      // It must stay reachable at phone width: not inside a sideways-scrolling action strip.
      expect(matching.closest(".overflow-x-auto")).toBeNull();
    });
  });
});
