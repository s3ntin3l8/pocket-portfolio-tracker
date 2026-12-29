import { withTimeout } from "./http.js";
import { LookupFailures } from "./lookup-failures.js";
import { toDateKey } from "@portfolio/core";
import type {
  AssetClass,
  DividendEvent,
  InstrumentProfile,
  InstrumentRef,
  MarketDataProvider,
  ProviderUsage,
  Quote,
} from "./types.js";
import { isIsin, MarketDataError } from "./types.js";
import {
  eodhdExchangeForMarket,
  mapExchange,
  normalizeQuoteCurrency,
} from "./instrument-mapping.js";

export interface EodhdOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

interface EodhdSearchHit {
  Code?: string;
  Exchange?: string;
  Currency?: string;
  ISIN?: string;
}

/**
 * EODHD (eodhd.com) — a **keyed** provider for the EU/Xetra equities & ETFs the IDX-only
 * Twelve Data and keyless Yahoo paths can't reliably price. Quotes the real-time endpoint
 * (`/api/real-time/<code>.<exchange>`). When the instrument's symbol is an ISIN (or the
 * direct ticker misses), the search endpoint resolves the ISIN to a `<code>.<exchange>`
 * ticker, preferring the listing matching the instrument's market/currency. The resolved
 * ticker is memoised per ISIN; a failed lookup is retried after `LOOKUP_FAILURE_RETRY_MS`.
 */
export class EodhdProvider implements MarketDataProvider {
  readonly name = "eodhd";
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly doFetch: typeof fetch;
  private readonly isinTickerCache = new Map<string, string | null>();
  private readonly isinTickerFailures = new LookupFailures();
  /**
   * Resolved native trading currency per EODHD ticker (e.g. `"MWOF.XETRA"` → `"USD"`).
   * Populated from the `/search` hit's `Currency` field — either as a side-effect of
   * `resolveIsinTicker` (zero extra calls on the ISIN path) or via a dedicated `/search`
   * lookup on the direct-ticker path. Keyed by the full `<code>.<exchange>` ticker.
   */
  private readonly tickerCurrencyCache = new Map<string, string>();
  private readonly tickerCurrencyFailures = new LookupFailures();

  constructor(opts: EodhdOptions) {
    this.apiKey = opts.apiKey;
    this.baseUrl = opts.baseUrl ?? "https://eodhd.com/api";
    this.doFetch = withTimeout(opts.fetch ?? globalThis.fetch);
  }

  supports(assetClass: AssetClass, market: string): boolean {
    if (assetClass !== "equity" && assetClass !== "etf") return false;
    return eodhdExchangeForMarket(market) !== undefined;
  }

  /** Daily-cap provider: `getUsage()` (the free `/user` call) is probed by the service. */
  readonly quotaProbe = true;

  /**
   * 402 (daily limit exceeded) and 429 are quota signals, not "no data": throw so the
   * service's circuit breaker stops asking, instead of every request paying a wasted call
   * and the failure being swallowed as an empty result.
   */
  private assertNotQuota(res: Response, what: string): void {
    if (res.status === 402 || res.status === 429) {
      throw new MarketDataError(`EODHD ${what}: HTTP ${res.status}`, this.name, res.status);
    }
  }

  /** Build the `<code>.<exchange>` ticker, or null if the symbol can't be qualified. */
  private directTicker(ref: InstrumentRef): string | null {
    if (ref.symbol.includes(".")) return ref.symbol;
    if (isIsin(ref.symbol)) return null;
    const exchange = eodhdExchangeForMarket(ref.market);
    return exchange ? `${ref.symbol}.${exchange}` : null;
  }

  /** Resolve an ISIN to an EODHD ticker, preferring the market/currency match. */
  private async resolveIsinTicker(ref: InstrumentRef): Promise<string | null> {
    if (!ref.isin) return null;
    const cached = this.isinTickerCache.get(ref.isin);
    if (cached !== undefined) return cached;
    if (this.isinTickerFailures.isRecent(ref.isin)) return null;

    const res = await this.doFetch(
      `${this.baseUrl}/search/${encodeURIComponent(ref.isin)}?api_token=${this.apiKey}&fmt=json`,
    );
    this.assertNotQuota(res, "search");
    if (!res.ok) {
      this.isinTickerFailures.record(ref.isin);
      return null;
    }
    const hits = (await res.json()) as EodhdSearchHit[];
    const usable = (hits ?? []).filter((h) => h.Code && h.Exchange);
    const exchange = eodhdExchangeForMarket(ref.market);
    const byMarket = exchange ? usable.find((h) => h.Exchange === exchange) : undefined;
    const byCurrency = usable.find(
      (h) => h.Currency === ref.currency || mapExchange(h.Exchange)?.currency === ref.currency,
    );
    const hit = byMarket ?? byCurrency ?? usable[0];
    const ticker = hit ? `${hit.Code}.${hit.Exchange}` : null;
    // Opportunistically cache the chosen hit's trading currency so getQuote can stamp it
    // without an extra /search call (zero additional API cost on the ISIN path).
    if (ticker && hit?.Currency) {
      this.tickerCurrencyCache.set(ticker, hit.Currency);
    }
    this.isinTickerCache.set(ref.isin, ticker);
    return ticker;
  }

  /**
   * Resolve the native trading currency for an EODHD ticker string.
   *
   * The EODHD `/real-time` endpoint carries no currency field — the currency must be looked
   * up separately. On the ISIN path the chosen hit's `Currency` is already cached by
   * `resolveIsinTicker` (no extra calls). On the direct-ticker path (used by the scheduled
   * `refresh-prices` job which builds refs without an ISIN) we issue one memoised `/search`
   * by the bare symbol (e.g. `"MWOF"`) and find the hit whose `Code.Exchange` matches the
   * ticker (`"MWOF.XETRA"`). Falls back to `ref.currency` on any miss / error; the fallback
   * is memoised only after a successful response.
   */
  private async resolveTickerCurrency(ref: InstrumentRef, ticker: string): Promise<string> {
    const cached = this.tickerCurrencyCache.get(ticker);
    if (cached !== undefined) return cached;
    if (this.tickerCurrencyFailures.isRecent(ticker)) return ref.currency;

    const searchTerm = isIsin(ref.symbol) ? (ref.isin ?? ref.symbol) : ref.symbol;
    try {
      const res = await this.doFetch(
        `${this.baseUrl}/search/${encodeURIComponent(searchTerm)}?api_token=${this.apiKey}&fmt=json`,
      );
      this.assertNotQuota(res, "search");
      if (res.ok) {
        const hits = (await res.json()) as EodhdSearchHit[];
        const match = (hits ?? []).find(
          (h) => h.Code && h.Exchange && `${h.Code}.${h.Exchange}` === ticker,
        );
        // A successful answer is final, including one without a matching hit.
        const currency = match?.Currency || ref.currency;
        this.tickerCurrencyCache.set(ticker, currency);
        return currency;
      }
    } catch (err) {
      if (err instanceof MarketDataError) throw err; // quota: let the breaker see it
      // network error — fall through to ref.currency
    }
    this.tickerCurrencyFailures.record(ticker);
    return ref.currency;
  }

  async getUsage(): Promise<ProviderUsage | null> {
    // The `/user` endpoint reports the day's request count + the daily cap (resets
    // midnight GMT). `extraLimit` is purchased headroom on top of the plan limit.
    try {
      const res = await this.doFetch(`${this.baseUrl}/user?api_token=${this.apiKey}&fmt=json`);
      if (!res.ok) return null;
      const data = (await res.json()) as {
        apiRequests?: number;
        dailyRateLimit?: number;
        extraLimit?: number;
      };
      if (data.apiRequests === undefined && data.dailyRateLimit === undefined) {
        return null;
      }
      const limit =
        data.dailyRateLimit !== undefined ? data.dailyRateLimit + (data.extraLimit ?? 0) : null;
      return { window: "day", used: data.apiRequests ?? null, limit };
    } catch {
      return null;
    }
  }

  async getDividends(ref: InstrumentRef, fromDate?: string): Promise<DividendEvent[]> {
    const ticker = this.directTicker(ref) ?? (await this.resolveIsinTicker(ref));
    if (!ticker) return [];
    const from = fromDate ?? toDateKey(new Date(Date.now() - 2 * 365 * 24 * 60 * 60 * 1000));
    const res = await this.doFetch(
      `${this.baseUrl}/div/${encodeURIComponent(ticker)}?api_token=${this.apiKey}&fmt=json&from=${from}`,
    );
    this.assertNotQuota(res, "dividends");
    if (!res.ok) return [];
    const data = (await res.json()) as
      | {
          date?: string;
          paymentDate?: string;
          unadjustedValue?: number | string;
          value?: number | string;
          currency?: string;
        }[]
      | null;
    if (!Array.isArray(data)) return [];
    return data
      .filter((d) => d.date && (d.unadjustedValue ?? d.value) != null)
      .map((d) => ({
        exDate: d.date as string,
        payDate: d.paymentDate ?? null,
        // Prefer unadjustedValue (pre-split) so stored amounts stay stable.
        amountPerShare: String(d.unadjustedValue ?? d.value),
        currency: d.currency ?? ref.currency,
      }));
  }

  async getQuote(ref: InstrumentRef): Promise<Quote | null> {
    const ticker = this.directTicker(ref) ?? (await this.resolveIsinTicker(ref));
    if (!ticker) return null;

    // Resolve the ticker's native trading currency before fetching the price.
    // The /real-time endpoint carries no currency field, so we look it up via /search.
    // On the ISIN path this is a cache hit (resolveIsinTicker populates it for free);
    // on the direct-ticker path it may issue one memoised /search call.
    const rawCurrency = await this.resolveTickerCurrency(ref, ticker);
    const { currency, divisor } = normalizeQuoteCurrency(rawCurrency);

    const res = await this.doFetch(
      `${this.baseUrl}/real-time/${encodeURIComponent(ticker)}?api_token=${this.apiKey}&fmt=json`,
    );
    this.assertNotQuota(res, "real-time");
    if (!res.ok) return null;
    const data = (await res.json()) as {
      close?: number | string;
      previousClose?: number | string;
      timestamp?: number;
    };
    // EODHD returns "NA" (or omits the field) when there's no quote for the ticker.
    if (data.close === undefined || data.close === "NA") return null;

    const close = Number(data.close) / divisor;
    const prevClose =
      data.previousClose === undefined || data.previousClose === "NA"
        ? null
        : String(Number(data.previousClose) / divisor);

    return {
      price: String(close),
      currency,
      asOf: data.timestamp
        ? new Date(data.timestamp * 1000).toISOString()
        : new Date().toISOString(),
      previousClose: prevClose,
    };
  }

  /**
   * Fetch instrument profile (sector/weights, industry, country) from the EODHD
   * `/fundamentals/<ticker>` endpoint.
   *
   * - **Stocks (equity):** uses `filter=General` for a lightweight response; reads
   *   `Sector` → `profile.sector`.
   * - **ETFs:** fetches the full fundamentals payload to access `ETF_Data.Sector_Weights`
   *   (proportional weights per GICS-style sector, e.g. `{ "Technology": 0.29, … }`).
   *   Returns `profile.sectorWeights`; `profile.sector` is left null for ETFs.
   *
   * Returns null when the ticker can't be resolved, the provider errors, or no
   * useful data is returned.
   *
   * Only supports equity and ETF — returns null for other asset classes.
   */
  async getProfile(ref: InstrumentRef): Promise<InstrumentProfile | null> {
    const ticker = this.directTicker(ref) ?? (await this.resolveIsinTicker(ref));
    if (!ticker) return null;

    try {
      if (ref.assetClass === "etf") {
        return await this._getEtfProfile(ticker);
      }
      return await this._getEquityProfile(ticker);
    } catch {
      return null;
    }
  }

  /** Fetch sector/industry/country for a single-company equity via `filter=General`. */
  private async _getEquityProfile(ticker: string): Promise<InstrumentProfile | null> {
    const res = await this.doFetch(
      `${this.baseUrl}/fundamentals/${encodeURIComponent(ticker)}?api_token=${this.apiKey}&fmt=json&filter=General`,
    );
    this.assertNotQuota(res, "fundamentals");
    if (!res.ok) return null;
    const data = (await res.json()) as {
      Sector?: string;
      Industry?: string;
      CountryName?: string;
      // When filter=General EODHD flattens the General sub-object to the root.
    } | null;
    if (!data || typeof data !== "object") return null;

    const sector = data.Sector && data.Sector !== "N/A" ? data.Sector : null;
    const industry = data.Industry && data.Industry !== "N/A" ? data.Industry : null;
    const country = data.CountryName && data.CountryName !== "N/A" ? data.CountryName : null;

    if (!sector && !industry && !country) return null;
    return { sector, industry, country };
  }

  /**
   * Fetch per-sector weights for an ETF from `ETF_Data.Sector_Weights`.
   *
   * EODHD response shape (under ETF_Data):
   *   "Sector_Weights": {
   *     "Technology": { "Equity_%": "29.50", "Relative_to_Category": "..." },
   *     "Financials":  { "Equity_%": "13.40", … },
   *     …
   *   }
   *
   * We parse `Equity_%` / 100 for each sector, drop zero / "N/A" entries, and
   * return the resulting fraction map. Returns null when the ETF has no weight data.
   */
  private async _getEtfProfile(ticker: string): Promise<InstrumentProfile | null> {
    const res = await this.doFetch(
      `${this.baseUrl}/fundamentals/${encodeURIComponent(ticker)}?api_token=${this.apiKey}&fmt=json`,
    );
    this.assertNotQuota(res, "fundamentals");
    if (!res.ok) return null;
    const data = (await res.json()) as {
      General?: { CountryName?: string };
      ETF_Data?: {
        Sector_Weights?: Record<string, { Equity_?: string; "Equity_%"?: string }>;
      };
    } | null;
    if (!data || typeof data !== "object") return null;

    const country =
      data.General?.CountryName && data.General.CountryName !== "N/A"
        ? data.General.CountryName
        : null;

    const rawWeights = data.ETF_Data?.Sector_Weights;
    if (!rawWeights || typeof rawWeights !== "object") {
      // ETF exists but EODHD has no weight data — signal an attempt with no results.
      return country ? { sectorWeights: null, country } : null;
    }

    // Parse fraction weights, dropping zero / missing / "N/A" entries.
    const weights: Record<string, number> = {};
    for (const [sector, val] of Object.entries(rawWeights)) {
      if (!val || typeof val !== "object") continue;
      // EODHD uses "Equity_%" as the key (note the percent sign).
      const raw = val["Equity_%"] ?? val["Equity_"];
      if (!raw || raw === "N/A") continue;
      const pct = parseFloat(raw);
      if (!Number.isFinite(pct) || pct <= 0) continue;
      weights[sector] = pct / 100;
    }

    const sectorWeights = Object.keys(weights).length > 0 ? weights : null;
    if (!sectorWeights && !country) return null;
    return { sectorWeights, country };
  }
}
