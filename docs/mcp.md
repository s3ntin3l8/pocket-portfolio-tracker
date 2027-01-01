# AI assistant access (MCP)

Pocket exposes a [Model Context Protocol](https://modelcontextprotocol.io) endpoint so an AI
assistant (Claude Code, Claude Desktop, any MCP client) can read and explain your portfolio. It is read-only,
except that a **write-scoped** credential also gets `propose_transactions`, which only ever creates drafts for you
to confirm (see `docs/assistant.md`).

- **Endpoint:** `POST /mcp` on the API (Streamable HTTP, stateless, JSON responses). `GET`/`DELETE` answer 405.
- **Protocol:** MCP `2026-07-28` (`server/discover`, per-request `_meta` envelope; `@modelcontextprotocol/server`,
  pinned exactly because its extension wiring is experimental). Older clients that open with the `initialize` handshake
  (`2025-11-25` and earlier, e.g. `mcp-remote`) are still served, statelessly, with the same tools, resource and
  prompts.
- **Auth:** a normal Bearer credential. For assistants, create a **read-only personal access token** in
  Settings › Assistant and access. A read-scoped token may call `/mcp` even though it is a `POST`
  (`config: { scope: "read" }` on the route — see `plugins/auth.ts`); everything a tool does goes back through
  the API in-process and is gated like any other request. A read-only token never fetches quotes for your
  holdings' valuation, so it sees prices as of the last scheduled refresh.
- **Reachability in the Docker prod stack:** the API has no public ingress by default (the browser goes through the
  web app's same-origin proxy, which drops a client `Authorization` header), so `https://<web-host>/mcp` answers with a
  redirect/404 from the web app until you opt in. Enable the commented-out `api` block in your gitignored
  `docker-compose.prod.override.yml` (template: `docker-compose.prod.override.example.yml`): a path-scoped Traefik router
  that exposes only `/mcp` and `/.well-known/oauth-protected-resource*`; every other API route stays internal. Then
  `POST /mcp` without a credential should answer `401` with a `WWW-Authenticate` header.
- **Transport security:** the token is a bearer credential — always use an `https://` API address. (TLS normally terminates at the reverse proxy, so the API itself does not enforce it.)
- **Tools:** the 25 read-only tools in `packages/ai-tools` (portfolios, net worth, summary, holdings, transaction
  search, value history, income, contributions, tax, targets/drift, insights, instrument lookup, plus those below),
  `propose_transactions` for write-scoped credentials, the `pocket://glossary` resource, three prompts
  (`monthly_review`, `tax_year_check`, `rebalancing_plan`) and, for 2026-07-28 clients, four [skills](#skills). The
  in-app assistant uses the same tool set.

  | Tool                          | What it adds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
  | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `get_fees`                    | Recorded investment fees by kind, year, portfolio, instrument and currency, plus the trading cost share and costs Pocket cannot see. Optional `portfolioId`, `holderId` and `year`. For annual totals use the matching `byYear` row. See [Fees and costs](fees.md).                                                                                                                                                                                                                                   |
  | `get_income` + `eventsYear`   | The individual dividend and coupon payments of one calendar year (across portfolios, optionally one `holderId`; not combinable with `portfolioId`), instead of the statistics. Interest is only in the statistics.                                                                                                                                                                                                                                                                                    |
  | `get_rebalancing` + `newCash` | A what-if: a positive decimal string in the display currency, split buy-only over the under-target buckets in proportion to their target weights (`GET /networth/rebalancing`, `GET /portfolios/:id/rebalancing`; core does the maths).                                                                                                                                                                                                                                                               |
  | `explain_tax_concept`         | Static, reviewed text for Vorabpauschale, Teilfreistellung, Basiszins, FSA, Sparerpauschbetrag and the loss pots. Regime-aware: a user on the Indonesian regime gets a "German regime only" caveat. No live rates or user figures; those come from `get_tax_summary`.                                                                                                                                                                                                                                 |
  | `get_tax_year_summary`        | The German figures for the tax return, per holder and year (`GET /networth/tax/summary`, `docs/tax.md` › "Year summary"): pots, Teilfreistellung, income by kind, tax withheld, foreign tax by country and the estimated tax split. Optional `year` and `holderId`; ids only, no holder or portfolio names.                                                                                                                                                                                           |
  | `get_fsa_allocation`          | Per-depot FSA allocated / used / remaining plus the holder's cap (ids only, no portfolio or holder names). `usedEur` / `taxableExcessEur` are the depot's own usage in EUR (`docs/tax.md` › Per-depot FSA usage; they don't sum to the holder's figure). Advisory: changing an allocation is a Settings action.                                                                                                                                                                                       |
  | `resolve_instrument`          | Instrument search / ISIN resolution (`GET /instruments/lookup`), up to 10 candidates. A read-only credential searches only stored instruments. A write-scoped credential searches market-data providers.                                                                                                                                                                                                                                                                                              |
  | `get_trades`                  | Round-trip trades with realized/unrealized P&L, dividends and total return per trade, plus realized and dividends by year (`GET /portfolios/:id/trades`, `GET /networth/trades`). Optional status, closing year, instrument, method and cost basis; up to 50 trades (newest first), the rest counted in `omitted`.                                                                                                                                                                                    |
  | `get_instrument`              | Identity, a downsampled price history (≤60 points, native currency) and the latest close. A read-only credential gets stored daily closes only, which may be sparse or empty. Fundamentals require a write-scoped credential.                                                                                                                                                                                                                                                                         |
  | `get_loans`                   | Financed-gold (cicilan) loans of a portfolio with each installment's status (`GET /portfolios/:id/loans`).                                                                                                                                                                                                                                                                                                                                                                                            |
  | `get_savings_plans`           | Detected Sparplan stats for a portfolio or all (`/portfolios/:id/sparplan`, `/networth/sparplan`).                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `list_imports`                | The 20 most recent imports with parser, status (draft = awaiting confirmation) and row count, plus unmapped broker event types. No filenames or document links.                                                                                                                                                                                                                                                                                                                                       |
  | `get_anomalies`               | Ledger data warnings (oversell, negative cash, missing transfer basis, reconciliation gaps) for a portfolio or all.                                                                                                                                                                                                                                                                                                                                                                                   |
  | `explain_import_duplicates`   | Which drafts of an import were flagged as likely duplicates (`GET /imports/:id`, so no write-scope change) and what `enrichment` vs `duplicate` mean.                                                                                                                                                                                                                                                                                                                                                 |
  | `check_integrity`             | Runs the analysis-integrity invariants over the caller's own data (`GET /me/integrity`, `docs/integrity.md`) and returns what broke: rule, scope, expected vs actual. Evidence that two figures disagree, not a verdict on which is wrong; the model reports it as given and never recomputes. Up to 20 findings (taken across rules, so one noisy rule cannot hide another) plus a per-rule count, and `abstentions`: where a rule skipped data, which is not a pass. Can be slow on large accounts. |

The German tax year summary (`GET /networth/tax/summary`, `docs/tax.md` › "Year summary") is the
`get_tax_year_summary` tool. The fees report (`GET /networth/fees`, `docs/fees.md`) is available through `get_fees`. The year ledger (`GET /networth/years`, `docs/years.md`) is not exposed either: each of its figures is already reachable through the tool for its source.

`GET /imports/unmapped-types` is where `list_imports` gets its unmapped broker event types: the
signed-in user's own event types that reached the importer but have no mapping yet (TR
`unmapped_event_type` / `unparseable_event`, grouped by event type and message across their
non-discarded imports, most-frequent first). It has no screen in the web app by design — the
in-app assistant and the MCP `list_imports` tool read it — while the admin variant
`GET /admin/imports/unmapped-types` (all users, admin-only), which backs the Server box on the
Settings page and the Admin page's attention strip, is the one with a screen. Only
the signed-in user (`app.authenticate`), scoped to their own imports, may call it:

```bash
curl https://<your-pocket-api>/imports/unmapped-types \
  -H "Authorization: Bearer <token>"
```

## Skills

A 2026-07-28 client also gets Pocket's playbooks as **MCP skills** (`io.modelcontextprotocol/skills`): instructions the
model loads only when a request matches, instead of a prompt the user has to pick. They are the same playbooks as the
prompts (`packages/ai-tools/src/playbooks.ts`; `skills.ts` renders each one as a `SKILL.md` that also carries the
glossary rules), served from memory, so nothing is read from disk:

| Skill              | Does                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `monthly-review`   | Net worth, monthly change, income and biggest movers, with gain bases and at-cost/FX caveats. |
| `tax-year-check`   | FSA usage per holder and depot, realized gains, Vorabpauschale terms. Not tax advice.         |
| `rebalancing-plan` | Drift per bucket against the targets; the buy-only split for fresh cash.                      |
| `import-from-text` | Pasted trade text → `propose_transactions` → drafts to confirm and their link.                |

- **Where they show up:** in Claude Code as `/<server>:<skill>` (e.g. `/pocket:monthly-review`) and under `/skills`.
  Claude asks before a skill runs (unless an allow rule covers it) and asks again after the skill text changes.
- **Requirements (Claude):** a client that supports skills over MCP. As of 2026-11 that is Claude Code 2.1.331 or later
  on a Pro/Max/Ultra login; on Team/Enterprise an owner has to turn on "Skills over MCP" (source: the "Skills" section
  of [Claude Code's MCP docs](https://code.claude.com/docs/en/mcp); re-check there, it changes). A client on an older
  protocol gets no skills and keeps the prompts.
- `import-from-text` needs a write-scoped credential; on a read-only one the skill tells the model to say so and stop.

## Connect

```bash
# Claude Code
claude mcp add --transport http pocket https://<your-pocket-api>/mcp \
  --header "Authorization: Bearer <token>"
```

```jsonc
// Claude Desktop: claude_desktop_config.json (via the mcp-remote bridge)
{
  "mcpServers": {
    "pocket": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote@0.14.3",
        "https://<your-pocket-api>/mcp",
        "--header",
        "Authorization: Bearer <token>",
      ],
    },
  },
}
```

## Connect claude.ai / mobile (OAuth)

claude.ai's custom connectors (and the Claude mobile apps) sign in with OAuth instead of a pasted token. Pocket does
not run an authorization server: **Authentik** is the server, Pocket only verifies the tokens it issues. This needs
Authentik; deployments on local email/password auth use a personal access token with Claude Code / Desktop instead
(an authorization server for those is [#970](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/970)).

1. **Authentik provider.** Create an OAuth2/OpenID provider (confidential client) with the redirect URI
   `https://claude.ai/api/mcp/auth_callback` and the scopes `openid`, `email`, `profile`. Use the same signing key and
   the same _subject mode_ as Pocket's main provider so the connector resolves to the same Pocket user. Note the
   client ID and secret.
2. **Write access (optional).** Add a scope mapping named `pocket:write` and select it on the provider to let the
   connector use the [draft-only write tool](#draft-only-write-tool). Leave it out and the connector is read-only.
   Mind what it grants: the token is audience-bound to the connector, not to `/mcp`, so a write-scoped token is as
   powerful as a write personal access token on every REST route (the _tools_ only offer drafts, the bearer can do
   more if it leaks). Grant it only if you want that.
3. **Authentik application.** Create an application for the provider (e.g. slug `claude-connector`) and **bind the
   group/policy of people allowed to connect** — treat that binding as required, not optional. A connector token acts
   only for a user who already has a Pocket account (it never creates one: `401 account_required` until they have
   logged in to the web app once).
4. **Pocket.** Set (see `.env.example`):

   | Variable                 | Value                                                                                                                                                             |
   | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `AUTHENTIK_MCP_AUDIENCE` | the connector provider's **client ID** (Authentik puts it in the token's `aud`)                                                                                   |
   | `AUTHENTIK_MCP_ISSUER`   | that provider's issuer, e.g. `https://auth.example.com/application/o/claude-connector/` (it contains the application slug, so it differs from `AUTHENTIK_ISSUER`) |
   | `PUBLIC_API_URL`         | the public origin of the API, e.g. `https://api.example.com`                                                                                                      |
   | `MCP_WRITE_SCOPE`        | optional; default `pocket:write`                                                                                                                                  |

   `/mcp` and `/.well-known/oauth-protected-resource` must be reachable from the internet at that origin's root.

5. **claude.ai.** Settings → Connectors → _Add custom connector_ with `https://api.example.com/mcp`. If your Authentik
   does not offer dynamic client registration, open _Advanced settings_ and enter the provider's client ID and secret.

How it works: an unauthenticated `POST /mcp` answers `401` with
`WWW-Authenticate: Bearer resource_metadata="<PUBLIC_API_URL>/.well-known/oauth-protected-resource/mcp"`; that document
(RFC 9728) names the Authentik issuer as the authorization server, and the client runs the OAuth flow there.

A connector token is treated **like a personal access token**: read-only unless it carries `MCP_WRITE_SCOPE` (the
`scope` or `scp` claim), accepted on the same routes, **never admin**, and — like a PAT — it cannot mint tokens or
change the password (`interactive_session_required`). It is verified against the connector's own issuer and audience;
a token for any other audience is rejected, and a connector token is not accepted as a web login or vice versa. Because
the two providers share a signing key, the **audience is the only separation** between the paths: never reuse the
connector's client ID as `AUTHENTIK_AUDIENCE`, and keep the two providers' client IDs distinct.
Without `AUTHENTIK_MCP_AUDIENCE` none of this is active and `/mcp` stays PAT-only.

## Design rules

- **The model narrates; it never computes.** Tools return figures derived in `packages/core` with their
  qualifiers (gain basis, `valuedAtCost`, `fxMissingCurrencies`, `cashCounted`). The glossary is sent as the
  server `instructions` so clients put those rules in the model's context.
- **Redaction at the boundary.** Every tool output is deep-stripped of sensitive keys (account numbers, IBANs,
  user ids, credentials), holder names are replaced by ids, transaction memos are not returned, and IBAN-shaped
  text is scrubbed (`packages/ai-tools/src/redact.ts`).
- **Failures are data, not exceptions:** a failing call returns `{ error, status }` (flagged `isError`), never the
  response body or a stack.
- A tool call counts against the per-verified-credential rate limit (or per client IP until the token
  has verified) once for the outer `/mcp` POST and once for each in-process API call (up to three
  for `get_instrument`). An inner 429 comes back to the model as a tool error.
  Authentication stamps the token's `lastUsedAt`.
- Tool ids are validated as GUIDs, so a tool argument can never steer a call to another endpoint.
- `mcp-remote` is a third-party bridge fetched by `npx`; the snippet pins a version — review it before bumping.

The in-app chat uses the same tools: see [`assistant.md`](assistant.md).

## Draft-only write tool

A **write-scoped** token is also offered `propose_transactions` (a read-scoped token never sees it). Give the model a
pasted broker email or contract note and it extracts the trades and calls the tool (`POST /imports/propose`):
**nothing is booked**. What it creates depends on what the server knows:

- **A known depot** (the call's `portfolioId`, else your only one) and no likely duplicate: the drafts are written as
  `status: "draft"` transactions and wait in Activity (`materialized: true`, `transactionIds`, `reviewPath` =
  `/transactions?scope=p:<id>&status=draft`). Confirming there applies the draft gates (an inbound transfer needs its
  cost basis).
- **Otherwise** (no depot, a likely duplicate, a row already holding the same content id, or a failed write): a
  **draft import** only (`materialized: false`, `reviewPath` = its review page), confirmed in the normal import review
  screen, which applies every gate (account mismatch, inbound-transfer cost basis, cross-source duplicate
  acknowledgement).

A repeat of a proposal whose rows no longer wait answers with the unfiltered `/transactions?scope=p:<id>`, and
`transactionIds` leaves discarded rows out.

The result also carries `reviewUrl` when `PUBLIC_WEB_URL` is set; the model hands you that link.

- **Which portfolio (2026-07-28 clients):** when the call names no `portfolioId`, the client declared form
  elicitation, and the user has two or more portfolios, the server first asks the user to pick one (an
  `elicitation/create` form, sent as an `input_required` result; nothing is written in that round). The options carry
  only the portfolio name and broker, as `list_portfolios` already shows. **Accept** assigns the draft to that
  portfolio (the answer is re-validated like a direct argument, and the API refuses a portfolio that isn't the
  caller's); **decline** creates the unassigned draft as before; **cancel** creates nothing (an `isError` result saying so). Older
  clients, clients without form elicitation and single-portfolio users get today's behaviour. Deciding to ask costs one
  inner `GET /portfolios`, so a `propose_transactions` call without a `portfolioId` counts one more request against the
  credential's rate limit; if that listing fails, the call goes ahead without asking. Lives in `routes/mcp-elicit.ts`, not in
  `createTools`, so the in-app assistant is unaffected.
- The tool is annotated `readOnlyHint: false, destructiveHint: false, idempotentHint: true`; every other tool stays
  `readOnlyHint: true`.
- A proposal carries only trade fields (`action`, instrument identifiers, `quantity`, `price`, `fees`, `currency`,
  `executedAt`, …), at most 100 per call. Fields that steer the import — `externalId`, `taxComponents`, `confidence`,
  `attention` — are rejected; the server sets them. Confidence is a fixed 0.5.
- Dedup: the same proposal is the same import and never writes twice (`alreadyExists` while a draft still waits,
  `alreadyConfirmed` once none does and one is booked, `alreadyDiscarded` when you discarded them); drafts that match
  something already booked are flagged as likely duplicates, stay an import draft, and confirm blocks them until
  acknowledged. A proposal counts as a
  **manual** entry (parser `ai`, source `manual`), never as a document, so it can only ever be a _duplicate_ of a
  committed row from another source, never an _enrichment_ of it.
- Not covered: corporate actions (see [#969](https://github.com/s3ntin3l8/pocket-portfolio-tracker/issues/969)).
