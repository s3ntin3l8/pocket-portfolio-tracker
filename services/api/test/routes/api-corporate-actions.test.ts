import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { corporateActions, instruments } from "@portfolio/db";
import { app, token, adminToken, auth, setupApiApp, teardownApiApp } from "./api-fixture.js";

describe("auth + portfolios + transactions", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeAll(async () => {
    await setupApiApp();
  });

  afterAll(async () => {
    await teardownApiApp();
  });

  it("applies a corporate action (2:1 split) to derived holdings", async () => {
    const t = await token("ca-user");
    const admin = await adminToken("ca-admin");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Splits", baseCurrency: "IDR" },
      })
    ).json().id;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "SPLT",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Splitco",
      })
      .returning();
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: inst.id,
        quantity: "100",
        price: "1000",
        currency: "IDR",
        executedAt: "2026-01-05T00:00:00.000Z",
      },
    });

    // A non-admin cannot record a corporate action, even for their own holding.
    const forbidden = await app.inject({
      method: "POST",
      url: "/corporate-actions",
      headers: auth(t),
      payload: { instrumentId: inst.id, type: "split", ratio: "2", exDate: "2026-02-01" },
    });
    expect(forbidden.statusCode).toBe(403);

    // 2:1 split with an ex-date after the purchase.
    const ca = await app.inject({
      method: "POST",
      url: "/corporate-actions",
      headers: auth(admin),
      payload: { instrumentId: inst.id, type: "split", ratio: "2", exDate: "2026-02-01" },
    });
    expect(ca.statusCode).toBe(201);

    const holdings = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    const held = holdings
      .json()
      .holdings.find((h: { instrumentId: string }) => h.instrumentId === inst.id);
    expect(held.quantity).toBe("200"); // 100 shares → 200 after the split
    expect(held.costBasis).toBe("100000"); // basis unchanged

    // The action is listed for the instrument.
    const list = await app.inject({
      method: "GET",
      url: `/instruments/${inst.id}/corporate-actions`,
      headers: auth(t),
    });
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0].type).toBe("split");
  });

  it("rejects a duplicate corporate action (same instrument/type/ex-date) with 409", async () => {
    const admin = await adminToken("ca-dup-admin");
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "DUPCA",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Dupco",
      })
      .returning();
    const payload = { instrumentId: inst.id, type: "split", ratio: "2", exDate: "2026-02-01" };
    const first = await app.inject({
      method: "POST",
      url: "/corporate-actions",
      headers: auth(admin),
      payload,
    });
    expect(first.statusCode).toBe(201);
    const dup = await app.inject({
      method: "POST",
      url: "/corporate-actions",
      headers: auth(admin),
      payload,
    });
    expect(dup.statusCode).toBe(409);
    // The DB constraint itself also refuses a duplicate global row (NULLS NOT DISTINCT).
    await expect(
      app.db.insert(corporateActions).values({
        instrumentId: inst.id,
        type: "split",
        ratio: "3",
        exDate: "2026-02-01",
      }),
    ).rejects.toThrow();
  });

  it("PATCH onto another corporate action's identity answers 409 corporate_action_exists", async () => {
    const admin = await adminToken("ca-patch-dup-admin");
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "PATCHDUPCA",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Patch Dupco",
      })
      .returning();
    const first = await app.inject({
      method: "POST",
      url: "/corporate-actions",
      headers: auth(admin),
      payload: { instrumentId: inst.id, type: "split", ratio: "2", exDate: "2026-02-01" },
    });
    expect(first.statusCode).toBe(201);
    const second = await app.inject({
      method: "POST",
      url: "/corporate-actions",
      headers: auth(admin),
      payload: { instrumentId: inst.id, type: "split", ratio: "3", exDate: "2026-03-01" },
    });
    expect(second.statusCode).toBe(201);

    const patch = await app.inject({
      method: "PATCH",
      url: `/corporate-actions/${second.json().id}`,
      headers: auth(admin),
      payload: { exDate: "2026-02-01" },
    });
    expect(patch.statusCode).toBe(409);
    expect(patch.json()).toEqual({ error: "corporate_action_exists" });
  });

  it("edits and deletes a corporate action, recomputing holdings", async () => {
    const t = await token("ca-edit-user");
    const admin = await adminToken("ca-edit-admin");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Edits", baseCurrency: "IDR" },
      })
    ).json().id;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "EDIT",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Editco",
      })
      .returning();
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: inst.id,
        quantity: "100",
        price: "1000",
        currency: "IDR",
        executedAt: "2026-01-05T00:00:00.000Z",
      },
    });
    const ca = (
      await app.inject({
        method: "POST",
        url: "/corporate-actions",
        headers: auth(admin),
        payload: { instrumentId: inst.id, type: "split", ratio: "2", exDate: "2026-02-01" },
      })
    ).json();

    // A non-admin can neither edit nor delete it.
    const forbiddenPatch = await app.inject({
      method: "PATCH",
      url: `/corporate-actions/${ca.id}`,
      headers: auth(t),
      payload: { ratio: "3" },
    });
    expect(forbiddenPatch.statusCode).toBe(403);
    const forbiddenDelete = await app.inject({
      method: "DELETE",
      url: `/corporate-actions/${ca.id}`,
      headers: auth(t),
    });
    expect(forbiddenDelete.statusCode).toBe(403);

    // PATCH the ratio 2:1 → 3:1; holdings recompute to 300 shares.
    const patched = await app.inject({
      method: "PATCH",
      url: `/corporate-actions/${ca.id}`,
      headers: auth(admin),
      payload: { ratio: "3" },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().ratio).toBe("3");
    const afterEdit = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    expect(
      afterEdit.json().holdings.find((h: { instrumentId: string }) => h.instrumentId === inst.id)
        .quantity,
    ).toBe("300");

    // DELETE removes it; holdings fall back to the raw 100 shares.
    const del = await app.inject({
      method: "DELETE",
      url: `/corporate-actions/${ca.id}`,
      headers: auth(admin),
    });
    expect(del.statusCode).toBe(204);
    const afterDelete = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    expect(
      afterDelete.json().holdings.find((h: { instrumentId: string }) => h.instrumentId === inst.id)
        .quantity,
    ).toBe("100");

    // Unknown ids 404 (for an admin — a non-admin would 403 before reaching that check).
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/corporate-actions/${ca.id}`,
          headers: auth(admin),
          payload: { ratio: "5" },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/corporate-actions/${ca.id}`,
          headers: auth(admin),
        })
      ).statusCode,
    ).toBe(404);
  });

  it("rejects unrecognised ?type= values on the corporate-actions list with 400", async () => {
    const t = await token("ca-filter-user");
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "FILT",
        market: "JKSE",
        assetClass: "equity",
        currency: "IDR",
        name: "Filterco",
      })
      .returning();

    const bogus = await app.inject({
      method: "GET",
      url: `/instruments/${inst.id}/corporate-actions?type=bogus`,
      headers: auth(t),
    });
    expect(bogus.statusCode).toBe(400);
    expect(bogus.json().error).toBe("invalid_type");
    expect(bogus.json().allowed).toEqual(["split", "bonus", "rights", "merger"]);
  });

  it("filters corporate-actions list by type", async () => {
    const t = await token("ca-filter2-user");
    const admin = await adminToken("ca-filter2-admin");
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "FILT2",
        market: "JKSE",
        assetClass: "equity",
        currency: "IDR",
        name: "Filterco2",
      })
      .returning();
    const [target] = await app.db
      .insert(instruments)
      .values({
        symbol: "TGT2",
        market: "JKSE",
        assetClass: "equity",
        currency: "IDR",
        name: "Target2",
      })
      .returning();
    // One split + one merger-type CA against the same instrument.
    await app.inject({
      method: "POST",
      url: "/corporate-actions",
      headers: auth(admin),
      payload: { instrumentId: inst.id, type: "split", ratio: "2", exDate: "2026-02-01" },
    });
    await app.inject({
      method: "POST",
      url: "/corporate-actions",
      headers: auth(admin),
      payload: {
        instrumentId: inst.id,
        type: "merger",
        ratio: "1",
        ratioTo: "1",
        exDate: "2026-03-01",
        targetInstrumentId: target.id,
      },
    });

    // No filter → both rows.
    const all = await app.inject({
      method: "GET",
      url: `/instruments/${inst.id}/corporate-actions`,
      headers: auth(t),
    });
    expect(all.json()).toHaveLength(2);

    // ?type=split → only the split row.
    const splits = await app.inject({
      method: "GET",
      url: `/instruments/${inst.id}/corporate-actions?type=split`,
      headers: auth(t),
    });
    expect(splits.json()).toHaveLength(1);
    expect(splits.json()[0].type).toBe("split");

    // ?type=merger → only the merger row.
    const mergers = await app.inject({
      method: "GET",
      url: `/instruments/${inst.id}/corporate-actions?type=merger`,
      headers: auth(t),
    });
    expect(mergers.json()).toHaveLength(1);
    expect(mergers.json()[0].type).toBe("merger");
  });

  it("lists a depot-scoped merger row only to the depot's owner", async () => {
    const owner = await token("ca-scope-owner");
    const other = await token("ca-scope-other");
    const admin = await adminToken("ca-scope-admin");
    await app.inject({ method: "GET", url: "/me", headers: auth(other) });
    const [from, to] = await app.db
      .insert(instruments)
      .values(
        ["SCPX", "SCPY"].map((symbol) => ({
          symbol,
          market: "XETRA",
          assetClass: "equity" as const,
          currency: "IDR",
          name: symbol,
        })),
      )
      .returning();
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(owner),
        payload: { name: "Scoped", baseCurrency: "IDR" },
      })
    ).json().id as string;
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(owner),
      payload: {
        type: "buy",
        instrumentId: from!.id,
        quantity: "10",
        price: "1000",
        currency: "IDR",
        executedAt: "2026-01-05T00:00:00.000Z",
      },
    });
    const split = await app.inject({
      method: "POST",
      url: "/corporate-actions",
      headers: auth(admin),
      payload: { instrumentId: from!.id, type: "split", ratio: "2", exDate: "2026-02-01" },
    });
    expect(split.statusCode).toBe(201);
    const merger = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/mergers`,
      headers: auth(owner),
      payload: {
        fromInstrumentId: from!.id,
        toInstrumentId: to!.id,
        outQty: "20",
        inQty: "5",
        executedAt: "2026-03-01T00:00:00.000Z",
        taxable: true,
        marketValue: "15000",
      },
    });
    expect(merger.statusCode).toBe(201);

    const list = async (t: string, query = "") =>
      (
        await app.inject({
          method: "GET",
          url: `/instruments/${from!.id}/corporate-actions${query}`,
          headers: auth(t),
        })
      )
        .json()
        .map((r: { type: string }) => r.type)
        .sort();
    expect(await list(other)).toEqual(["split"]);
    expect(await list(other, "?type=merger")).toEqual([]);
    expect(await list(owner)).toEqual(["merger", "split"]);
    expect(await list(owner, "?type=merger")).toEqual(["merger"]);
  });
});
