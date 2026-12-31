# Market-Data Providers

How live prices are sourced. The market-data layer is a set of interchangeable
**providers** behind a single `MarketDataProvider` interface
(`packages/market-data/src/types.ts`). For each quote/history request the
`MarketDataService` walks the **enabled providers in priority order** and asks each whether
it `supports(assetClass, market)`; the first supporting provider that returns a non-null
result wins. If none do, the request falls through to the always-on **Fixture** catch-all.

Two providers are special and **not user-configurable**: `OpenFIGI` (ISIN → instrument
discovery only — never returns a price) and `Fixture` (deterministic test/dev catch-all).
Both are appended unconditionally after the configurable chain.

## Provider × asset-class matrix

Priority is the default tried-first order (lower = earlier). Cells reflect each provider's
`supports()` logic — ✓ = priced, — = not served.

| Provider       | Priority | Equity | ETF | Gold (spot) | Gold (buyback) | Mutual fund | Crypto | Markets              | Env gate                         | Keyed?   |
| -------------- | -------- | ------ | --- | ----------- | -------------- | ----------- | ------ | -------------------- | -------------------------------- | -------- |
| Twelve Data    | 1        | ✓      | ✓   | ✓           | —              | —           | —      | IDX, US, XAU         | `TWELVEDATA_API_KEY`             | Yes      |
| GoldAPI        | 2        | —      | —   | ✓           | —              | —           | —      | XAU                  | `GOLDAPI_KEY`                    | Yes      |
| Antam          | 3        | —      | —   | —           | ✓              | —           | —      | ANTAM                | `ANTAM_BUYBACK_URL`              | Scraper  |
| Galeri24       | 4        | —      | —   | —           | ✓              | —           | —      | GALERI24             | `GALERI24_BUYBACK_URL`           | Scraper  |
| Reksa Dana NAV | 5        | —      | —   | —           | —              | ✓           | —      | (any)                | `NAV_BASE_URL`                   | Scraper  |
| EODHD          | 6        | ✓      | ✓   | —           | —              | —           | —      | US, XETRA, …         | `EODHD_API_KEY`                  | Yes      |
| CoinGecko      | 7        | —      | —   | —           | —              | —           | ✓      | CRYPTO               | — (optional `COINGECKO_API_KEY`) | Optional |
| Yahoo Finance  | 8        | ✓      | ✓   | ✓           | —              | —           | ✓      | (any, suffixed), XAU | — (keyless)                      | No       |
| UBS            | 10       | —      | —   | —           | ✓              | —           | —      | UBS                  | `UBS_BUYBACK_URL`                | Scraper  |

Antam, Galeri24 and UBS are all **gold buyback** sources backed by one shared `BuybackProvider`
(`packages/market-data/src/buyback.ts`), one instance per brand/market.

CoinGecko is the **crypto** primary, with Yahoo (`<TICKER>-<CURRENCY>` pairs, e.g. `BTC-USD`)
as a keyless fallback. CoinGecko works keyless; a free Demo `COINGECKO_API_KEY` raises the
rate limit and unlocks live quota reporting (see [Configuration](#configuration)). It prices
in the instrument's own currency via `vs_currency`, so an IDR-denominated coin needs no FX
hop. Crypto instruments store the **ticker** (`BTC`) as their symbol; CoinGecko resolves it
to a coin id (`bitcoin`) via `/search` (memoised) since its price/history endpoints key on id.

Yahoo also backs **gold spot** as the keyless fallback behind Twelve Data and GoldAPI. It quotes
the `XAU<CCY>=X` currency pair (e.g. `XAUIDR=X`, `XAUUSD=X`) — priced per troy ounce in that
currency, so no FX hop — and divides by the troy-ounce gram factor to match the per-gram
convention the keyed providers use. It is restricted to the `XAU` market; the `ANTAM`/`GALERI24`/`UBS`
buyback markets stay with their own providers.

Always-on, outside the configurable registry:

- **OpenFIGI** — discovery only. `supports()` always returns false, so it never prices an
  instrument; it resolves ISINs to a symbol + exchange during search. `OPENFIGI_API_KEY` is
  optional and only raises the rate limit.
- **Fixture** — supports every asset class/market and returns deterministic prices for a
  small built-in catalogue. It is the final fallback and the only price source under test
  (`NODE_ENV=test` skips all live providers).

## Coverage gaps

`ASSET_CLASSES` (`packages/market-data/src/types.ts`) also defines `bond` and `derivative`,
but **no live provider serves them today** — only the Fixture catch-all answers, so outside
tests they have no real price source. Adding live coverage for these means adding a provider
(see [Adding a provider](#adding-a-provider)). `crypto` is now served by CoinGecko + Yahoo, and
gold **spot** by Twelve Data + GoldAPI + Yahoo.

For Indonesian government retail bonds/sukuk (ORI/SR series) specifically, no schedulable
secondary-market price feed could be found: Bibit's unauthenticated fund catalogue (used for
reksa-dana NAV, below) doesn't cover SBN; Bareksa's `/v2/sbn/products` endpoint exists but is
per-user-token-gated; the official PHEI/IBPA fair-price data is a paid subscription; and
bank-published indicative-price PDFs (e.g. CIMB Niaga) have no stable "latest" URL. Instead,
a bond values at **par (face value) by default**, or at a **user-maintained manual price**
(`instruments.manualPrice`/`manualPriceAt`, set via `PUT /instruments/:id/manual-price`,
read in `valuePortfolio()` ahead of the par fallback — see `services/api/src/services/valuation.ts`)
when the holder pastes in a current secondary-market quote. Setting a manual price writes a
`prices` row at the `manualPriceAt` date, so the sparkline chart shows a step-change from
par to the manual price at the date it was set. The concentration/movers insight also
consults `manualPrice` directly for "as of now" claims (current month weight, period
movers), so those reflect the manual price immediately. Daily snapshots (`services/snapshots.ts`)
call `valuePortfolio()` and pick up the manual price going forward. A real live provider,
should a schedulable source ever surface, would close both this gap and the
manual-maintenance burden at once.

### Floating-rate retail bonds (SBR/ST)

Indonesian retail **floating-rate** government bonds (SBR/ST series) set their coupon rate
off the **Bank Indonesia 7-Day Reverse Repo Rate plus a fixed spread**, floored at the
first-period rate, and **reset every three months** while the **payments stay monthly**.
Two independent axes, so they are stored separately on the instrument:

| Field                            | Axis                                                                |
| -------------------------------- | ------------------------------------------------------------------- |
| `instruments.couponSchedule`     | **Payment** frequency (`monthly` for SBR)                           |
| `instruments.couponRateSchedule` | **Rate** schedule — `{ floorRate, periods: [{ from, to?, rate }] }` |

An empty or unknown `instruments.couponSchedule` is projected as semiannual
(`normalizeCouponSchedule()` defaults it to `semiannual` for historical/unset values, so
existing bonds keep appearing in the coupon forecasts rather than silently dropping out).

`from` is inclusive, `to` exclusive; an omitted `to` runs to maturity. The stored `rate` is
the **announced effective** rate (it already bakes in `max(reference + spread, floor)`), and
`floorRate` — the contractual minimum for the whole tenor — applies to any period whose rate
has not been announced yet. Because an announced rate can therefore never sit below the
floor, a floor above an announced rate is an inconsistent input: the schema rejects it and
the editor refuses to submit it with that reason. The per-date resolution lives in exactly
one place, `couponRateForDate()` in `packages/core/src/coupons.ts`; a fixed-rate bond (no
schedule) keeps its flat `instruments.couponRate` and is projected exactly as before.

There is **no BI rate provider in this repo**, so the schedule is entered by hand rather
than derived from a live reference rate — a future BI provider could feed the unannounced
periods, which is a separate piece of work. Two consequences to keep in mind:

- The **payment ladder is unchanged**: it still walks back from the maturity date by the
  payment interval, so a first coupon that is a _short_ or _long_ period (as an SBR series
  can have) is approximated as a full monthly coupon. This is a pre-existing limitation
  that applies to fixed-rate bonds identically.
- The schedule lives on **shared reference data** (`instruments`), so it follows the same
  one-way rule as every other bond term: an import may fill a `null` schedule, never
  replace one another user set — corrections go through the admin-gated
  `PATCH /instruments/:id`.

## Priority & fallback

Default priorities come from `PROVIDER_REGISTRY` registration order
(`services/api/src/services/market-data.ts`): keyed primaries first, the keyless Yahoo
fallback last. The service tries supporting providers in order until one returns a result,
so the effective chain per asset is:

- **IDX equity / ETF:** Twelve Data → Yahoo → Fixture
- **US equity / ETF:** Twelve Data → EODHD → Yahoo → Fixture
- **XETRA (and other EODHD-mapped) equity / ETF:** EODHD → Yahoo → Fixture
- **Gold spot (XAU):** Twelve Data → GoldAPI → Yahoo → Fixture
- **Gold buyback (ANTAM):** Antam → Fixture
- **Gold buyback (GALERI24):** Galeri24 → Fixture
- **Gold buyback (UBS):** UBS → Fixture
- **Mutual fund (reksa dana):** Reksa Dana NAV → Fixture
- **Crypto (CRYPTO):** CoinGecko → Yahoo → Fixture

### Quota circuit breaker

A provider that says its quota is used up is not called again until the window resets, so a
keyed primary on a small plan (EODHD's free tier is 20 calls/day) does not waste a round trip
per instrument on every refresh before the fallback answers. Three signals open it (the Admin → Providers page shows "paused until" while one is open):

- HTTP **402** (daily limit exceeded): skipped until the next UTC midnight.
- HTTP **429** from a provider with a hard plan cap (`quotaProbe`): skipped for 10 minutes. For
  the scraped/keyless providers a 429 is the normal per-request throttle and only affects that
  request, never the provider as a whole.
- A provider with a free usage endpoint and a hard daily cap (`quotaProbe`, today EODHD's
  `/user`, the same figure the Admin → Providers page shows) that reports `used >= limit`:
  skipped until midnight before any call is made. It is read at most once a minute, a failed
  probe never blocks, and it resumes as soon as the endpoint reports headroom again.

The breaker lives in `MarketDataService` (in memory, per process) and covers quotes, history,
dividends, profile, search and name lookup. To make a free-tier EODHD key a fallback instead of the primary,
move Yahoo above it in Admin → Providers (priority is a stored setting, not a code default).

Gold is sourced multiple ways on purpose: **spot** (market `XAU`, via Twelve Data / GoldAPI,
with a keyless Yahoo fallback on the `XAU<CCY>=X` pair) prices paper/abstract gold, while each
**buyback** market (`ANTAM`, `GALERI24`, `UBS`) values
physical holdings at that dealer's own buyback rate — the rates differ, so the markets never
substitute for one another. The add-transaction gold flow lets the user pick the buyback
source per holding.

## Configuration

Each routable provider is gated by an environment variable. If the gate is unset the
provider is **silently skipped** — it simply drops out of the chain. Yahoo, CoinGecko and
Fixture need no configuration (CoinGecko's key is optional — it works keyless).

| Env var                | Provider       | Required | Notes                                                                                                                         |
| ---------------------- | -------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `TWELVEDATA_API_KEY`   | Twelve Data    | No       | IDX/US equities & ETFs, gold spot.                                                                                            |
| `GOLDAPI_KEY`          | GoldAPI        | No       | Gold spot (XAU).                                                                                                              |
| `ANTAM_BUYBACK_URL`    | Antam          | No       | Override the built-in scraper cache with an external JSON endpoint. Blank ⇒ read `scraped_quotes` directly.                   |
| `GALERI24_BUYBACK_URL` | Galeri24       | No       | Override the built-in scraper cache with an external JSON endpoint. Blank ⇒ read `scraped_quotes` directly.                   |
| `NAV_BASE_URL`         | Reksa Dana NAV | No       | Override the built-in scraper cache with an external `<base>/<fund-symbol>` endpoint. Blank ⇒ read `scraped_quotes` directly. |
| `EODHD_API_KEY`        | EODHD          | No       | US/XETRA equities & ETFs (EU / Trade Republic instruments).                                                                   |
| `COINGECKO_API_KEY`    | CoinGecko      | No       | Crypto. Keyless works at a low rate limit; a free Demo key raises it and enables live quota reporting (`/key`).               |
| `OPENFIGI_API_KEY`     | OpenFIGI       | No       | Optional; only raises the discovery rate limit.                                                                               |

Unlike the keyed providers, **Antam, Galeri24, UBS, Reksa Dana NAV and CoinGecko are always on**:
the gold/NAV providers read the built-in `scraped_quotes` cache when their env var is blank,
and CoinGecko falls back to keyless access — none of them drop out of the chain.

## Built-in scrapers

Gold buyback (Antam, Galeri24, UBS) and reksa-dana NAV have no official free API, so the API
scrapes them itself (scheduler jobs → `scraped_quotes` cache → in-process providers).
Failures degrade gracefully: a missing/stale value just makes the provider fall through to
Fixture. The internal routes below expose the same cached values for authenticated callers
and external integrations.

| Source         | Scrapes                                           | Cache key               | Internal route                        | Schedule                           |
| -------------- | ------------------------------------------------- | ----------------------- | ------------------------------------- | ---------------------------------- |
| harga-emas.org | Antam LM buyback (`Harga pembelian kembali`)      | `gold:antam-buyback`    | `GET /internal/gold/antam-buyback`    | every 4h (`0 */4 * * *`)           |
| galeri24.co.id | Galeri24 buyback (1 g `Harga Buyback`)            | `gold:galeri24-buyback` | `GET /internal/gold/galeri24-buyback` | every 4h (`0 */4 * * *`)           |
| galeri24.co.id | UBS buyback (1 g, `UBS` section)                  | `gold:ubs-buyback`      | `GET /internal/gold/ubs-buyback`      | every 4h (`0 */4 * * *`)           |
| api.bibit.id   | Reksa-dana NAV catalogue (`symbol` → `nav.value`) | `nav:<symbol>`          | `GET /internal/nav/:symbol`           | 16:00 & 01:00 UTC (`0 1,16 * * *`) |

- **Gold source (Antam):** the canonical Antam page (`logammulia.com/id/sell/gold`) sits
  behind anti-bot protection that 403s non-browser clients, so it is unusable server-side. We
  read the same official Antam LM buyback from harga-emas.org instead. The source URL +
  extraction are isolated in `services/api/src/services/scrapers/antam-buyback.ts`.
- **Gold source (Galeri24):** `galeri24.co.id/harga-emas` is directly scrapeable server-side
  (static Nuxt HTML). The page lists several brands; extraction scopes to the `GALERI 24`
  section and reads the 1 g `Harga Buyback`, isolated in
  `services/api/src/services/scrapers/galeri24-buyback.ts`.
- **Gold source (UBS):** `ubslifestyle.com` sits behind a Cloudflare challenge (HTTP 403 to
  non-browser clients), so UBS is read from the `UBS` section of the same Galeri24 page — the
  same grid, same 1 g `Harga Buyback` extraction, reused via
  `services/api/src/services/scrapers/ubs-buyback.ts`. It is Galeri24's UBS buyback quote, a
  close proxy for UBS's own rate.
- **NAV source & symbol scheme:** Bibit's `products/list` returns an AES-encrypted catalogue
  (decrypted in `bibit-nav.ts`). The **canonical fund symbol is Bibit's `symbol` field**
  (e.g. `RD4196`) — store that on the `mutual_fund` instrument so `/internal/nav/<symbol>`
  resolves. Per-unit NAV is `nav.value`.
- Code: `services/api/src/services/scrapers/*`, routes in
  `services/api/src/routes/internal-market-data.ts`, scheduled in
  `services/api/src/services/scheduler.ts`. The internal routes require a valid Bearer JWT
  or personal access token.

**Run the scrapers on demand** (e.g. right after a deploy, so you don't wait for the cron):

`POST /admin/market-data/scrape` runs the built-in scrapers now (Antam, Galeri24 and UBS gold
buyback, reksa-dana NAV), caches the results in `scraped_quotes`, and returns
`{ antamBuyback, galeri24Buyback, ubsBuyback, navFunds }`. It has no screen in the web app by
design, and only an admin (`app.requireAdmin`, Authentik admin group) may call it:

```bash
curl -X POST https://<your-pocket-api>/admin/market-data/scrape \
  -H "Authorization: Bearer <token>"
```

- CLI: `npm run scrape` (in `services/api`, loads `../../.env`), or in a container
  `node dist/db/scrape.js` with `DATABASE_URL` set.

## Profile data (sector/country lookthrough)

Separate from `getQuote()`, a provider can optionally implement `getProfile()`
(`MarketDataProvider.getProfile?`, `packages/market-data/src/types.ts`) to supply
allocation-lookthrough data — sector weights, country weights, industry — used by
`packages/core/src/allocation.ts`'s ETF/equity sector and country decomposition. This is
a side-channel from pricing: a provider can serve profiles without ever pricing anything,
and the merge across providers (`packages/market-data/src/service.ts`) is independent of
the quote priority chain above.

- **EODHD** (`eodhd.ts`) — equities: `Sector` from the `fundamentals` `General` filter.
  ETFs: proportional `Sector_Weights` from the full fundamentals payload.
- **Yahoo Finance** (`yahoo-finance.ts`) — sector/industry fallback when EODHD has no
  fundamentals coverage for a ticker.
- **JustETF** (`justetf.ts`, registry id `"justetf"`) — country-allocation weights for
  European UCITS ETFs, scraped from JustETF's AJAX endpoint keyed by ISIN. **Profile-only,
  like OpenFIGI for quotes**: `getQuote()` always returns `null`, so it never appears in the
  quote chain above. It does serve **history** (`getHistoryFrom`, from its
  `performance-chart` endpoint, in the instrument's declared currency, weekday rows only) as a
  gap-filler — see below. Rate-limited to 1 request/second client-side.

### History gap-fill

`MarketDataService.getHistoryFrom` returns the first provider's non-empty series. When the
caller passes `gapFillDays` (the backfill passes `MAX_PRICE_CARRY_FORWARD_DAYS`), holes in
that series longer than the threshold — a stale tail up to today, and the stretch between the
requested start date and the series' first candle — are patched from the
providers behind it (for an ETF with an ISIN, ultimately JustETF). The primary wins on
overlap and the fallback is asked in the primary's own quote currency; a fallback candle in any
other currency is dropped, so the merged series stays single-currency. A failing fallback is
skipped (reported through `onProviderError`), and a fill that added nothing isn't retried for
the same hole for six hours. JustETF only fills ETFs with an ISIN declared or quoted in EUR,
USD, GBP or CHF; any other currency is never filled. Without
this, a primary feed that silently skips weeks leaves the holding unpriced for the gap and the
backfill valuing it at 0/cost there.

### Re-running a history backfill

A signed-in user can re-run the backfill for their own portfolios from Settings › Maintenance
› Price history (`POST /me/jobs/backfill`, a write-scoped credential; read-only tokens get 403). It
enqueues `backfill-stale-history` with `{ force: true, userId: <caller> }`, never for another
user, and optionally `retryDeadFeeds` to re-ask feeds in the dead-feed cooldown. A repeat inside the
singleton window returns 409, and more than three queued re-checks per hour per user 429 (a
rejected request costs no slot); each accepted request is written to the admin audit log. A forced
re-check re-fetches the full history of every held instrument from the providers, so it is
deliberately rationed. It reports "queued", not "finished". Admins can still trigger any job (any
user, any scope) from Admin › Jobs.

## Admin overrides

The `provider_settings` table (`packages/db/src/schema/admin.ts`) overlays the registry defaults
at runtime: admins can toggle a provider's `enabled` flag and override its `priority`
without a deploy. The merge is `resolveProviderConfig()` in
`services/api/src/services/market-data.ts` — a missing row means "use the default" (enabled,
registration priority). Changes invalidate the cached service so the next request rebuilds
the chain.

- **UI:** `/admin` → Data providers (`apps/web/src/app/[locale]/(app)/admin/page.tsx`,
  `apps/web/src/components/admin/market-section.tsx`).
- **API:** `GET /admin/providers` (effective config), `PATCH /admin/providers` (upsert
  enabled/priority) — `services/api/src/routes/admin.ts`.

API **keys/URLs remain env-only** — the admin UI never sets credentials, only enable/order.
A provider whose env gate is unset shows as not configured and stays out of the chain even
if enabled.

## Adding a provider

1. Implement the `MarketDataProvider` interface in `packages/market-data/src/` (at minimum
   `name`, `supports()`, `getQuote()`; optionally `getHistory()`, `search()`,
   `resolveISIN()`).
2. Export it from `packages/market-data/src/index.ts`.
3. Add a `ProviderDescriptor` to `PROVIDER_REGISTRY` in
   `services/api/src/services/market-data.ts` (id, label, `defaultPriority`, `configured()`
   env gate, `create()`).

The registry is the single source of truth for both instantiation and the admin UI.
OpenFIGI and Fixture stay outside it (appended unconditionally).

## References

- `services/api/src/services/market-data.ts` — `PROVIDER_REGISTRY`, `resolveProviderConfig()`, `getMarketData()`
- `packages/market-data/src/types.ts` — `ASSET_CLASSES`, `MarketDataProvider`
- `packages/market-data/src/*.ts` — per-provider `supports()` / implementations
- `packages/db/src/schema/admin.ts` — `provider_settings`
- `services/api/src/routes/admin.ts` — `GET`/`PATCH /admin/providers`
- `apps/web/src/app/[locale]/(app)/admin/page.tsx`, `apps/web/src/components/admin/market-section.tsx` — admin UI
