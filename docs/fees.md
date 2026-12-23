# Fees and costs

`GET /networth/fees?holderId=&year=` (every portfolio, or one account holder's, in the display
currency) and `GET /portfolios/:id/fees?year=` (one portfolio, in its base currency) report what investing cost,
derived from the transactions: per year, per depot, per instrument and per transaction currency,
by kind. `feesReport` (`packages/core/src/fees.ts`) computes it; the response contract is
`feesResponseSchema` (`packages/schema/src/schema/responses.ts`). Read-only, scoped to the caller.

## Kinds

| Kind          | What it is                                                                                                                                                                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `order`       | `fees` on a `buy` or `sell`.                                                                                                                                                                                                                                                     |
| `savingsPlan` | `fees` on a savings-plan execution: a `savings_plan` row, or a `buy` that carries a `savingsPlanId` (a `sell` is an `order` even with a plan link). A broker that books plan executions as plain buys with no plan link lands them in `order`; nothing else tells the two apart. |
| `account`     | A standalone `fee` row that is not a loan leg: its `price` plus its own `fees` (custody, account, card fees). A `cash_neutral` fee row (covered by a reward) counts only its own `fees`, as `cashFlow` does.                                                                     |
| `financing`   | Loan financing, `financingCost` (`packages/core/src/loans.ts`): a loan's admin/discount `fee` leg (`price`; a discount is negative) and the margin in each `loan_repayment`'s `fees`. The same definition `financingByInstrument` sums for the `total_paid` cost basis.          |
| `other`       | `fees` on any other row: a dividend, a deposit or withdrawal, a transfer, a tax row's own fee, the `fees` of a loan's `fee` leg.                                                                                                                                                 |

**Tax is not a cost here** (`tax` rows, `transactions.tax`): see `docs/tax.md`.

`byPortfolio` lists every depot in scope, also one that paid nothing (a stable depot list);
`byInstrument` and `byCurrency` list only what has a cost. `byInstrument` counts a loan's legs on the instrument its buy leg financed (as
`financingByInstrument` does); rows with no instrument (account fees) are `instrumentId: null`.

**Gold plan fees.** A financed gold plan's admin fee is its loan's `fee` leg, so it is
`financing`; a custody or account fee is a plain `fee` row with no loan, so it is `account`. The
stored rows distinguish nothing finer, so there is no separate kind for either.

## One year (`?year=`)

`?year=YYYY` narrows `byPortfolio`, `byInstrument` and `byCurrency` to that UTC calendar year;
`year` in the response names it (null = lifetime, the default). `total`, `traded` and `byYear`
stay lifetime either way. Invariant: for every year, Σ `byPortfolio` and Σ `byInstrument`, kind
by kind, equal that year's `byYear` row (both leave out the same rows without an FX rate;
`byCurrency` is unconverted, and its `fxMissing` flag looks only at that year's rows, while the
top-level `fxMissingCurrencies` stays lifetime, as `total` and `byYear` do). Any other `year` value is a 400 `invalid_year`.

## Fee kind on each transaction

Both paginated transaction lists put `feeKind` on every row: the kind of the first cost part
`feeParts` gives that row (the same classifier the report sums, through `rowFeeKind` in
`services/api/src/services/tx-core.ts`), or null when the row carries no cost. Only a loan's `fee`
leg that also books a `fees` of its own has two parts; its `feeKind` is `financing`. A draft
shows the kind it will have once confirmed.

The lists and their CSV export (`docs/transactions-export.md`) take `hasFees=true` (rows with any
cost; `1` also works, `false`/`0` is no filter) or `feeKind=<kind>` (implies `hasFees`); an unknown
kind or a non-boolean `hasFees` is a 400 `invalid_fee_kind`. A row matches a kind when **any** of
its cost parts has it, so a loan `fee` leg with its own `fees` matches both `financing` and
`other` (its `feeKind` label is `financing`), exactly the parts the report sums. The filter
combines with the other filters, and the list's `total` and summary follow it, as they follow
`type` or `year`. SQL narrows the candidates (a non-zero `fees` or a `fee` row); each candidate is
then classified by `feeParts` from the columns it reads. The matching ids go back into the list
query as one array parameter, so their number is not bounded by the driver's bind-parameter limit,
and a cached list page does not re-resolve them.

Two differences from the report are the list's own rules, not the classifier's: the list shows
drafts and archived rows (with their `status`; its summary counts confirmed rows only), which the
report leaves out; and an invest-only (cash-outside) portfolio's deposits and withdrawals are not
in its list, so a fee booked on one is counted in the report's `other` but has no list row.

## Amounts and currencies

- Every amount converts at **its own transaction date** (`getFxRatesForDates`, one load per
  request, the request's default provider — a read-scoped PAT reads cached rates only). That is
  the convention of the transaction list's summary (Invested/Proceeds), which is why the rule
  below holds.
- A row whose currency has no rate on its day is **left out** of every converted figure and its
  currency is in `fxMissingCurrencies` (always present). It still counts in `byCurrency`, which
  gives each transaction currency's costs **unconverted**, flagged `fxMissing`.
- Confirmed rows only (`normal`, `cash_neutral`), the set every derivation reads.

## Cost share of the amount traded

`traded` is the gross amount bought (`buy`, `savings_plan`) and sold (`sell`): quantity × price,
fees excluded. `tradingCostShare = (order + savingsPlan) ÷ traded.total`, a fraction, per year and
overall; **null when nothing was traded**, never 0.

## Not included (`notIncluded`)

Costs that transactions cannot show are listed, never estimated:

- `fund_ongoing_charges` — a fund's TER / ongoing charges, taken out of the fund's price.
- `bid_ask_spread` — the spread paid on each trade.
- `fx_conversion_markup` — a broker's markup on the exchange rate of a foreign trade.
- `costs_inside_the_price` — any cost already inside a booked price (an issue surcharge on a fund
  bought at its offer price, a gold dealer's buy/sell margin).

## Integrity

The `fees` golden ledger (`services/api/test/integrity/ledgers/fees.ts`) pins every figure,
the one-year breakdowns and each row's `feeKind`, and checks the per-year invariant above. The
rule `FEES_TRADING_PARITY` (`docs/integrity.md`) checks that `order + savingsPlan` equals the fees
the transaction summary folds into Invested and Proceeds, for the aggregate and every portfolio.

Not exposed over MCP yet (#1419).
