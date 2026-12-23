# Contributions export (CSV)

`GET /networth/contributions/export?holderId=` (every portfolio, or one account holder's, in the
display currency) and `GET /portfolios/:portfolioId/contributions/export` (one depot, in its base
currency) return the monthly contributions behind Reports › Savings as a CSV file, so the web does
not derive any of these figures itself.

- **Scope and auth.** Owner-scoped: a foreign `holderId` is a 404 (`holder_not_found`), another
  user's portfolio is a 404. A read-scoped token may read it, from cached FX rates only.
  Rate-limited to 10 a minute.
- **Format.** `text/csv; charset=utf-8`, served as an attachment
  (`contributions-<YYYY-MM-DD>.csv`), `cache-control: no-store`. UTF-8 with a byte order mark,
  CRLF line ends, and the quoting and formula guard of `docs/transactions-export.md`.
- **Columns**, in order:
  - `month` (`YYYY-MM`);
  - `net_contributed`: the scope's net contributed in the month, the `series` of
    `/networth/contributions`;
  - `cumulative_net_contributed`: its running sum;
  - `value`: the scope's net worth at the month's last snapshot (the series of
    `/networth/history`: a depot without a snapshot on that day keeps its last one). Empty when
    the month has no snapshot, never 0;
  - `currency`;
  - one `net_contributed:<depot name>` column per depot in scope, ordered by name, then id. The
    one-depot file has its single depot column too. A name a spreadsheet would read as a formula
    gets an apostrophe after the colon.
- **Rows.** Every month from the first month of the scope's `series` through the current month,
  ascending; a month without contributions has `0`. No contributions at all: header and notes
  only. Amounts are plain decimal strings, never rounded or in exponent form.
- **Boundary.** Each depot is counted on its own cash boundary (`cashCounted`), as in
  `/networth/contributions`, so a column never mixes the two. `net_contributed` is the sum of the
  depot columns when no rate is missing.
- **Missing FX rate.** Never 1:1. The scope columns exclude what `/networth/contributions` and the
  snapshot series exclude; a depot with a currency lacking a rate has **empty** cells in its own
  column for every month. The currencies are in the `x-fx-missing-currencies` header and on a note
  line.
- **Note lines.** After the rows, lines starting with `#`, written raw: the basis (net contributed
  at today's FX rate, value at the snapshot's own rate) and, only when rates are missing, the
  currencies.

The typed client's `exportContributionsCsv({ portfolioId?, holderId? })` returns the file as a
Blob. Not exposed over MCP.
