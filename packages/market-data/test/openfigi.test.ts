import { describe, it, expect } from "vitest";
import { OpenFigiProvider, assetClassFromType } from "../src/index.js";
import { bbca, mockFetch } from "./helpers.js";

describe("OpenFigiProvider", () => {
  it("does not quote (discovery-only)", async () => {
    const p = new OpenFigiProvider({ fetch: mockFetch(() => ({ body: [] })) });
    expect(p.supports("equity", "IDX")).toBe(false);
    expect(await p.getQuote(bbca)).toBeNull();
  });

  it("resolves an ISIN, prefers a record with a ticker, and sends the api key", async () => {
    let apiKey: string | undefined;
    let body: unknown;
    const p = new OpenFigiProvider({
      apiKey: "figi-key",
      fetch: mockFetch((_url, init) => {
        apiKey = (init?.headers as Record<string, string>)["X-OPENFIGI-APIKEY"];
        body = JSON.parse(init?.body as string);
        return {
          body: [
            {
              data: [
                { exchCode: "US", securityType: "Common Stock" }, // no ticker
                { ticker: "AAPL", name: "APPLE INC", exchCode: "US", securityType: "Common Stock" },
              ],
            },
          ],
        };
      }),
    });
    const resolved = await p.resolveISIN("US0378331005");
    expect(resolved).toMatchObject({ symbol: "AAPL", exchange: "US", name: "APPLE INC" });
    expect(apiKey).toBe("figi-key");
    expect(body).toEqual([{ idType: "ID_ISIN", idValue: "US0378331005" }]);
  });

  it("prefers the composite US listing's ticker when foreign venues are returned first", async () => {
    // OpenFIGI returns Verizon (US92343V1044) German-venue-first, where it trades as "BAC";
    // the resolver must skip past those to the US line carrying the canonical "VZ".
    const p = new OpenFigiProvider({
      fetch: mockFetch(() => ({
        body: [
          {
            data: [
              { ticker: "BAC", name: "VERIZON COMMUNICATIONS INC", exchCode: "GR" },
              { ticker: "BAC", name: "VERIZON COMMUNICATIONS INC", exchCode: "GF" },
              { ticker: "VZ", name: "VERIZON COMMUNICATIONS INC", exchCode: "US" },
            ],
          },
        ],
      })),
    });
    const resolved = await p.resolveISIN("US92343V1044");
    expect(resolved).toMatchObject({ symbol: "VZ", exchange: "US" });
  });

  it("prefers the Xetra listing for a non-US ISIN even when a US record appears first", async () => {
    // Regression: IE00B5BMR087 (iShares Core S&P 500 UCITS ETF, Xetra SXR8) was resolved
    // to CSSPX/US because OpenFIGI returned a US cross-listing line first. The resolver
    // must prefer the GR (Xetra) record for a non-US (IE) ISIN.
    const p = new OpenFigiProvider({
      fetch: mockFetch(() => ({
        body: [
          {
            data: [
              { ticker: "CSSPX", name: "ISHARES CORE S&P500 ETF", exchCode: "US" },
              { ticker: "SXR8", name: "ISHARES CORE S&P500 ETF", exchCode: "GR" },
            ],
          },
        ],
      })),
    });
    const resolved = await p.resolveISIN("IE00B5BMR087");
    expect(resolved).toMatchObject({ symbol: "SXR8", exchange: "GR" });
  });

  it("falls back to any EUR-venue record for a non-US ISIN when no Xetra line is present", async () => {
    // e.g. an Irish UCITS ETF listed only on Euronext Amsterdam — should not return the US line.
    const p = new OpenFigiProvider({
      fetch: mockFetch(() => ({
        body: [
          {
            data: [
              { ticker: "VCGB", name: "VANGUARD USD CORP BOND", exchCode: "US" },
              { ticker: "VCGB", name: "VANGUARD USD CORP BOND", exchCode: "AMS" },
            ],
          },
        ],
      })),
    });
    const resolved = await p.resolveISIN("IE00B4231740");
    expect(resolved).toMatchObject({ symbol: "VCGB", exchange: "AMS" });
  });

  it("returns null for malformed ISINs, empty data, and failed requests", async () => {
    const ok = new OpenFigiProvider({
      fetch: mockFetch(() => ({ body: [{ data: [] }] })),
    });
    expect(await ok.resolveISIN("not-isin")).toBeNull(); // never calls fetch
    expect(await ok.resolveISIN("US0378331005")).toBeNull(); // empty data
    const down = new OpenFigiProvider({
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await down.resolveISIN("US0378331005")).toBeNull();
  });

  it("surfaces the ETP type for a UCITS ETF so it classifies as etf, not mutual_fund", async () => {
    // OpenFIGI labels UCITS ETFs securityType "ETP" but securityType2 "Mutual Fund";
    // the resolved type must keep the ETP signal (regression for #112/#111).
    const p = new OpenFigiProvider({
      fetch: mockFetch(() => ({
        body: [
          {
            data: [
              {
                ticker: "AEMD",
                name: "AM CR MSCI EMS ETF EUR DIST",
                exchCode: "GR",
                securityType: "ETP",
                securityType2: "Mutual Fund",
                marketSector: "Equity",
              },
            ],
          },
        ],
      })),
    });
    const resolved = await p.resolveISIN("LU1737652583");
    expect(resolved?.type?.toLowerCase()).toContain("etp");
    expect(assetClassFromType(resolved?.type)).toBe("etf");
  });
});

describe("OpenFigiProvider.resolveWKN", () => {
  it("posts ID_WERTPAPIER and maps the result", async () => {
    let capturedBody: unknown;
    const provider = new OpenFigiProvider({
      fetch: mockFetch((_url, init) => {
        capturedBody = JSON.parse(init?.body as string);
        return {
          body: [
            {
              data: [
                {
                  ticker: "DPW",
                  exchCode: "GER",
                  name: "Deutsche Post AG",
                  securityType: "Common Stock",
                },
              ],
            },
          ],
        };
      }),
    });
    const result = await provider.resolveWKN("A1T8FV");
    expect(capturedBody).toEqual([{ idType: "ID_WERTPAPIER", idValue: "A1T8FV" }]);
    expect(result).toMatchObject({ symbol: "DPW", exchange: "GER", name: "Deutsche Post AG" });
  });

  it("returns null for an invalid WKN or empty response", async () => {
    const provider = new OpenFigiProvider({
      fetch: mockFetch(() => ({ body: [{ data: [] }] })),
    });
    expect(await provider.resolveWKN("NOT-WKN")).toBeNull(); // fails isWkn guard
    expect(await provider.resolveWKN("A1T8FV")).toBeNull(); // empty records
  });

  it("prefers the Xetra record for a WKN even when a US record appears first", async () => {
    // WKN is German-specific — always prefer the XETRA/EUR listing regardless of
    // record ordering; never pick a US cross-listing as the canonical venue.
    const provider = new OpenFigiProvider({
      fetch: mockFetch(() => ({
        body: [
          {
            data: [
              { ticker: "DDAIF", name: "DAIMLER AG", exchCode: "US" },
              { ticker: "MBG", name: "DAIMLER AG", exchCode: "GER" },
            ],
          },
        ],
      })),
    });
    const result = await provider.resolveWKN("710000");
    expect(result).toMatchObject({ symbol: "MBG", exchange: "GER" });
  });
});
