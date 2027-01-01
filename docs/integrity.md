# Analysis integrity

How we check that the numbers the app derives (holdings, P&L, contributions, XIRR/TWR, net
worth, tax) are right — with evidence instead of "this looks wrong". Four layers, all under
`services/api/`; the first three run in CI, the fourth runs against your own data.

| Layer                   | What it checks                                                      | Needs expected values? |
| ----------------------- | ------------------------------------------------------------------- | ---------------------- |
| **A. Golden ledgers**   | Fixed-date scenarios whose figures are derived by hand              | yes (hand-derived)     |
| **B. Invariants**       | Identities between endpoints that hold for _any_ data               | no                     |
| **C. Metamorphic**      | Change the input in a known way → the output changes in a known way | no                     |
| **D. Real-data report** | Layer B, run read-only against a real account                       | no                     |

## A. Golden ledgers (`test/integrity/`)

A `Ledger` (`ledger.ts`) is a declarative scenario: portfolios, instruments with a quote, FX
rates, split corporate actions, and transactions — every date absolute, ids symbolic.
`loadLedger` inserts it for a fresh user; `golden.test.ts` freezes the clock at the ledger's
`asOf` (`vi.useFakeTimers({ toFake: ["Date"] })`, because routes call `new Date()`) and
asserts the endpoint figures.

**The oracle rule: expected values are derived by hand, never pasted from a run.** Each
ledger carries the arithmetic in a comment (`// 780 − 640 = 140 realized`). A value copied from
the code under test turns the test into a snapshot that can only ever agree with the code.

Pitfalls the loader already handles, and one it can't (see the next subsection):

- A `last_prices` row is only trusted while younger than the price-cache TTL; the loader stamps
  quotes at the ledger's `asOf`. Otherwise the holding silently falls back to cost.
- Instrument symbols are namespaced per ledger. `fx_rates` rows are **global**: a ledger that
  needs an absent or stale pair must use a currency no other ledger quotes.
- A figure derived from an average-cost pool is not always the exact decimal you would write by
  hand (the example below is off by 2e-17); see "Average-cost precision" below.

### Average-cost precision

A cost basis that comes out of the average-cost pool is not always the exact decimal you would
write by hand. Example (`eur-basic`): 15 shares cost 1,600, so the average cost is `1600/15`; the
sale of 6 removes `6 × avg` and the remaining cost is `1600 − that`. With `decimal.js` at its 20
significant digits:

```
1600 / 15            = 106.66666666666666667
6 × 106.666…667      = 640.00000000000000002   (cost of the 6 sold)
1600 − 640.0…0002    = 959.99999999999999998   (cost of the 9 left; 960 by hand)
```

The raw API string is therefore `959.99999999999999998`; the display layers round it to `960`.
(Multiplying `1600/15` by 9 directly gives a different last digit; the string depends on the
path the pool takes, which is the point.)

This is a deliberate decision (#1159), not an open bug: rounding the pool at a fixed scale would
touch every cost basis in the app, and every golden ledger, for no gain. Instead:

- golden ledgers compare pool-derived figures with an absolute `1e-12` tolerance and everything
  else exactly (`expectDecimal`); the example above diverges by about 2e-17, so `1e-12` and the
  `1e-9` below are deliberately conservative headroom, not a measured bound;
- the invariant rules compare with a **relative** `1e-9` tolerance and an absolute floor of
  `1e-9` (so sub-unit figures stay comparable), i.e. `max(1e-9, 1e-9 × |expected|)`;
- application code must never compare two such strings for equality: compare them as decimals
  with a tolerance.

The `twr-v-pair` ledger covers the TWR chain's V-pair rule (`neutralizeVPairs`, #1263): a one-day
artifact snapshot and its rebound chain as neutral instead of leaving a permanent step.

### Last update

**Definition.** `lastUpdatedAt` on each `byPortfolio[]` entry of `GET /networth` and on
`GET /portfolios/:id/summary` (not on the `/networth` top level) is the newest of that depot's
latest confirmed transaction `executedAt` (status `normal` or `cash_neutral`, never one dated in
the future) and the latest `lastSyncAt` of a Trade Republic or Interactive Brokers connection
bound to it. ISO timestamp, `null` with neither. Prices are not part of it (shared market data
that moves daily), and neither is `createdAt` or the request time. The web shows its UTC day.
Loaded by `loadDepotLastUpdated` (`services/api/src/services/depot-last-updated.ts`).

### Year-to-date price change

**Definition.** `ytdChangePct` on every holding row of `GET /networth` (merged rows and each
`byPortfolio[].holdings` row) and `GET /portfolios/:id/summary` is the instrument's price change
since the last close before 1 January of the current year (UTC), split adjusted, in the
instrument's own currency, as a **percent** serialized exactly like `dayChangePct` on the same
row: a decimal string (`"25"` = +25%), `null` when unmeasured. Core (`yearToDateChange`, shared
with the Insights movers) works in fractions; `ytdChangeFor` (`services/ytd-change.ts`)
multiplies by 100 at the API boundary, the only place the unit changes. It is a price move, like
`dayChangePct`, not the holder's money-weighted return, so it is the same for every depot that
holds the instrument.

- **Start:** the latest stored close (`prices`) dated before 1 January, loaded for every
  instrument of the request in one `DISTINCT ON` query.
- **End:** the price the row is valued at, dated by the day that price belongs to. The valuation
  reports that date (`Valuation.priceDates`) where it has one:
  - a stored close the valuation carries forward (no live quote, the close at most
    `MAX_PRICE_CARRY_FORWARD_DAYS` old): its own `prices.date`;
  - a bond's manual price: today, whenever it was entered (`manualPriceAt` may be months back).
    It is the user's own statement of the current value, so it is never stale, as in Insights,
    and bonds do not split.

  A live quote is **undated**: some providers stamp it with its market time, but `last_prices`
  stores only the fetch time, so a quote served from the cache has no date of its own, and a
  freshly fetched quote is treated the same so the figure does not flip with cache state.
  An undated quote is measured as of today unless a split or bonus issue is dated after the
  instrument's last known price date (its latest stored close on or before today, one more
  batched query) and on or before today. In that case the quote's split basis is unknown and the
  figure is null. On a merged `/networth` row the date comes from the same depot as its price
  (the last depot with one, as `aggregatePortfolios` merges them).

- **Split adjustment:** each price is divided by `splitAdjustmentFactor` at its own date: the
  start close at its date, the end price at its date (today when undated). So a close carried
  forward over a split stays in pre-split terms instead of reading as a fake move. Splits and
  bonus issues are global rows, loaded once per request, so a split is applied once even when
  several depots hold the instrument.
- **Null, never 0,** when it cannot be measured: no close before 1 January (first priced during
  the year), a stale end price (never a manual price), an undated price with a split after its
  last known date, a row that is `valuedAtCost` or `fxMissing`, or a move beyond
  `PERIOD_GAIN_MAX_PCT` / `PERIOD_LOSS_MAX_PCT`. A merged row's flags decide the merged value and
  a depot row's flags decide that row's, so the two can differ. The figure is also null for bonds
  without a positive manual price and for all mutual funds. Backfill fills those bond closes at
  par and repeats one NAV across dates for mutual funds. The rule covers funds with accumulated
  daily NAV rows until a historical NAV source is available. Insights uses the same rule to
  exclude these instruments from the rankings.

The calculation is `periodPriceChange` (`packages/core/src/period-change.ts`), the same function
behind the Insights best and worst performers: the arithmetic, the staleness rule and the sanity
gate are shared, and so is the end split factor, taken at the end close's own date (a close
carried forward over a split stays in pre-split terms, a manual bond price is dated today; the
Insights movers used to take it at the period end, which read such a close as post-split, #1334).
The Insights movers keep their own start close, so the two figures can differ:

- Insights takes the latest close on or before the period boundary, so a close dated 1 January
  (crypto, gold) is its start; `ytdChangePct` takes the last close strictly before 1 January.
  Either way the close is split-adjusted at its own date, not at the boundary, so a split dated
  after that close and on or before the boundary is applied to it (#1670).

The `ytd` ledger covers it: a split during the year held in two depots, an instrument first priced
in March, a stale feed, a gate failure, a missing FX rate, a split inside a silent-feed window, an
undated quote with a split after the last close, and a merged row that disagrees with a depot row.
Ledgers can seed stored closes through `prices`.

### Insights display series

**Definition.** Three series on `GET /insights` (#1358), each the display form of a figure the
route already computes on the same chained TWR index (no second walk, no other boundary). All
three are **fractions** (`"0.05"` = +5%), like the neighbouring `maxDrawdownPct`,
`currentDrawdownPct`, `streaks.*.returnPct` and `benchmark.activeReturn`:

- `streaks.months`: every calendar month's return (`{ month: "YYYY-MM", returnPct }`), the
  month-end series `streakAnalysis` computes its streaks, best and worst month and counts from.
  The first month of the range has no entry (no previous month end). Floating point, as the
  existing streak figures always were, so it is exact to ~1e-16, not to the decimal.
- `drawdown.underwater`: each point's drawdown from the running high (`{ date, pct }`, ≤ 0), by
  the same step `maxDrawdown` uses (`underwaterSeries`, `packages/core/src/drawdown.ts`), sampled at
  the last point of every month plus the trough day. Its minimum is `maxDrawdownPct` and its last
  point `currentDrawdownPct`, as the same strings.
- `benchmark.portfolioReturn` / `benchmark.benchmarkReturn`: the two cumulative legs over the
  window `activeReturn` is measured on (`since` to the last date both series cover), computed in
  decimal from the chained `pct` strings; `activeReturn` is their difference, from the same two
  decimals.

The `insights-series` ledger covers it: a trough in the middle of a month, a benchmark with no
close on the index's first day (so `since` is one day later and both legs are rebased), and
terminating daily growths so the drawdown and the legs are exact. Ledgers can seed the user's
primary benchmark and its closes through `benchmark`.

### Tax year summary

**Definition:** `docs/tax.md` › "Year summary". The `de-tax-summary` ledger covers a sale whose
FIFO legs have both signs (one gain, not a gain and a loss), a loss in each pot, an equity ETF
(Teilfreistellung on its gain and its distribution), a broker-booked and an estimated
Vorabpauschale, foreign dividends below (US) and above (CH) the 25% cap, one transaction itemised
by two documents (counted once), withholding with no breakdown (German, Indonesian, and a
Vorabpauschale tax debit), and an instrument whose currency has no rate (excluded and flagged).
`de-tax-summary-rates` covers the church-tax split and a holder-specific rate that is not split.
`de-tax-summary-church-credit` covers a foreign credit for a church-tax holder (the credit reduces
the KapESt before Soli and church tax), on `/networth/tax`, the year summary and the depot's tax
route.
Ledgers can give instruments an `isin`, holders `churchTax`, and transactions source documents
with `taxComponents` (`sources`).

### Year ledger

**Definition:** `docs/years.md`. The `years` ledger covers three calendar years (the last year to
date): contributions in and out (a sale out at its cost, cash outside the boundary), a dividend with
withholding, a standalone tax debit, interest and a broker bonus, a realized sale, an account fee,
the German estimate for each year, and stored snapshots with a sale-day flow, so every column but
XIRR is derived by hand (TWR from the snapshot growths), and every column is checked against its
source endpoint.

### Fees and costs

**Definition:** `docs/fees.md`. The `fees` ledger covers buys and sells with fees in EUR and DKK
(each converted at its own date), a savings-plan execution booked as `savings_plan` and one as a
plan-linked buy, a dividend with a fee, a standalone account fee, a financed gold plan whose
admin fee and margin are paid over two years (counted on the gold instrument), and a NOK share
with no rate (left out of the converted figures, still in `byCurrency`). Ledgers can declare
`loans` and link legs to them (`loan`, `installmentN`), and set a transaction's `savingsPlanId`.

### Financed purchase

**Definition:** `docs/loans.md` › "What a financed purchase contributes" (#1459). The
`financed-purchase` ledger books the same gold cicilan (full-price buy, drawdown, admin fee leg,
three installments of principal + margin) in a cash-outside depot and a cash-inside savings depot.
Both pair a value that nets the outstanding principal with a contribution of own money only, so
value − contribution is the gold's gain minus the financing costs paid in each. Cash outside, the
contribution is the down payment + loan fees + each installment (principal + margin), per month;
the total return never counts the drawdown as money received; and the XIRR of `/contributions` and
`/performance` is checked as the root of the hand-listed own-money flows (NPV at the reported
rate), not pasted. Cash inside, the contribution stays the deposit.

Adding a ledger: create `ledgers/<name>.ts` exporting the `Ledger` and its expected figures,
assert them in `golden.test.ts`, and add it to `ledgers/index.ts` so the invariant suite and
the metamorphic relations (where it fits) run on it too.

## B. Invariants (`src/services/integrity/`)

Pure functions over already-fetched response bodies; each returns findings
`{ rule, scope, expected, actual, diff, tolerance, message }`. A rule exists only if it follows
from a documented definition — an identity that fees, taxes or boundaries legitimately break
(e.g. `value − contributed = unrealized + realized + income`) would report false positives on
real data and is deliberately absent. A live figure is never compared with a stored series
(`/networth` vs. the last `/networth/history` point is not an invariant).

| Rule                         | Holds because                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NW_SUM_PORTFOLIOS`          | `/networth` = Σ portfolio summaries, each converted at today's rate (abstains if a rate is missing: the app excludes it too)                                                                                                                                                                                                                                                                                                                                                                                  |
| `GAIN_MATCHES_TOTALS`        | `GainSummary` is built from the same valuation's totals                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `HOLDINGS_SUM`               | totals are the sums of the holdings' display figures (null = excluded)                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `NW_COMPOSITION`             | net worth = market value + counted cash − liabilities                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `FX_MISSING_DISCLOSED`       | a holding that couldn't be converted is named in `fxMissingCurrencies`                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `VALUED_AT_COST_NO_GAIN`     | a holding valued at cost has no measured gain                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `CONTRIB_PARITY`             | the Savings page's `netContributed` is `gain.netContributed`, on the same boundary (abstains if the endpoint answers in another currency)                                                                                                                                                                                                                                                                                                                                                                     |
| `REALIZED_PARITY`            | the trade log's `totalRealized` is the valuation's `totalRealizedPnL` (both use the default average-cost method)                                                                                                                                                                                                                                                                                                                                                                                              |
| `INCOME_PARITY`              | the Income page's `lifetimeTotal` is the valuation's `totalIncome`: both are `incomeFlow` summed over the same rows (dividends, coupons, interest, bonus cash, net of fees and the standalone tax debit). Per-instrument views and yields are securities-only and not compared; the forecasts carry the trailing twelve months' cash interest forward (not compared)                                                                                                                                          |
| `ANOMALY_UNION`              | `/networth/anomalies` is the union of every portfolio's `/anomalies`, keyed by code, transaction, instrument and `meta` (a dismissed portfolio-level gap is flagged, not dropped)                                                                                                                                                                                                                                                                                                                             |
| `HISTORY_ORDERED`            | every stored-snapshot series (`/networth/history`, `/portfolios/:id/history`) has strictly ascending, unique dates                                                                                                                                                                                                                                                                                                                                                                                            |
| `HISTORY_SUMS_PORTFOLIOS`    | the aggregate history's `netWorth` at a date is the sum of that date's portfolio snapshots, a portfolio with none that day keeping its last known value (from the day it first has one; the point must be flagged `netWorthCarried` exactly on those dates); only when every portfolio is already in the display currency, otherwise it abstains. `marketValue` is not compared: the aggregate also substitutes values it judges implausible                                                                  |
| `BY_PORTFOLIO_SUMS`          | `/networth`'s `byPortfolio` is the unmerged input of its own merge: Σ `byPortfolio[].netWorth` = `netWorth`, and per instrument the depots' `marketValueDisplay` sum to the merged row's (null-skipped: a depot without an FX rate has none; the merged row is null only when no depot has a value). An instrument on one side only is a finding                                                                                                                                                              |
| `DRAWDOWN_UNDERWATER`        | `/insights`' underwater curve is the drawdown figure's own series (same step, same index): its minimum is `maxDrawdownPct`, first reached on `troughDate`, and its last point `currentDrawdownPct`. An empty curve (no snapshots) is skipped as not measured, unless the figure says there was a drawdown                                                                                                                                                                                                     |
| `BENCHMARK_LEGS`             | `/insights`' `activeReturn` = `portfolioReturn` − `benchmarkReturn`, both measured over the same window (abstains with no benchmark box)                                                                                                                                                                                                                                                                                                                                                                      |
| `STREAK_MONTHS`              | `/insights`' `streaks.months` is the series the streak figures come from: `totalMonths` entries, `positiveMonths` of them ≥ 0, the rest negative (no months at all is skipped as not measured), and `bestMonth`/`worstMonth` match two of its entries (same month and return)                                                                                                                                                                                                                                 |
| `TAX_SUMMARY_POTS`           | `/networth/tax/summary` breaks the pots of `/networth/tax` down (one shared walk): per holder and year its stock pot equals `allowanceUsage.stockPot.netGainLoss` and is the stock disposals' gains − losses; its general pot equals `generalPot.netGainLoss` and is the general disposals + income + Vorabpauschale, each after Teilfreistellung. Each figure is rounded to the cent on its own, so the tolerance is half a cent per term. Abstains under the ID regime or for a holder only one route lists |
| `TAX_SUMMARY_FOREIGN_CREDIT` | the summary's `foreignTax.credited` is `/networth/tax`'s `allowanceUsage.foreignTaxCredit`: the same rows (`foreignWithholdingRows`), the same year cap                                                                                                                                                                                                                                                                                                                                                       |
| `TAX_SUMMARY_SPLIT`          | the summary's Abgeltungsteuer + Solidaritätszuschlag + Kirchensteuer sum to `/networth/tax`'s `estimatedTax` (an unsplit total, for a holder-specific rate, is compared as is)                                                                                                                                                                                                                                                                                                                                |
| `FEES_TRADING_PARITY`        | `/…/fees`' `order + savingsPlan` equals the fees the transaction summary (`/…/transactions?page=1&pageSize=1`) folds into Invested and Proceeds: `(totalInvested − traded.buys) + (traded.sells − totalProceeds)`. Both read the same confirmed buys and sells and convert each at its own date (`docs/fees.md`). For the aggregate and every portfolio; abstains when either body is absent or they answer in different currencies                                                                           |
| `YEARS_TOTALS`               | `/networth/years` adds up to its sources: Σ `netContributed` = `/networth/contributions`' `netContributed`, Σ `income.net` = `/networth/income`'s `lifetimeTotal`, Σ `fees.total` = `/networth/fees`' `total.total` (`docs/years.md`). Realized gains are not compared: the per-year figure sums legs, the trade log's total sums each trade's realized P&L. Abstains in another currency                                                                                                                     |
| `YEARS_EXPECTED_INCOME`      | the `ytd` row's `income.expectedRestOfYear` = `/networth/income`'s `forecastRestOfYear` (`/portfolios/:id/years` against `/portfolios/:id/income`); a finished year has none (`docs/years.md`). Abstains in another currency                                                                                                                                                                                                                                                                                  |
| `YEARS_NET_WORTH`            | each year's `netWorthYearEnd` is the last `/networth/history?range=all` point of that year, with the same date (both null-or-present)                                                                                                                                                                                                                                                                                                                                                                         |
| `YEARS_GAIN`                 | each year's `netWorthYearStart` is the previous row's `netWorthYearEnd` (where it has one), and `gain` is `end − start − flows`, null without both ends; for `/networth/years` and every `/portfolios/:id/years`. The flows are `/…/contributions`' `dailySeries`, so the amount is compared only where every portfolio in scope counts cash and nothing is in another currency (holdings, cash balances); elsewhere it abstains (`docs/years.md`)                                                            |
| `YEARS_TAX`                  | for the two tax years the collector fetches, the year's `tax.estimated` is the sum of `/networth/tax`'s holders' `estimatedTax`, and its `tax.allowanceUsed` the sum of their `usedYtd` (cent tolerance); abstains under ID or where the year has no estimate                                                                                                                                                                                                                                                 |

The three tax rules read `/networth/tax` and `/networth/tax/summary` for the current and the
previous tax year (the UTC year of `/networth`'s `asOf`; a return is filed for a past year). Only
the aggregate routes: `/portfolios/:id/tax` answers 422 for a depot without an FSA allocation.

The three `/insights` rules read the all-portfolios response only (`/insights?range=all`); a
per-portfolio `/insights` would chain each portfolio's index again, so the report does not fetch it.

Deliberately absent: a Tax↔Trades Vorabpauschale rule (it depends on year, cost-basis method and the fund's
Teilfreistellung, so it stays a scenario test: `tax-vorab-estimate-surfaces.test.ts`).

`collectBodies(get)` fetches what the rules read through any `get(url)`; it validates the
shapes it depends on and fails naming the endpoint and field instead of defaulting into
something a rule would read as fine. Every rule has a negative test
(`test/services/integrity-rules.test.ts`); the suite must report nothing on every golden ledger
and on the demo dataset.

## C. Metamorphic relations (`test/integrity/metamorphic*.ts`)

Transforms of a ledger with a known effect, each loaded as a separate user at the same clock:

- `INSERT_ORDER` — insertion order changes nothing.
- `SCALE_QTY` — ×3 quantities and amounts scale every money figure (totals and per-holding) by 3;
  XIRR is unchanged.
- `ROUNDTRIP_CASH` — a same-instant deposit + withdrawal changes nothing.
- `SPLIT_PORTFOLIO` — moving shares to a second depot (`transfer_out` → `transfer_in` at carried
  cost) leaves the aggregate value, gains, contribution and XIRR unchanged.
- `SPLIT_EQUIVALENCE` — a 2:1 split equals buying twice the shares at half the price.

A failing relation is either a bug (file it) or a relation that isn't an invariant (document
why next to the test). Never loosen it silently.

## D. Real-data report

```sh
POCKET_TOKEN=pt_... npm run integrity              # API at http://localhost:3000
POCKET_API_URL=https://api.example.com POCKET_TOKEN=pt_... make integrity
npm run integrity -- --json
```

`GET /me/integrity` runs layer B in-process with the caller's own credential. A **read-scoped**
PAT is enough (it only issues GETs, and loads FX from cached rates like any other read). Exit
code: `0` no findings, `1` findings, `2` the check could not run.

**"No findings" is not "everything holds".** A rule that cannot compare some data skips it and
reports an _abstention_ instead: `no_fx_rate` (the app has no rate for a currency the comparison
needs), `currency_mismatch` (two pages answer in different currencies), `not_available` (the
figure is absent from the response), `foreign_currency` / `history_not_collected` (the history
sum is only checked when every portfolio is in the display currency). `rulesRun` lists every rule
attempted; `abstentions` lists where one did not compare, and those scopes are **not** known to
be consistent. Every rule that skips data reports it, and all three surfaces show them; none calls a run with skips a full pass.

A finding is **evidence**, not a verdict: it says which rule broke, on which scope, with
expected vs. actual. Whether the rule or the number is wrong is for you to decide — read the
rule's definition above, and if the app is wrong, reproduce it as a golden ledger. Findings
contain amounts: keep the output local; don't paste it into issues or PRs.

### The stored result

Every successful `GET /me/integrity` stores the whole report as the caller's last result (table
`integrity_results`, one row per user, replaced by the next run, deleted with the user). A run
that answers 502 `integrity_collect_failed` leaves the previous result as it was. A run with a
read-scoped PAT is stored too, with its own `abstentions` (cached-only FX), so it is shown as a
run that skipped data, never as an all-clear.

`GET /me/integrity/last` returns that stored report (200), or 204 with no body if the checks never
ran. It runs nothing, reads only the caller's own row, and a read-scoped PAT may call it. The
result is only as fresh as its `checkedAt`; nothing re-runs the checks on a schedule.

Settings loads the stored result (`getLastIntegrityReport()`), so the status row, the phone
Maintenance tile and the Maintenance panel show it on arrival.

The same check is reachable from two more places, both through the typed client's
`getIntegrityReport()` (long timeout: it values every portfolio):

- **Settings › Maintenance › Data checks** runs it on demand and lists each finding with
  the rule's plain-language meaning, its scope and the API's own expected/actual/difference. A
  failed run is shown as an error, and a run that skipped data lists what was skipped instead of
  showing the green all-clear.
- **MCP tool `check_integrity`** (read-only; `docs/mcp.md`) returns up to 20 findings plus a
  count. Its description tells the model to report them as given and never recompute: a finding
  is evidence, not a verdict.

Known limit: `NW_SUM_PORTFOLIOS` converts each summary by `/fx-rate` while `/networth` converts
each holding from its native currency. They agree while every rate comes from the same provider
day; a degraded FX provider can split them by real FX movement, which is a freshness signal
rather than a calculation bug.
