import * as marketData from "../../src/services/market-data.js";
import { callCounts } from "../../src/services/market-data/call-tracker.js";
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { instruments } from "@portfolio/db";
import {
  app,
  token,
  adminToken,
  auth,
  mintReadPat,
  setupApiApp,
  teardownApiApp,
} from "./api-fixture.js";

describe("auth + portfolios + transactions", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  beforeAll(async () => {
    await setupApiApp();
  });

  afterAll(async () => {
    await teardownApiApp();
  });

  it("finds-or-creates and searches instruments", async () => {
    const t = await token("user-a");

    // First POST creates; a second with the same (market, symbol) returns the same row.
    const create = await app.inject({
      method: "POST",
      url: "/instruments",
      headers: auth(t),
      payload: {
        symbol: "TLKM",
        market: "IDX",
        assetClass: "equity",
        currency: "idr",
        name: "Telkom Indonesia",
      },
    });
    expect(create.statusCode).toBe(201);
    const tlkm = create.json();
    expect(tlkm.symbol).toBe("TLKM");
    expect(tlkm.currency).toBe("IDR"); // normalised

    const again = await app.inject({
      method: "POST",
      url: "/instruments",
      headers: auth(t),
      payload: {
        symbol: "TLKM",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Telkom (dup)",
      },
    });
    expect(again.json().id).toBe(tlkm.id); // same instrument, not a duplicate

    // Search matches symbol or name, case-insensitively.
    const search = await app.inject({
      method: "GET",
      url: "/instruments?q=telkom",
      headers: auth(t),
    });
    expect(search.statusCode).toBe(200);
    expect(search.json().some((i: { id: string }) => i.id === tlkm.id)).toBe(true);
  });

  it("orders listings with the same symbol by market, including across pages", async () => {
    const headers = auth(await token("user-a"));
    const symbol = "000PICKERTIE";
    await app.db.insert(instruments).values(
      ["XETRA", "FRA"].map((market) => ({
        symbol,
        market,
        assetClass: "equity" as const,
        currency: "EUR",
        name: "Picker test",
      })),
    );
    const expected = [
      { symbol, market: "FRA" },
      { symbol, market: "XETRA" },
    ];

    const list = await app.inject({ method: "GET", url: `/instruments?q=${symbol}`, headers });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject(expected);

    for (const filter of [`&q=${symbol}`, ""]) {
      for (const [index, listing] of expected.entries()) {
        const page = await app.inject({
          method: "GET",
          url: `/instruments?page=${index + 1}&pageSize=1${filter}`,
          headers,
        });
        expect(page.statusCode).toBe(200);
        expect(page.json().rows).toMatchObject([listing]);
      }
    }
  });

  it("lists the configured gold buyback sources", async () => {
    const t = await token("user-a");
    const res = await app.inject({
      method: "GET",
      url: "/instruments/gold-sources",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    // Antam, Galeri24 and UBS are always configured; with no DB override all appear as gold sources.
    expect(res.json()).toContainEqual({ market: "ANTAM", label: "Antam buyback" });
    expect(res.json()).toContainEqual({ market: "GALERI24", label: "Galeri24 buyback" });
    expect(res.json()).toContainEqual({ market: "UBS", label: "UBS buyback (via Galeri24)" });
  });

  it("looks up instrument metadata from market data (auto-discovery)", async () => {
    const t = await token("user-a");

    // Tests use the FixtureProvider, whose catalogue stands in for the live providers.
    const byTicker = await app.inject({
      method: "GET",
      url: "/instruments/lookup?q=BBCA",
      headers: auth(t),
    });
    expect(byTicker.statusCode).toBe(200);
    expect(byTicker.json()).toContainEqual(
      expect.objectContaining({
        symbol: "BBCA",
        name: "Bank Central Asia Tbk",
        assetClass: "equity",
        currency: "IDR",
        market: "IDX",
      }),
    );

    // An ISIN routes through resolveISIN.
    const byIsin = await app.inject({
      method: "GET",
      url: "/instruments/lookup?q=ID1000109507",
      headers: auth(t),
    });
    expect(byIsin.json()[0]).toMatchObject({ symbol: "BBCA", isin: "ID1000109507" });

    // A no-match still returns 200 + [].
    const miss = await app.inject({
      method: "GET",
      url: "/instruments/lookup?q=ZZZZZ",
      headers: auth(t),
    });
    expect(miss.statusCode).toBe(200);
    expect(miss.json()).toEqual([]);

    // A blank query is rejected by validation.
    const blank = await app.inject({
      method: "GET",
      url: "/instruments/lookup?q=",
      headers: auth(t),
    });
    expect(blank.statusCode).toBe(400);
  });

  it("looks up stored instruments only with a read-scoped PAT", async () => {
    const session = await token("lookup-reader");
    const headers = auth(await mintReadPat(session));
    const url = "/instruments/lookup?q=BBCA";
    const getMarketData = vi.spyOn(marketData, "getMarketData");
    callCounts.clear();

    const miss = await app.inject({ url, headers });
    expect(miss.statusCode).toBe(200);
    expect(miss.json()).toEqual([]);

    const stored = {
      symbol: "BBCA",
      name: "Stored Bank Central Asia",
      market: "IDX",
      assetClass: "equity" as const,
      currency: "IDR",
      isin: "ID1000109507",
      wkn: "TEST01",
    };
    await app.db.insert(instruments).values(stored);
    for (const q of ["BBCA", "stored bank", "id1000109507", "test01"]) {
      const hit = await app.inject({
        url: `/instruments/lookup?q=${encodeURIComponent(q)}`,
        headers,
      });
      expect(hit.statusCode).toBe(200);
      expect(hit.json()).toEqual([{ ...stored, source: "stored" }]);
    }
    expect(getMarketData).not.toHaveBeenCalled();
    expect(callCounts.size).toBe(0);

    const live = await app.inject({ url, headers: auth(session) });
    expect(live.statusCode).toBe(200);
    expect(live.json()).toContainEqual(
      expect.objectContaining({ symbol: "BBCA", name: "Bank Central Asia Tbk", source: "fixture" }),
    );
    expect(getMarketData).toHaveBeenCalledOnce();
  });

  it("patches an instrument's ISIN and WKN (admin only)", async () => {
    const t = await token("user-a");
    const admin = await adminToken("instrument-admin");
    const create = await app.inject({
      method: "POST",
      url: "/instruments",
      headers: auth(t),
      payload: {
        symbol: "SIE",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Siemens AG",
      },
    });
    const inst = create.json();

    // A non-admin (even the instrument's own creator) is rejected.
    const forbidden = await app.inject({
      method: "PATCH",
      url: `/instruments/${inst.id}`,
      headers: auth(t),
      payload: { isin: "DE0007236101", wkn: "723610" },
    });
    expect(forbidden.statusCode).toBe(403);

    const patch = await app.inject({
      method: "PATCH",
      url: `/instruments/${inst.id}`,
      headers: auth(admin),
      payload: { isin: "DE0007236101", wkn: "723610" },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({ id: inst.id, isin: "DE0007236101", wkn: "723610" });
  });

  it("patches an instrument's market (corrects a mis-mapped import)", async () => {
    const t = await token("user-a");
    const admin = await adminToken("instrument-admin");
    const create = await app.inject({
      method: "POST",
      url: "/instruments",
      headers: auth(t),
      payload: {
        symbol: "AMZN",
        market: "PE",
        assetClass: "equity",
        currency: "USD",
        name: "Amazon",
      },
    });
    const inst = create.json();

    const patch = await app.inject({
      method: "PATCH",
      url: `/instruments/${inst.id}`,
      headers: auth(admin),
      payload: { market: "US" },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({ id: inst.id, market: "US" });
  });

  it("returns 409 when patching an instrument with an ISIN already owned by another row", async () => {
    const t = await token("user-a");
    const admin = await adminToken("instrument-admin");
    const isin = "DE000SAP0011";
    await app.inject({
      method: "POST",
      url: "/instruments",
      headers: auth(t),
      payload: {
        symbol: "SAP",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "SAP SE",
        isin,
      },
    });
    const row2 = await app.inject({
      method: "POST",
      url: "/instruments",
      headers: auth(t),
      payload: {
        symbol: "SAP2",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "SAP Clone",
      },
    });
    const conflict = await app.inject({
      method: "PATCH",
      url: `/instruments/${row2.json().id}`,
      headers: auth(admin),
      payload: { isin },
    });
    expect(conflict.statusCode).toBe(409);
  });
});
