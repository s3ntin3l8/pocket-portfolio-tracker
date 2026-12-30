import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { instruments, transactions } from "@portfolio/db";
import { eq } from "drizzle-orm";
import {
  app,
  token,
  auth,
  setupApiApp,
  teardownApiApp,
  seedUserAPortfolio,
} from "./api-fixture.js";

describe("auth + portfolios + transactions", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeAll(async () => {
    await setupApiApp();
    await seedUserAPortfolio();
  });

  afterAll(async () => {
    await teardownApiApp();
  });

  it("records a transaction and derives holdings", async () => {
    const t = await token("user-a");
    const portfolioId = (
      await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) })
    ).json()[0].id;

    // Reference instrument (no instrument endpoint in this slice).
    const [bbca] = await app.db
      .insert(instruments)
      .values({ symbol: "BBCA", market: "IDX", assetClass: "equity", currency: "IDR", name: "BCA" })
      .returning();

    const tx = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: bbca.id,
        quantity: "100",
        price: "9500",
        currency: "IDR",
        executedAt: "2026-01-15T03:00:00.000Z",
      },
    });
    expect(tx.statusCode).toBe(201);

    const holdings = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    expect(holdings.statusCode).toBe(200);
    expect(holdings.json().holdings).toEqual([
      {
        instrumentId: bbca.id,
        quantity: "100",
        avgCost: "9500",
        costBasis: "950000",
        realizedPnL: "0",
        costCurrency: "IDR",
      },
    ]);

    // The transaction list carries instrument metadata for rendering.
    const txList = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?all=1`,
      headers: auth(t),
    });
    expect(txList.json()[0].instrument).toMatchObject({
      symbol: "BBCA",
      name: "BCA",
      assetClass: "equity",
      unit: "shares",
      market: "IDX",
      sector: null,
    });
  });

  it("rejects invalid quantities and dates while allowing edits to a sell with a tax refund", async () => {
    const headers = auth(await token("transaction-validation-user"));
    const portfolio = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers,
      payload: { name: "Transaction validation test", baseCurrency: "EUR" },
    });
    expect(portfolio.statusCode).toBe(201);
    const [instrument] = await app.db
      .insert(instruments)
      .values({
        symbol: "VALID",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Transaction Validation Co",
      })
      .returning();
    const url = `/portfolios/${portfolio.json().id}/transactions`;
    const payload = {
      type: "sell",
      instrumentId: instrument.id,
      quantity: "5",
      price: "100",
      tax: "-5.06",
      currency: "EUR",
      executedAt: "2026-01-10",
    };

    for (const invalid of [{ quantity: "-5" }, { executedAt: null }]) {
      const res = await app.inject({
        method: "POST",
        url,
        headers,
        payload: { ...payload, ...invalid },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe("validation_error");
    }

    const created = await app.inject({ method: "POST", url, headers, payload });
    expect(created.statusCode).toBe(201);
    const editUrl = `${url}/${created.json().id}`;
    const invalidEdit = await app.inject({
      method: "PATCH",
      url: editUrl,
      headers,
      payload: { ...payload, quantity: "-5" },
    });
    expect(invalidEdit.statusCode).toBe(400);
    expect(invalidEdit.json().error).toBe("validation_error");

    const unchangedEdit = await app.inject({ method: "PATCH", url: editUrl, headers, payload });
    expect(unchangedEdit.statusCode).toBe(200);
    expect(unchangedEdit.json()).toMatchObject({ tax: "-5.06", quantity: "5" });
  });

  it("filters the paginated transaction list by year across a calendar boundary", async () => {
    // Regression: the year filter went from `EXTRACT(YEAR FROM executed_at) = y` to a
    // sargable [start, end) date range — this pins the boundary dates (Dec 31 23:59 vs
    // Jan 1 00:00 UTC) so a future refactor can't silently shift a row into the wrong year.
    const t = await token("year-filter-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Year filter test", baseCurrency: "idr" },
      })
    ).json().id;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "BBYF",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Year Filter Test Co",
      })
      .returning();

    const buy = (executedAt: string) =>
      app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "buy",
          instrumentId: inst.id,
          quantity: "10",
          price: "1000",
          currency: "IDR",
          executedAt,
        },
      });

    await buy("2024-12-31T23:59:59.000Z"); // last instant of 2024
    await buy("2025-01-01T00:00:00.000Z"); // first instant of 2025
    await buy("2025-06-15T12:00:00.000Z");

    const y2024 = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?page=1&year=2024`,
      headers: auth(t),
    });
    expect(y2024.statusCode).toBe(200);
    expect(y2024.json().total).toBe(1);
    expect(y2024.json().rows[0].executedAt).toBe("2024-12-31T23:59:59.000Z");

    const y2025 = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?page=1&year=2025`,
      headers: auth(t),
    });
    expect(y2025.statusCode).toBe(200);
    expect(y2025.json().total).toBe(2);
  });

  it("reports total + summary correctly on a normal page and on an out-of-range page", async () => {
    // Regression: count + summary are folded into the page query via COUNT(*)/SUM(...)
    // OVER () (one scan instead of three). A window aggregate only rides along on rows
    // the query actually returns, so requesting a page whose offset skips past every
    // matching row (rows come back empty) must still report the true total/summary via
    // the separate fallback query, not silently report zero.
    const t = await token("pagination-total-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Pagination total test", baseCurrency: "idr" },
      })
    ).json().id;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "BBPT",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Pagination Test Co",
      })
      .returning();

    for (const [type, price] of [
      ["buy", "1000"],
      ["buy", "1000"],
      ["sell", "1200"],
      ["dividend", "50"],
    ] as const) {
      const res = await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type,
          instrumentId: inst.id,
          quantity: type === "dividend" ? "0" : "10",
          price,
          currency: "IDR",
          executedAt: "2025-03-01T00:00:00.000Z",
        },
      });
      expect(res.statusCode).toBe(201);
    }

    // pageSize=2 → page 1 has rows and an accurate window-derived total/summary.
    const page1 = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?page=1&pageSize=2`,
      headers: auth(t),
    });
    expect(page1.statusCode).toBe(200);
    const body1 = page1.json();
    expect(body1.rows).toHaveLength(2);
    expect(body1.total).toBe(4);
    expect(body1.summary).toMatchObject({
      totalInvested: "20000", // 2 buys × 10 × 1000
      totalProceeds: "12000", // 1 sell × 10 × 1200
    });

    // page 10 is entirely beyond the 4 available rows → empty page, but total/summary
    // must still reflect all 4 rows, not fall back to 0 (the merged-query edge case).
    const page10 = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?page=10&pageSize=2`,
      headers: auth(t),
    });
    expect(page10.statusCode).toBe(200);
    const body10 = page10.json();
    expect(body10.rows).toHaveLength(0);
    expect(body10.total).toBe(4);
    expect(body10.summary).toEqual(body1.summary);
  });

  it("reports the true total on an out-of-range page of /networth/transactions", async () => {
    // Same merged-query fallback as the per-portfolio endpoint, exercised on the
    // cross-portfolio aggregate path.
    const t = await token("networth-pagination-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Networth pagination test", baseCurrency: "idr" },
      })
    ).json().id;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "BBNP",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Networth Pagination Test Co",
      })
      .returning();

    for (let i = 0; i < 3; i++) {
      const res = await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "buy",
          instrumentId: inst.id,
          quantity: "1",
          price: "100",
          currency: "IDR",
          executedAt: "2025-03-01T00:00:00.000Z",
        },
      });
      expect(res.statusCode).toBe(201);
    }

    const page1 = await app.inject({
      method: "GET",
      url: "/networth/transactions?page=1&pageSize=2",
      headers: auth(t),
    });
    expect(page1.statusCode).toBe(200);
    expect(page1.json().rows).toHaveLength(2);
    expect(page1.json().total).toBe(3);

    const page10 = await app.inject({
      method: "GET",
      url: "/networth/transactions?page=10&pageSize=2",
      headers: auth(t),
    });
    expect(page10.statusCode).toBe(200);
    expect(page10.json().rows).toHaveLength(0);
    expect(page10.json().total).toBe(3);
  });

  it("reports correct summary totals from /networth/transactions across multiple portfolios", async () => {
    const t = await token("networth-summary-user");
    const pf1 = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Networth summary PF1", baseCurrency: "idr" },
      })
    ).json().id;
    const pf2 = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Networth summary PF2", baseCurrency: "idr" },
      })
    ).json().id;

    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "NSUM",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Networth Summary Test Co",
      })
      .returning();

    // pf1: 2 buys (10×1000 each) + 1 sell (10×1200) + 1 dividend (0×50)
    for (const [type, price] of [
      ["buy", "1000"],
      ["buy", "1000"],
      ["sell", "1200"],
      ["dividend", "50"],
    ] as const) {
      const res = await app.inject({
        method: "POST",
        url: `/portfolios/${pf1}/transactions`,
        headers: auth(t),
        payload: {
          type,
          instrumentId: inst.id,
          quantity: type === "dividend" ? "0" : "10",
          price,
          currency: "IDR",
          executedAt: "2025-03-01T00:00:00.000Z",
        },
      });
      expect(res.statusCode).toBe(201);
    }
    // pf2: 1 buy (5×2000)
    await app.inject({
      method: "POST",
      url: `/portfolios/${pf2}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: inst.id,
        quantity: "5",
        price: "2000",
        currency: "IDR",
        executedAt: "2025-06-01T00:00:00.000Z",
      },
    });

    // --- normal page ---
    const page1 = await app.inject({
      method: "GET",
      url: "/networth/transactions?page=1&pageSize=10",
      headers: auth(t),
    });
    expect(page1.statusCode).toBe(200);
    const body1 = page1.json();
    expect(body1.total).toBe(5);
    expect(body1.summary).toMatchObject({
      // pf1: 2×10×1000 = 20000, pf2: 1×5×2000 = 10000 → 30000
      totalInvested: "30000",
      // pf1: 1×10×1200 = 12000
      totalProceeds: "12000",
      // pf1: a qty-0 dividend is a lump sum in `price` (cashFlow parity, audit B3) → 50
      totalIncome: "50",
    });

    // --- out-of-range page (fallback path) ---
    const page10 = await app.inject({
      method: "GET",
      url: "/networth/transactions?page=10&pageSize=10",
      headers: auth(t),
    });
    expect(page10.statusCode).toBe(200);
    const body10 = page10.json();
    expect(body10.rows).toHaveLength(0);
    expect(body10.total).toBe(5);
    expect(body10.summary).toEqual(body1.summary);
  });

  it("returns a type/year-filter-independent `years` list from /networth/transactions", async () => {
    // Regression: the year filter chip on the Activity screen relies on `years` covering
    // every year with transactions, not just the years present in the currently filtered
    // page — otherwise the chip only shows up once a filter happens to span multiple years.
    const t = await token("networth-years-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Networth years test", baseCurrency: "idr" },
      })
    ).json().id;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "BBNY",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Networth Years Test Co",
      })
      .returning();

    for (const executedAt of ["2022-06-01T00:00:00.000Z", "2024-06-01T00:00:00.000Z"]) {
      const res = await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "buy",
          instrumentId: inst.id,
          quantity: "1",
          price: "100",
          currency: "IDR",
          executedAt,
        },
      });
      expect(res.statusCode).toBe(201);
    }

    // A type filter that matches neither transaction (both are "buy") — `rows`/`total`
    // reflect the filter, but `years` must still list both years.
    const byType = await app.inject({
      method: "GET",
      url: "/networth/transactions?page=1&pageSize=25&type=income",
      headers: auth(t),
    });
    expect(byType.statusCode).toBe(200);
    const byTypeBody = byType.json();
    expect(byTypeBody.rows).toHaveLength(0);
    expect(byTypeBody.years).toEqual(expect.arrayContaining(["2022", "2024"]));

    // A year filter narrows `rows`, but `years` must still list both years so the
    // dropdown itself isn't filtered by the currently-selected year.
    const byYear = await app.inject({
      method: "GET",
      url: "/networth/transactions?page=1&pageSize=25&year=2022",
      headers: auth(t),
    });
    expect(byYear.statusCode).toBe(200);
    const byYearBody = byYear.json();
    expect(byYearBody.rows).toHaveLength(1);
    expect(byYearBody.years).toEqual(expect.arrayContaining(["2022", "2024"]));
  });

  it("deletes a transaction (owner only)", async () => {
    const t = await token("user-a");
    const portfolioId = (
      await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) })
    ).json()[0].id;

    const [oas] = await app.db
      .insert(instruments)
      .values({ symbol: "ORI", market: "IDX", assetClass: "bond", currency: "IDR", name: "ORI023" })
      .returning();
    const txId = (
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "buy",
          instrumentId: oas.id,
          quantity: "10",
          price: "100000",
          currency: "IDR",
          executedAt: "2026-01-10T00:00:00.000Z",
        },
      })
    ).json().id;

    // Another user can't delete it.
    const tB = await token("user-b");
    const cross = await app.inject({
      method: "DELETE",
      url: `/portfolios/${portfolioId}/transactions/${txId}`,
      headers: auth(tB),
    });
    expect(cross.statusCode).toBe(404);

    // The owner can.
    const del = await app.inject({
      method: "DELETE",
      url: `/portfolios/${portfolioId}/transactions/${txId}`,
      headers: auth(t),
    });
    expect(del.statusCode).toBe(204);

    // It's gone; deleting again 404s.
    const again = await app.inject({
      method: "DELETE",
      url: `/portfolios/${portfolioId}/transactions/${txId}`,
      headers: auth(t),
    });
    expect(again.statusCode).toBe(404);
    expect(again.json().error).toBe("transaction_not_found");
  });

  it("updates a transaction (owner only)", async () => {
    const t = await token("user-a");
    const portfolioId = (
      await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) })
    ).json()[0].id;

    const [gld] = await app.db
      .insert(instruments)
      .values({
        symbol: "GLD",
        market: "XAU",
        assetClass: "gold",
        unit: "grams",
        currency: "IDR",
        name: "Antam Gold",
      })
      .returning();
    const txId = (
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "buy",
          instrumentId: gld.id,
          quantity: "5",
          price: "1140000",
          currency: "IDR",
          executedAt: "2026-02-08T00:00:00.000Z",
        },
      })
    ).json().id;

    // A non-owner can't update it.
    const cross = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}/transactions/${txId}`,
      headers: auth(await token("user-b")),
      payload: {
        type: "buy",
        quantity: "9",
        price: "1140000",
        currency: "IDR",
        executedAt: "2026-02-08T00:00:00.000Z",
      },
    });
    expect(cross.statusCode).toBe(404);

    // The owner can change the quantity.
    const res = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}/transactions/${txId}`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: gld.id,
        quantity: "8",
        price: "1150000",
        currency: "IDR",
        executedAt: "2026-02-08T00:00:00.000Z",
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: txId, quantity: "8", price: "1150000" });

    // Unknown id 404s.
    const missing = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}/transactions/${gld.id}`,
      headers: auth(t),
      payload: {
        type: "buy",
        quantity: "1",
        price: "1",
        currency: "IDR",
        executedAt: "2026-02-08T00:00:00.000Z",
      },
    });
    expect(missing.statusCode).toBe(404);
  });

  it("creates a savings_plan transaction with kind and returns it", async () => {
    const t = await token("user-sp");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "SP Test", baseCurrency: "eur" },
      })
    ).json().id;
    const [eq] = await app.db
      .insert(instruments)
      .values({
        symbol: "XETRA",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Test ETF",
      })
      .returning();

    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "savings_plan",
        instrumentId: eq.id,
        quantity: "1.5",
        price: "200",
        currency: "EUR",
        executedAt: "2026-03-01T00:00:00.000Z",
        kind: "saveback",
      },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ type: "savings_plan", kind: "saveback", quantity: "1.5" });
  });

  it("PATCH preserves kind and provenance (source/externalId)", async () => {
    // Simulate an imported transaction that had source+externalId set.
    const t = await token("user-prov");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Prov Test", baseCurrency: "eur" },
      })
    ).json().id;
    const [eq] = await app.db
      .insert(instruments)
      .values({
        symbol: "PROV",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Prov Inst",
      })
      .returning();

    // Create with kind + externalId to simulate an import.
    const created = (
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "buy",
          instrumentId: eq.id,
          quantity: "10",
          price: "100",
          currency: "EUR",
          executedAt: "2026-03-10T00:00:00.000Z",
          source: "csv",
          externalId: "csv-row-42",
          kind: "saveback",
        },
      })
    ).json();
    const txId: string = created.id;

    // PATCH that sends back the original source/externalId (as the edit form does).
    const res = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}/transactions/${txId}`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: eq.id,
        quantity: "10",
        price: "100",
        fees: "0",
        currency: "EUR",
        executedAt: "2026-03-10T00:00:00.000Z",
        source: "csv",
        externalId: "csv-row-42",
        kind: "saveback",
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: txId,
      source: "csv",
      externalId: "csv-row-42",
      kind: "saveback",
    });
  });

  it("PATCH never rewrites source or externalId (IBKR edit, omitted or changed source)", async () => {
    const t = await token("user-src");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Source Test", baseCurrency: "eur" },
      })
    ).json().id;
    const seed = async (source: "ibkr" | "pytr" | "csv") => {
      const [row] = await app.db
        .insert(transactions)
        .values({
          portfolioId,
          type: "deposit",
          quantity: "0",
          price: "100",
          currency: "EUR",
          executedAt: new Date("2026-03-10T00:00:00.000Z"),
          source,
          externalId: `${source}-event-1`,
        })
        .returning();
      return row!;
    };
    const stored = async (id: string) =>
      (await app.db.select().from(transactions).where(eq(transactions.id, id)))[0]!;
    // The web edit form's payload for a cash row.
    const body = {
      type: "deposit",
      instrumentId: null,
      quantity: "0",
      price: "100",
      fees: "2",
      tax: null,
      fxRate: null,
      perShare: null,
      shares: null,
      nativeCurrency: null,
      grossNative: null,
      kind: null,
      description: null,
      tags: null,
      currency: "EUR",
      executedAt: "2026-03-10T00:00:00.000Z",
      idReinvested: false,
    };
    const patch = (id: string, payload: object) =>
      app.inject({
        method: "PATCH",
        url: `/portfolios/${portfolioId}/transactions/${id}`,
        headers: auth(t),
        payload,
      });

    const ibkr = await seed("ibkr");
    const edit = await patch(ibkr.id, { ...body, source: "ibkr", externalId: ibkr.externalId });
    expect(edit.statusCode).toBe(200);
    expect(await stored(ibkr.id)).toMatchObject({
      fees: expect.stringMatching(/^2(\.0+)?$/),
      source: "ibkr",
      externalId: "ibkr-event-1",
    });

    const pytr = await seed("pytr");
    expect((await patch(pytr.id, body)).statusCode).toBe(200);
    expect(await stored(pytr.id)).toMatchObject({ source: "pytr", externalId: "pytr-event-1" });

    const csv = await seed("csv");
    const changed = await patch(csv.id, { ...body, source: "manual", externalId: "other" });
    expect(changed.statusCode).toBe(200);
    expect(await stored(csv.id)).toMatchObject({ source: "csv", externalId: "csv-event-1" });
  });

  it("answers 404 instrument_not_found for an unknown instrument on POST and PATCH, writing nothing", async () => {
    const headers = auth(await token("tx-bad-instrument-user"));
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers,
        payload: { name: "Bad instrument test", baseCurrency: "EUR" },
      })
    ).json().id as string;
    const [instrument] = await app.db
      .insert(instruments)
      .values({
        symbol: "BINSTR",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Bad Instrument Test Co",
      })
      .returning();
    const unknownInstrumentId = "00000000-0000-4000-8000-000000000001";
    const url = `/portfolios/${portfolioId}/transactions`;
    const payload = {
      type: "buy",
      instrumentId: instrument.id,
      quantity: "1",
      price: "100",
      currency: "EUR",
      executedAt: "2026-05-01T00:00:00.000Z",
    };

    const postBad = await app.inject({
      method: "POST",
      url,
      headers,
      payload: { ...payload, instrumentId: unknownInstrumentId },
    });
    expect(postBad.statusCode).toBe(404);
    expect(postBad.json()).toEqual({ error: "instrument_not_found" });
    expect(
      await app.db.select().from(transactions).where(eq(transactions.portfolioId, portfolioId)),
    ).toHaveLength(0);

    const created = await app.inject({ method: "POST", url, headers, payload });
    expect(created.statusCode).toBe(201);
    const txId = created.json().id as string;

    const patchBad = await app.inject({
      method: "PATCH",
      url: `${url}/${txId}`,
      headers,
      payload: { ...payload, instrumentId: unknownInstrumentId },
    });
    expect(patchBad.statusCode).toBe(404);
    expect(patchBad.json()).toEqual({ error: "instrument_not_found" });
    const [stored] = await app.db.select().from(transactions).where(eq(transactions.id, txId));
    expect(stored.instrumentId).toBe(instrument.id);
  });

  it("answers 409 transaction_exists for a duplicate source and externalId on POST", async () => {
    const headers = auth(await token("tx-dup-external-user"));
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers,
        payload: { name: "Duplicate externalId test", baseCurrency: "EUR" },
      })
    ).json().id as string;
    const url = `/portfolios/${portfolioId}/transactions`;
    const payload = {
      type: "deposit",
      quantity: "0",
      price: "100",
      currency: "EUR",
      executedAt: "2026-05-02T00:00:00.000Z",
      source: "manual",
      externalId: "dup-external-1",
    };

    const first = await app.inject({ method: "POST", url, headers, payload });
    expect(first.statusCode).toBe(201);
    const second = await app.inject({ method: "POST", url, headers, payload });
    expect(second.statusCode).toBe(409);
    expect(second.json()).toEqual({ error: "transaction_exists" });
    expect(
      await app.db.select().from(transactions).where(eq(transactions.portfolioId, portfolioId)),
    ).toHaveLength(1);
  });

  it("PATCH re-saving its own source and externalId succeeds", async () => {
    const headers = auth(await token("tx-patch-own-external-user"));
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers,
        payload: { name: "Patch own externalId test", baseCurrency: "EUR" },
      })
    ).json().id as string;
    const url = `/portfolios/${portfolioId}/transactions`;
    const payload = {
      type: "deposit",
      quantity: "0",
      price: "100",
      currency: "EUR",
      executedAt: "2026-05-03T00:00:00.000Z",
      source: "manual",
      externalId: "patch-own-external-1",
    };
    const created = await app.inject({ method: "POST", url, headers, payload });
    expect(created.statusCode).toBe(201);
    const txId = created.json().id as string;

    const patched = await app.inject({
      method: "PATCH",
      url: `${url}/${txId}`,
      headers,
      payload: { ...payload, price: "150", source: "manual", externalId: "patch-own-external-1" },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({
      id: txId,
      price: expect.stringMatching(/^150(\.0+)?$/),
      source: "manual",
      externalId: "patch-own-external-1",
    });
  });

  it("batch-deletes transactions, ignoring foreign ids (owner only)", async () => {
    // A dedicated user/portfolio so the count isn't perturbed by other tests.
    const t = await token("bulk-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Bulk", baseCurrency: "idr" },
      })
    ).json().id;

    const [ins] = await app.db
      .insert(instruments)
      .values({
        symbol: "ANTM",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Aneka Tambang",
      })
      .returning();
    async function makeTx() {
      return (
        await app.inject({
          method: "POST",
          url: `/portfolios/${portfolioId}/transactions`,
          headers: auth(t),
          payload: {
            type: "buy",
            instrumentId: ins.id,
            quantity: "1",
            price: "1000",
            currency: "IDR",
            executedAt: "2026-01-20T00:00:00.000Z",
          },
        })
      ).json().id as string;
    }
    const id1 = await makeTx();
    const id2 = await makeTx();
    const id3 = await makeTx();

    // A non-owner can't batch-delete in this portfolio.
    const cross = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions/bulk-delete`,
      headers: auth(await token("user-b")),
      payload: { ids: [id1] },
    });
    expect(cross.statusCode).toBe(404);

    // The owner deletes two of the three; a foreign id is silently ignored.
    const foreign = "00000000-0000-0000-0000-000000000000";
    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions/bulk-delete`,
      headers: auth(t),
      payload: { ids: [id1, id2, foreign] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ deleted: 2 });

    // Only id3 remains.
    const remaining = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/transactions?all=1`,
        headers: auth(t),
      })
    ).json();
    expect(remaining.map((x: { id: string }) => x.id)).toEqual([id3]);

    // An empty id list is rejected.
    const empty = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions/bulk-delete`,
      headers: auth(t),
      payload: { ids: [] },
    });
    expect(empty.statusCode).toBe(400);
  });

  it("accepts a bodyless DELETE that advertises application/json", async () => {
    // Browsers (via the api-client) send Content-Type: application/json on every
    // request. A bodyless DELETE carrying that header must not be rejected with a
    // 400 (FST_ERR_CTP_EMPTY_JSON_BODY) before the route handler runs.
    const t = await token("ctp-user");
    const created = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: { ...auth(t), "content-type": "application/json" },
      payload: { name: "Disposable", baseCurrency: "IDR", portfolioType: "standard" },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;

    const del = await app.inject({
      method: "DELETE",
      url: `/portfolios/${id}`,
      headers: { ...auth(t), "content-type": "application/json" },
    });
    expect(del.statusCode).toBe(204);
  });
});
