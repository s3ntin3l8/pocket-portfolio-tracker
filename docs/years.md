# Year ledger

`GET /networth/years?holderId=&costBasis=` (every portfolio, or one account holder's, in the
display currency) and `GET /portfolios/:id/years?costBasis=` (one portfolio, in its base currency)
return one row per calendar year, from the year of the first transaction to the current year
(flagged `ytd`). Read-only, owner-scoped. The response contract is `yearLedgerResponseSchema`
(`packages/schema/src/schema/responses.ts`); the routes live in
`services/api/src/routes/transactions/years.ts`.

**No new definitions.** Every column is the figure its own endpoint reports for that year,
computed by the same code (the year ledger calls the functions behind those routes, with the same
FX-date rule each uses), and the integrity rules below check it against those endpoints:

| Column                      | Source (same function as the route)                                                                                                                                                              | FX date                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| `netContributed`            | Σ of `/contributions`' monthly `series` in the year, each portfolio on its own boundary (`networthContributionStats`)                                                                            | today's rate                                 |
| `income`                    | `/income`'s `byYear`: `net` (received, after fees and withholding), `taxWithheld` (withholding + tax debits such as the Vorabpauschale), `gross = net + taxWithheld`, `payments`, `cashInterest` | today's rate                                 |
| `income.expectedRestOfYear` | `/income`'s `forecastRestOfYear`, the `ytd` row only (null for finished years); the income still expected by 31 Dec, not part of `net`                                                           | as `/income` converts it (today's rate)      |
| `realizedGains`             | `/trades`' `realizedByYear` (average cost, the resolved `costBasisMode`; the same cached trade log)                                                                                              | today's rate                                 |
| `fees`                      | `/fees`' `byYear` by kind (`docs/fees.md`); all zero in a year without costs                                                                                                                     | the transaction's own date                   |
| `tax.estimated`             | the regime in force: DE Σ holders' `/networth/tax?year=` `allowanceUsage.estimatedTax`; ID Σ holders' `indonesianFinalTax.estimatedTax` for that year                                            | today's rate (the DE trade log's)            |
| `netWorthYearEnd`           | the last `/history?range=all` point of the year (`value` + `date`); for the current year the latest snapshot, not live net worth; null without snapshots                                         | each snapshot's own date                     |
| `netWorthYearStart`         | the last `/history?range=all` point before 1 Jan of the year (`value` + `date`), the series `netWorthYearEnd` reads; null when none precedes the year                                            | each snapshot's own date                     |
| `gain`                      | `netWorthYearEnd − netWorthYearStart − the net external flows between the two` (the flows `/insights`' per-year XIRR reads); null without both ends                                              | snapshot date / each flow's own date         |
| `twr`, `xirr`               | `/insights`' `yearlyReturns` (`portfolioTwr`, `portfolioXirr`), range all, fractions; without benchmarks (they don't change the portfolio's figures)                                             | snapshot date / each flow's own date (#1020) |

**`gain`** is the value change minus the year's net external flows on the portfolio's own
boundary, flows at their own date. A cash-inside portfolio's flows are deposits − withdrawals +
`transfer_in` − `transfer_out` (at carried cost). A cash-outside portfolio's value is securities
only, so what leaves it is what the holder received: buys in, sales out at their **proceeds**,
dividends and coupons paid out, transfers at carried cost, financing legs as in the contribution
walk. So realized gains and dividends are part of the gain, on either boundary; account fees,
standalone tax debits, interest and bonus cash reach it only where cash is inside. The flows netted
are those dated after `netWorthYearStart.date` up to and including `netWorthYearEnd.date`: the
calendar year's when both are 31 Dec snapshots. A flow dated after a year's last snapshot is not in
that end value, so it counts in the following year, whose end value holds it.

It is **not** `netWorthYearEnd − netWorthYearStart − netContributed`. `netContributed` converts at
today's rate (pairing it with dated snapshots would book a currency move as gain or loss), and for
a cash-outside portfolio it takes a sale out at cost, which would turn a profitable sale into a
loss. So the two differ by FX, and for cash-outside portfolios also by realized gains, dividends
and coupons.

`gain` is null, never 0, without both ends, and in every row when the request left a currency out
for lack of a rate: the flows drop instruments that the stored snapshots may still hold, so the
two sides cannot be paired.

**What `income` contains.** Every income row `/income`'s totals count: instrument payments
(dividends, coupons), all `interest` rows **including cash (account) interest**, broker bonuses
(`bonus_cash`), minus standalone tax debits. That is the Tax page's "investment income" scope for
interest; the Income page's per-instrument views (bars, yields) leave cash interest
out, but its totals and `byYear` do not. The forecasts count it: `forecastNextYear` adds the
trailing twelve months' cash interest (`forecastNextYearCashInterest`, carried forward as is), and
`forecastRestOfYear` adds that sum × days left in the year ÷ days in the year
(`forecastRestOfYearCashInterest`), so the forecast bars draw the same income as the past bars.
Bonuses and tax debits are not projected. `income.cashInterest` is the part of `net` that is
account interest (an `interest` row with no paying instrument), already inside `net`, so a page
can label it without re-deriving.

**`income.expectedRestOfYear`** is exactly the Income page's `forecastRestOfYear`, so the two
cannot disagree. It is set on the `ytd` row only and is a real `"0"` when nothing is expected.
Projected dividends and cash interest are net cash, like `income.net`. **Its bond-coupon part is
before withholding** (face value × rate): the forecast does not model coupon withholding. The web
draws it as a hatched segment after the received income; the printed figure stays `income.net`.

**`tax.allowanceUsed`** (DE): the Sparerpauschbetrag the year used, Σ holders' `/networth/tax?year=`
`allowanceUsage.usedYtd` (in cents, as that route reports it), on each year's holder settings
(`docs/tax.md` "Per-year holder settings"). Null under the ID regime,
and wherever `tax.estimated` is null. `YEARS_TAX` checks it against `/networth/tax`.

On `/portfolios/:id/years` everything is in the portfolio's base currency, so `twr`/`xirr` are
the same computation on that portfolio's own series in its base currency (the index
`/portfolios/:id/history` chains). They equal `/insights?portfolioId=`'s figures when the base
currency is the display currency; otherwise `/insights` measures in the display currency and
includes the year's FX move.

A quiet year is a real row: flows are `0`; `netWorthYearEnd`, `twr` and `xirr` are null where
nothing was measured — never 0.

## Tax

- The estimate is the real tax module for the regime in force (`docs/tax.md`): Teilfreistellung,
  both loss pots, the year's loss carry-forward, the Vorabpauschale (booked and estimated) and the
  foreign credit — not a flat rate on gains. It reuses `/networth/tax`'s year-independent plan
  (`loadNetworthTaxPlans`, `routes/transactions/tax-plans.ts`) and computes each year from it, so
  valuations, trade logs and Vorabpauschale prices load once per request.
- `tax.unavailable: "no_tax_allowance"` (DE): no portfolio in scope has an FSA allocation, so
  there is no German estimate. `tax.partial`: some portfolios in scope are outside every holder
  the tax covers (DE: no holder, or a holder without an FSA allocation) — their gains and income
  are not in the estimate.
- `/portfolios/:id/years` has `tax.unavailable: "holder_level"`: tax is a holder's figure (one
  allowance and one set of loss pots across depots). Use `/networth/years?holderId=`.

## Basis (`basis`)

- `costBasisMode`: the resolved mode (`?costBasis=` wins, else the saved preference). Without the
  query parameter every column equals its source endpoint's default.
- `realizedMethod: "average"`: realized gains use average cost (`/trades`' default); the German
  tax module nets FIFO legs, so the two can differ for a partial sale.
- `currentSettings: true`: tax uses the tax regime as it is today, and the holder's settings as
  they are today for every year that has none of its own (`docs/tax.md` "Per-year holder
  settings"). The flag is constant: it does not say whether a year had its own settings. With no
  cap set, the default allowance follows the tax year (EUR 801 until 2022, EUR 1,000 from 2023).

`fxMissingCurrencies` (always present) lists the currencies left out anywhere in the request.

## Performance

One request loads every source once (valuations from their cache, one snapshot load with one
per-date FX load, the tax plans once for all years) and is cached in its own derivation cache,
cleared on any write. On the demo dataset (6 years) a cold request takes about 300 ms and a cached
one a few ms.

## Integrity

The `years` golden ledger (`services/api/test/integrity/ledgers/years.ts`) derives every column
by hand except `xirr` and checks every column, `xirr` included, against its source endpoint. Rules (`docs/integrity.md`): `YEARS_TOTALS`,
`YEARS_EXPECTED_INCOME`, `YEARS_NET_WORTH`, `YEARS_GAIN`, `YEARS_TAX`. A second ledger,
`years-fx`, pins `gain` for a year with an FX move and no trades.

Not exposed over MCP (the per-year figures are already reachable through the tools for each
source).
