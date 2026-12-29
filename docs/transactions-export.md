# Transactions export (CSV)

`GET /portfolios/:portfolioId/transactions/export` (one portfolio) and
`GET /networth/transactions/export` (all of the caller's portfolios) stream **every** transaction the
matching list route shows (`/portfolios/:id/transactions`, `/networth/transactions`) for the same
query parameters, as a CSV file. Activity's **Export CSV** button calls them with the list's current
filters, so the file holds every matching row, not only the loaded page.

- **Same rows as the list.** The filters are the list's own (`listFilterConditions` in
  `services/api/src/routes/transactions/list.ts`, shared by both): `type` (`buy`, `sell`,
  `income`), `year`, `q` (search), `instrumentId`, `ids`, `status=draft`, and the fee filter
  `hasFees=true` / `feeKind=` (`docs/fees.md`). Each portfolio's cash
  boundary applies as in the list: a cash-outside (invest-only) portfolio's confirmed and
  archived deposits and withdrawals are not in its ledger view, so they are not exported either
  (except by an explicit `ids` lookup, which the list also answers whatever the boundary;
  `draft` cash rows stay visible in the list and are exported with `status=draft`). Drafts and
  archived rows the list shows are exported, with their `status`. Pagination parameters are ignored: the
  export is every matching row.
- **One account holder.** `GET /networth/transactions/export?holderId=` narrows the export to
  that holder's portfolios, each with its own cash boundary. A holder that is not the caller's is
  a 404 (`holder_not_found`).
- **Scope and auth.** Owner-scoped like the lists (`requirePortfolio`; the all-portfolios export
  reads only the caller's portfolios). A read-scoped token may read it. Rate-limited to 10 a minute.
- **Format.** `text/csv; charset=utf-8`, served as an attachment
  (`transactions-<YYYY-MM-DD>.csv`), `cache-control: no-store`.
  - UTF-8 with a byte order mark, so spreadsheet apps read it as UTF-8.
  - RFC 4180: CRLF line ends, a cell holding a comma, a quote or a line break is quoted, and
    quotes are doubled.
  - **Formula guard:** a cell starting with `=`, `+`, `-`, `@`, a tab or a carriage return gets a
    leading apostrophe, unless it is a plain number (a negative amount stays a number).
- **Columns:** `date` (ISO 8601, UTC), `type`, `portfolio` (its name), `symbol`, `isin`, `name`
  (the instrument's), `quantity`, `price`, `currency`, `fees`, `tax` (as recorded; empty when
  none), `amount`, `source`, `external_id`, `note` (the transaction's description), `status`.
  - `quantity`, `price`, `fees` and `tax` are the stored decimal strings, never rounded or
    formatted.
  - `amount` is the row's signed cash effect in its own currency, `cashFlow`'s figure as a plain
    decimal (never exponent form): a buy is negative, a sell is net of fees and tax, a
    `cash_neutral` (reward-funded) row moves only its fees. A draft or archived row, which
    `cashFlow` zeroes, shows what it would move once confirmed; its `status` says it doesn't
    count.
- **Errors.** The first page is read before the response starts, so a failing query is a 500,
  not a truncated file. A malformed `instrumentId` is a 400 (`invalid_instrument_id`).
- **Streaming.** Rows are read newest first in keyset pages of 500 on `(executed_at, id)`
  (`csvStream`, `services/api/src/services/transactions-csv.ts`). The next page is read only when
  the client has taken the previous one, so a large ledger never sits in memory.

The typed client's `exportTransactionsCsv({ portfolioId?, holderId?, …filters })` returns the file as a Blob.
Not exposed over MCP: an assistant reads transactions through `search_transactions`.
