# Financed gold purchases (cicilan)

A financed gold purchase (a Galeri 24 cicilan contract) is imported once from the contract
PDF/screenshot. The import writes the gold purchase, the loan drawdown and the installments
that were already due; the rest of the repayment schedule is kept in `loans.schedule` and
booked as it falls due.

## What a financed purchase contributes

A financed purchase contributes **the investor's own money only**. Borrowed money never counts
as a contribution, and the value nets the debt. On both boundaries:

- **Value** subtracts the outstanding principal (`liabilityBalances`: Σ `loan_drawdown.price` −
  Σ `loan_repayment.price`, every repayment, linked to a loan or not), through `netWorthInputs`.
- **Contribution** counts the down payment on the contract date and each installment when it is
  paid. It never counts the borrowed principal.
- So **value − contribution = the asset's gain − the financing costs paid** (the margin in each
  repayment, the admin fee, less any discount). Financing costs are a cost, never return.

How the booked rows give this (a contract books a `buy` of the full price, a `loan_drawdown` of
the principal, an admin `fee` leg and a negative `fee` leg for a discount, all with the contract's
`loanId`, and a `loan_repayment` per installment, principal in `price` and margin in `fees`):

| Row                                      | Cash outside (`cashCounted: false`)                                        | Cash inside (`cashCounted: true`)                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `buy` (full purchase price, with fees)   | contributes its gross cost, as any buy                                     | not a contribution: cash already inside becomes gold                                              |
| `loan_drawdown`                          | **subtracts** its principal, so the contract date nets to the down payment | not a contribution: cash and an equal liability arrive                                            |
| `loan_repayment` (principal + margin)    | contributes principal + margin on its date                                 | not a contribution: cash pays the liability (principal) and the margin (a cost, out of the value) |
| loan `fee` leg (admin fee; discount < 0) | contributes its amount (a discount subtracts)                              | not a contribution: a cost paid from cash                                                         |

Cash outside, each financing leg counts at its cash amount (`−cashFlow`): the down payment and
every installment are paid from outside the boundary, the same as a buy. The margin and the admin
fee count too, for the same reason a buy's order fee is part of its contributed cost: money the
investor paid that buys no value, which is exactly what makes it show as a cost in value −
contribution. Leaving it out would report the gold's gain before financing. Cash inside, nothing
changes: the contribution stays deposits − withdrawals, the money for the down payment and the
installments crossed the boundary when it was deposited, and the margin and fees leave the value
through the cash balance.

- **Selling the financed asset** (cash outside) takes its financing costs out with the shares: the
  margin and loan fees paid sit in that instrument's average-cost pool next to the purchase price
  (cost, not quantity), so a sale's cost-of-sold carries them out pro rata, as it does a buy's order
  fee. A full exit leaves nothing contributed, the same as an unfinanced one. Cash inside they never
  enter the pool: they left the value through cash and were never contributed.
- **Total-paid cost basis** in the holdings summary and trade log follows the shares. A sale
  moves its pro-rata share of financing from the open basis to the cost of the sale, reducing
  realized gain by that amount. A transfer out removes the same proportion without realizing
  a gain or loss. Splits change the share count used for that proportion. A charge booked
  while no shares are held goes directly against realized gain. Purchase-price and tax
  calculations continue to use the purchase basis.
- **A skipped installment** books no repayment: nothing is contributed and its principal stays in
  the liabilities. Restoring it books it again, and it contributes on that date.
- **An early payoff** is one repayment: the remaining principal plus the optional fee contribute on
  the payoff date (cash outside) and the liability drops to 0. Undoing it removes both.
- **A repayment recorded by hand** counts the same, linked to a loan or not: it reduces the
  liabilities, so it is contributed.
- **XIRR** (cash outside, `boundaryFlowsAt`) takes the same rows at the same `cashFlow` amounts:
  the drawdown in, the repayments and fee legs out. `totalReturnPct` nets them into the
  contributed total and never counts the drawdown as money received.
- **TWR** is unchanged: the securities sleeve's return (`buildDailyValueFlows`) measures the asset,
  whatever paid for it. The `buy` is a flow at its cost and the loan legs don't touch market value.

The rule lives in `packages/core/src/contributions.ts` (`isFinancingLeg`, used by
`walkOutsideDays`) and in `services/api/src/routes/transactions/shared/flows.ts`. Golden ledgers:
`services/api/test/integrity/ledgers/financed-purchase.ts`.

## How installments get booked

`bookDueInstallments` (`services/api/src/services/loan-installments.ts`) runs daily (00:15)
and books every due installment as a `loan_repayment`: the principal (`pokok`) in `price`,
the financing margin (`sewaModal`) in `fees`, with the `loan:<loanId>:inst:<n>` externalId.

Each booked repayment names the schedule installment it settles in
`transactions.installment_n`. That explicit mapping is what "paid" means everywhere —
the job, the Gold report (`summarizeGoldPlan` in `packages/core/src/gold.ts`) and the loan
balance all agree on it. A repayment with no installment number (an early payoff, or a lump
sum recorded against the loan) still reduces the balance but never marks an installment paid
and never stops a scheduled one from being booked.

A repayment recorded by hand today can't be linked to a loan (tracked in #955), so it carries
no installment number: it reduces the net-worth liabilities, but it neither marks an
installment paid nor stops the next scheduled one from being booked.

## Departing from the schedule

All of this is on the Gold report's plan card.

- **Skip an installment** (row ⋯ menu). The row is flagged `skipped` in `loans.schedule`, any
  repayment already booked for it is removed, and the job never books it. Its principal
  **stays owed** — the loan balance doesn't drop — until you restore the installment (it is
  booked again immediately if it is already due) or pay the loan off.
- **Deleting an auto-booked installment is the same as skipping it.** Deleting the repayment
  from the transactions list flags its schedule row, so the next daily run doesn't re-book it.
  Restore it from the plan card.
- **Deleting every transaction linked to a contract removes the contract.** If other linked
  rows remain after you delete the drawdown, the contract stays visible and the job pauses
  installment booking until a drawdown is linked again.
- **Pay off early.** One repayment settles the remaining principal on the chosen date (plus
  an optional fee, e.g. a penalty or the remaining margin), and `loans.closed_at` is set.
  A closed loan books nothing more; installments not paid on their own show as _Paid off_.
  The date can't be in the future or before the last booked repayment. **Undo payoff**
  removes that repayment and resumes the schedule (past-due installments are booked again
  straight away). Deleting the payoff repayment by hand reopens the loan too.

## Manual repayments

A repayment recorded by hand (Add transaction → Cash → _Loan repayment_, offered when the
portfolio has an open loan) can be **linked to a loan and, optionally, one installment**
(`loanId` / `installmentN` on the transaction payload). Linked to an installment, it counts as
that installment's payment: the plan card shows it paid and the job never books it. Linked to
the loan alone, it reduces the loan's balance without settling a particular row.

- The loan must belong to the portfolio (`loan_not_found`), be open (`loan_closed`) and share
  the repayment's currency (`currency_mismatch`); the installment must exist in the schedule
  (`installment_not_found`) and have no other repayment (`installment_already_paid`).
- Paying a **skipped** installment clears its skip flag.
- Editing keeps the link unless the payload changes it (omit the fields to leave it alone,
  `null` to unlink). Re-pointing or unlinking a repayment leaves the old installment unpaid —
  it is _not_ marked skipped — so the job books it if it is due. Changing the type away from
  a loan repayment drops the link.
- The link of a repayment the schedule booked itself (`loan:<id>:inst:<n>` / `…:payoff`) is
  fixed (`loan_link_locked`); its amounts stay editable.

## API

All routes are under `/portfolios/:portfolioId/loans/:loanId` and scoped to the portfolio's
owner.

| Method & path                 | Does                                                         |
| ----------------------------- | ------------------------------------------------------------ |
| `POST installments/:n/skip`   | Skip installment `n` (idempotent).                           |
| `DELETE installments/:n/skip` | Restore it.                                                  |
| `POST payoff`                 | Body `{ date: "YYYY-MM-DD", fees?: "…" }` → `{ principal }`. |
| `DELETE payoff`               | Undo an early payoff.                                        |

`GET /portfolios/:portfolioId/loans` lists the portfolio's loans with each installment's
status (`paid`, `skipped`, `overdue`, `upcoming`, `closed`) — the feed for the repayment
form's loan picker.

Errors are `{ error: code }`: `loan_not_found`, `installment_not_found`, `loan_closed`,
`loan_not_closed`, `payoff_in_future`, `payoff_before_last_repayment`, `nothing_outstanding`; linking a manual
repayment adds `currency_mismatch`, `installment_already_paid` and `loan_link_locked`.

## Data

- `transactions.installment_n` (smallint, nullable) — the installment a `loan_repayment`
  settles. The migration backfills it from the externalId for job-booked rows and, for
  import-booked rows, against the earliest installments no repayment covers yet (what the old
  count rule showed as paid).
- `loans.closed_at` (date, nullable) — the early-payoff date.
- `loans.schedule[].skipped` (boolean, optional) — the skip flag.
