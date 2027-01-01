import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { instruments, portfolioIntradaySnapshots, transactions } from "@portfolio/db";
import { app, publicJwk, token, auth, setupApiApp, teardownApiApp } from "./api-fixture.js";
import { RECOMPUTE_QUEUE } from "../../src/services/scheduler/config.js";
import { setActiveBoss } from "../../src/services/scheduler/enqueue.js";

describe("auth + portfolios + transactions", () => {
  afterEach(() => {
    vi.useRealTimers();
    setActiveBoss(null);
  });

  beforeAll(async () => {
    await setupApiApp();
  });

  afterAll(async () => {
    await teardownApiApp();
  });

  it("rejects unauthenticated and invalid tokens", async () => {
    expect((await app.inject({ method: "GET", url: "/me" })).statusCode).toBe(401);
    const bad = await app.inject({ method: "GET", url: "/me", headers: auth("not-a-jwt") });
    expect(bad.statusCode).toBe(401);
    expect(publicJwk.kty).toBe("EC");
  });

  it("creates the user on first authenticated request", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/me",
      headers: auth(await token("user-a")),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ authSub: "user-a", email: "user-a@example.com" });
  });

  it("updates the user's editable profile via PATCH /me", async () => {
    // A dedicated user so the currency change can't perturb other users' valuations.
    const t = await token("profile-user");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) }); // upsert

    const res = await app.inject({
      method: "PATCH",
      url: "/me",
      headers: auth(t),
      payload: { name: "Björn", displayCurrency: "usd" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: "Björn",
      displayCurrency: "USD", // normalised
    });

    // The change persists on the next read.
    const me = await app.inject({ method: "GET", url: "/me", headers: auth(t) });
    expect(me.json()).toMatchObject({ name: "Björn", displayCurrency: "USD" });

    // An invalid currency is rejected.
    const bad = await app.inject({
      method: "PATCH",
      url: "/me",
      headers: auth(t),
      payload: { displayCurrency: "RUPIAH" },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe("validation_error");
  });

  it("creates and lists portfolios for the owner", async () => {
    const t = await token("user-a");
    const created = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "Stockbit", baseCurrency: "idr", brokerage: "Stockbit" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().baseCurrency).toBe("IDR"); // normalised
    expect(created.json().brokerage).toBe("Stockbit");

    const list = await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(1);

    // Brokerage defaults to null when omitted.
    const created2 = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(await token("brokerless-user")),
      payload: { name: "No broker", baseCurrency: "idr" },
    });
    expect(created2.json().brokerage).toBeNull();
  });

  it("GET /portfolios reports transactionCount and sourceCounts per portfolio", async () => {
    const t = await token("count-user");
    const otherToken = await token("other-count-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Counted", baseCurrency: "idr" },
      })
    ).json().id;
    const otherPortfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(otherToken),
        payload: { name: "Other", baseCurrency: "idr" },
      })
    ).json().id;

    // A fresh portfolio has no transactions and zeroed sourceCounts.
    const before = await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) });
    expect(before.json()[0]).toMatchObject({
      id: portfolioId,
      transactionCount: 0,
      sourceCounts: { screenshot: 0, csv: 0, manual: 0, pytr: 0, pdf: 0, ibkr: 0 },
    });

    const [bbri] = await app.db
      .insert(instruments)
      .values({ symbol: "BBRI", market: "IDX", assetClass: "equity", currency: "IDR", name: "BRI" })
      .returning();
    for (let i = 0; i < 2; i++) {
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "buy",
          instrumentId: bbri.id,
          quantity: "10",
          price: "5000",
          currency: "IDR",
          executedAt: "2026-02-10T03:00:00.000Z",
        },
      });
    }
    // Insert import-sourced rows directly and a row for another user to verify scoping.
    await app.db.insert(transactions).values([
      {
        portfolioId,
        instrumentId: bbri.id,
        type: "buy",
        quantity: "5",
        price: "5000",
        currency: "IDR",
        executedAt: new Date("2026-02-11T03:00:00.000Z"),
        source: "csv",
      },
      {
        portfolioId,
        instrumentId: bbri.id,
        type: "dividend",
        quantity: "0",
        price: "1000",
        currency: "IDR",
        executedAt: new Date("2026-02-12T03:00:00.000Z"),
        source: "pdf",
      },
      {
        portfolioId,
        instrumentId: bbri.id,
        type: "buy",
        quantity: "1",
        price: "5000",
        currency: "IDR",
        executedAt: new Date("2026-02-12T04:00:00.000Z"),
        source: "pytr",
      },
      {
        portfolioId,
        instrumentId: bbri.id,
        type: "buy",
        quantity: "1",
        price: "5000",
        currency: "IDR",
        executedAt: new Date("2026-02-12T05:00:00.000Z"),
        source: "ibkr",
      },
      {
        portfolioId: otherPortfolioId,
        instrumentId: bbri.id,
        type: "buy",
        quantity: "1",
        price: "5000",
        currency: "IDR",
        executedAt: new Date("2026-02-12T03:00:00.000Z"),
        source: "screenshot",
      },
    ]);

    const after = await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) });
    expect(after.json()[0]).toMatchObject({
      id: portfolioId,
      transactionCount: 6,
      sourceCounts: { screenshot: 0, csv: 1, manual: 2, pytr: 1, pdf: 1, ibkr: 1 },
    });
  });

  it("GET /portfolios/values returns id+netWorth for each portfolio", async () => {
    const t = await token("values-user");
    const p1Id = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Main", baseCurrency: "idr" },
      })
    ).json().id;
    const p2Id = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Euro", baseCurrency: "eur" },
      })
    ).json().id;

    const res = await app.inject({ method: "GET", url: "/portfolios/values", headers: auth(t) });
    expect(res.statusCode).toBe(200);
    const values: { id: string; netWorth: string }[] = res.json();
    expect(values).toHaveLength(2);
    const ids = values.map((v) => v.id).sort();
    expect(ids).toEqual([p1Id, p2Id].sort());
    // Empty portfolios have zero net worth.
    for (const v of values) {
      expect(v).toHaveProperty("netWorth");
      expect(typeof v.netWorth).toBe("string");
    }
  });

  it("sets and clears the brokerage via PATCH", async () => {
    const t = await token("broker-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Euro", baseCurrency: "eur", brokerage: "Trade Republic" },
      })
    ).json().id;

    const updated = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { brokerage: "DKB" },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ name: "Euro", brokerage: "DKB" });

    // Explicit null clears it; other fields are untouched.
    const cleared = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { brokerage: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({ name: "Euro", brokerage: null });
  });

  it("links a portfolio to an account holder and derives its name via the holder", async () => {
    const t = await token("holder-user");
    const emma = (
      await app.inject({
        method: "POST",
        url: "/account-holders",
        headers: auth(t),
        payload: { name: "Emma", type: "child", birthYear: 2017 },
      })
    ).json();
    const luca = (
      await app.inject({
        method: "POST",
        url: "/account-holders",
        headers: auth(t),
        payload: { name: "Luca", type: "child" },
      })
    ).json();

    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Kids", baseCurrency: "idr", accountHolderId: emma.id },
      })
    ).json().id;

    // The holder's name + birth year + child type surface as derived read fields.
    const created = await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) });
    expect(created.json()[0]).toMatchObject({
      accountHolderId: emma.id,
      accountHolder: "Emma",
      birthYear: 2017,
      portfolioType: "child",
    });

    // Re-link to another holder.
    const updated = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { accountHolderId: luca.id },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ accountHolderId: luca.id, accountHolder: "Luca" });

    // Explicit null unassigns it → derives back to standard with no name/birth year.
    const cleared = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { accountHolderId: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({
      name: "Kids",
      accountHolderId: null,
      accountHolder: null,
      birthYear: null,
      portfolioType: "standard",
    });
  });

  it("rejects linking a portfolio to another user's account holder", async () => {
    const owner = await token("holder-owner");
    const intruder = await token("holder-intruder");
    const holder = (
      await app.inject({
        method: "POST",
        url: "/account-holders",
        headers: auth(owner),
        payload: { name: "Mine", type: "self" },
      })
    ).json();

    const res = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(intruder),
      payload: { name: "Sneaky", baseCurrency: "idr", accountHolderId: holder.id },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("account_holder_not_found");
  });

  it("sets and clears the account number via PATCH", async () => {
    const t = await token("acct-num-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: {
          name: "Stockbit",
          baseCurrency: "IDR",
          accountNumber: "SID12345678",
          iban: "DE78120300001066505387",
        },
      })
    ).json().id;

    // accountNumber and iban persisted on create.
    const created = await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) });
    expect(created.json()[0].accountNumber).toBe("SID12345678");
    expect(created.json()[0].iban).toBe("DE78120300001066505387");

    // PATCH updates both.
    const updated = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { accountNumber: "SID99999999", iban: "DE00000000000000000000" },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      accountNumber: "SID99999999",
      iban: "DE00000000000000000000",
    });

    // Explicit null clears both.
    const cleared = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { accountNumber: null, iban: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({ accountNumber: null, iban: null });
  });

  it("stores, returns, clears and bounds the cash interest rate", async () => {
    const t = await token("user-cash-rate");
    const created = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "Savings", cashInterestRatePct: "1.75" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().cashInterestRatePct).toBe("1.75");
    const url = `/portfolios/${created.json().id}`;
    const patch = (cashInterestRatePct: string | null) =>
      app.inject({ method: "PATCH", url, headers: auth(t), payload: { cashInterestRatePct } });
    const stored = async () =>
      (await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) })).json()[0]
        .cashInterestRatePct;

    expect((await patch("2.5")).statusCode).toBe(200);
    expect(await stored()).toBe("2.5");

    for (const invalid of ["-1", "101", "abc"]) {
      expect((await patch(invalid)).statusCode).toBe(400);
    }
    expect(await stored()).toBe("2.5");

    for (const bound of ["0", "100"]) {
      expect((await patch(bound)).statusCode).toBe(200);
    }

    expect((await patch(null)).statusCode).toBe(200);
    expect(await stored()).toBeNull();
  });

  it("persists, updates and clears the portfolio country", async () => {
    const t = await token("country-user");
    const created = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "Bank Jago", baseCurrency: "USD", country: "id" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().country).toBe("ID");
    const portfolioId = created.json().id;

    // Persisted, and listed with the rest of the portfolio.
    const list = await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) });
    expect(list.json()[0].country).toBe("ID");

    // Omitted on create → unset.
    const unset = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "No country" },
    });
    expect(unset.json().country).toBeNull();

    const updated = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { country: "DE" },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().country).toBe("DE");

    const cleared = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { country: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().country).toBeNull();
  });

  it("rejects a country that isn't an ISO 3166-1 alpha-2 code", async () => {
    const t = await token("country-invalid-user");
    for (const country of ["IDN", "XX", "Indonesia"]) {
      const res = await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Bad", country },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe("validation_error");
    }
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Good", country: "ID" },
      })
    ).json().id;
    const res = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { country: "ZZ" },
    });
    expect(res.statusCode).toBe(400);
    // The stored country is untouched by a rejected update.
    const list = await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) });
    expect(list.json()[0].country).toBe("ID");
  });

  it("enqueues a recompute from the first transaction only when cashCounted changes", async () => {
    const t = await token("boundary-flip-user");
    const otherToken = await token("boundary-flip-other");
    await app.inject({ method: "GET", url: "/me", headers: auth(otherToken) });
    const create = async (name: string, cashCounted: boolean) =>
      (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t),
          payload: { name, baseCurrency: "IDR", cashCounted },
        })
      ).json().id as string;
    const portfolioId = await create("Boundary flip", true);
    const emptyId = await create("No transactions", true);

    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "FLIP1",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Flip Test",
      })
      .returning();
    await app.db.insert(transactions).values([
      {
        portfolioId,
        instrumentId: inst.id,
        type: "buy",
        quantity: "1",
        price: "100",
        currency: "IDR",
        executedAt: new Date("2026-03-02T03:00:00.000Z"),
      },
      {
        portfolioId,
        instrumentId: inst.id,
        type: "buy",
        quantity: "1",
        price: "100",
        currency: "IDR",
        executedAt: new Date("2026-03-10T03:00:00.000Z"),
      },
    ]);

    const sent: { name: string; data: unknown }[] = [];
    setActiveBoss({
      send: async (name: string, data: unknown) => {
        sent.push({ name, data });
        return "job-id";
      },
    } as unknown as Parameters<typeof setActiveBoss>[0]);
    const patch = (payload: Record<string, unknown>, headers = auth(t), id = portfolioId) =>
      app.inject({ method: "PATCH", url: `/portfolios/${id}`, headers, payload });

    // A rename leaves the boundary untouched: nothing is enqueued.
    const renamed = await patch({ name: "Renamed" });
    expect(renamed.statusCode).toBe(200);
    expect(sent).toHaveLength(0);

    // Sending the value it already has is not a change either.
    const unchanged = await patch({ cashCounted: true });
    expect(unchanged.statusCode).toBe(200);
    expect(sent).toHaveLength(0);

    // Another user cannot flip it, and the 404 path enqueues nothing.
    const cross = await patch({ cashCounted: false }, auth(otherToken));
    expect(cross.statusCode).toBe(404);
    expect(sent).toHaveLength(0);

    // A real flip enqueues one recompute from the earliest transaction day.
    const flipped = await patch({ cashCounted: false });
    expect(flipped.statusCode).toBe(200);
    expect(sent).toEqual([
      { name: RECOMPUTE_QUEUE, data: { portfolioId, fromDate: "2026-03-02" } },
    ]);

    // A depot without transactions has no day to rebuild from: enqueues nothing.
    const emptyFlip = await patch({ cashCounted: false }, auth(t), emptyId);
    expect(emptyFlip.statusCode).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("deletes the depot's intraday snapshots on a cash-boundary flip and leaves them on a rename", async () => {
    const t = await token("boundary-intraday-user");
    const create = async (name: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t),
          payload: { name, baseCurrency: "IDR", cashCounted: true },
        })
      ).json().id as string;
    const flippedId = await create("Flipped");
    const renamedId = await create("Renamed");
    const capturedAt = new Date("2026-03-02T10:00:00.000Z");
    await app.db.insert(portfolioIntradaySnapshots).values([
      { portfolioId: flippedId, capturedAt, netWorth: "1000", marketValue: "0", currency: "IDR" },
      { portfolioId: renamedId, capturedAt, netWorth: "1000", marketValue: "0", currency: "IDR" },
    ]);
    const intradayCount = async (portfolioId: string) =>
      (
        await app.db
          .select()
          .from(portfolioIntradaySnapshots)
          .where(eq(portfolioIntradaySnapshots.portfolioId, portfolioId))
      ).length;
    setActiveBoss({
      send: async () => "job-id",
    } as unknown as Parameters<typeof setActiveBoss>[0]);

    const renamed = await app.inject({
      method: "PATCH",
      url: `/portfolios/${renamedId}`,
      headers: auth(t),
      payload: { name: "Still there" },
    });
    expect(renamed.statusCode).toBe(200);
    expect(await intradayCount(renamedId)).toBe(1);

    const flipped = await app.inject({
      method: "PATCH",
      url: `/portfolios/${flippedId}`,
      headers: auth(t),
      payload: { cashCounted: false },
    });
    expect(flipped.statusCode).toBe(200);
    expect(await intradayCount(flippedId)).toBe(0);
    // Another depot's rows are untouched.
    expect(await intradayCount(renamedId)).toBe(1);
  });

  it("validates portfolio input", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(await token("user-a")),
      payload: { name: "" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("validation_error");
  });

  it("renames and deletes a portfolio (owner only, cascades transactions)", async () => {
    const t = await token("rename-user");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) }); // upsert
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Temp", baseCurrency: "idr" },
      })
    ).json().id as string;

    // A non-owner can neither rename nor delete it.
    const tB = await token("rename-other");
    await app.inject({ method: "GET", url: "/me", headers: auth(tB) });
    const crossPatch = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(tB),
      payload: { name: "Hijack" },
    });
    expect(crossPatch.statusCode).toBe(404);
    const crossDelete = await app.inject({
      method: "DELETE",
      url: `/portfolios/${portfolioId}`,
      headers: auth(tB),
    });
    expect(crossDelete.statusCode).toBe(404);

    // The owner renames it.
    const renamed = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
      payload: { name: "Renamed" },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ id: portfolioId, name: "Renamed" });

    // Give it a transaction, then delete the portfolio — the transaction cascades.
    const [ins] = await app.db
      .insert(instruments)
      .values({
        symbol: "UNVR",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Unilever",
      })
      .returning();
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: ins.id,
        quantity: "1",
        price: "5000",
        currency: "IDR",
        executedAt: "2026-01-25T00:00:00.000Z",
      },
    });

    const del = await app.inject({
      method: "DELETE",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
    });
    expect(del.statusCode).toBe(204);

    // The portfolio is gone, and its transactions went with it (404 on read).
    expect(
      (await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) })).json(),
    ).toHaveLength(0);
    const txAfter = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?all=1`,
      headers: auth(t),
    });
    expect(txAfter.statusCode).toBe(404);

    // Deleting again 404s.
    const again = await app.inject({
      method: "DELETE",
      url: `/portfolios/${portfolioId}`,
      headers: auth(t),
    });
    expect(again.statusCode).toBe(404);
  });
});
