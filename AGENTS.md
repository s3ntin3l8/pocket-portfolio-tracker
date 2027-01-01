# AGENTS.md — Pocket (monorepo)

Personal portfolio tracker (English/Indonesian language support) that imports transactions
from **screenshots** (LLM vision), **CSV/PDF** (broker-specific parsers: DKB, IBKR, Trade
Republic, Coinbase), and direct broker sync (**Trade Republic** push-approval, **Interactive
Brokers** Flex token-pull), tracking **equities, gold, bonds, mutual funds (reksa dana), and
cash** with live IDX prices and a real-time gold ticker.

Users, positioning, product principles and the accessibility bar live in `PRODUCT.md`; read it
before planning UI or product work (it is also the Impeccable design skill's product context).

<!-- mullion:briefing:start -->

This repo's domain invariants live in `.claude/skills/pocket/SKILL.md`: the cash boundary, the three separate transfer valuations, missing-FX and missing-price handling, derived-never-stored figures, tax switches, import drafts, auth scopes, response contracts and URL view state. Read it before you change `packages/core`, `services/api` or `apps/web`, or plan work that touches money, performance, tax or imports. To review a diff, delegate to the `pocket-reviewer` agent (`.claude/agents/pocket-reviewer.md`). It applies that skill as its checklist and reports only verified findings.

## Workflow Conventions

- Never commit directly to the default branch. Always branch and open a PR.
- Branch off the latest remote default branch, never off your local one: `git fetch origin && git checkout -b <branch> origin/<default>`. A local default branch is routinely stale, which is what makes a PR show up as "out-of-date with the base branch" the moment it's opened.
- Work in a dedicated worktree per branch, under `.wt/<name>` (the branch name with `/` replaced by `-`, so the directory stays flat), off the latest remote default branch: `git fetch origin && git worktree add .wt/<name> -b <branch> origin/<default>`. A fresh worktree does not inherit installed dependencies — reinstall them there before testing or building.
- Commit and PR titles need a Conventional Commits prefix (`feat:`, `fix:`, `chore:`, ...).
- Squash-merge PRs — the PR title becomes the commit message on the default branch.
- Require green CI before merging.
- Run a self-review pass on your own diff before declaring done.

  Request an automated/bot review through the review relay (`mullion review`, or the `request_review` tool) — once after opening the pull request, and again per head commit after pushing fixes for a changes-requested review, then wait for it. A review comment that mentions the review bot is for humans, not agents; if no relay is set up, tell the human instead. One review per pull request at a time: a review that is already running is not re-requested — the request is refused with its run id, and that refusal is the answer, not an error to retry: wait for it, or stop it with stop_review. A review takes 10-30 minutes; check review_status once instead of asking again. After pushing fixes for a changes-requested review, ask again only when no review is in flight. Once the review bot has approved, apply its remaining suggestions and push without requesting another review, even though the head moved: small targeted fixes do not change the verdict, and re-reviewing them only breeds more nits. Never re-trigger a review with an @mention of the review bot: that path is for humans, and it queues another round behind the running one.

- Fixing the code is not enough to address review feedback — reply to each inline comment via the GitHub API, then resolve the thread via the GraphQL `resolveReviewThread` mutation, rather than pushing a silent fix. Reply with `gh api repos/{owner}/{repo}/pulls/<pr>/comments/<comment_id>/replies -f body="…"`; resolve with `gh api graphql -f query='mutation { resolveReviewThread(input: {threadId: "<thread_id>"}) { thread { isResolved } } }'`, taking the thread id from a `reviewThreads` query on the pull request, not from the REST comment id.
- File a tracked issue for anything a plan defers, blocks, or descopes, and link it from the PR (using the repository's issue template if it has one) — a footnote in a plan doc is not a durable record. Write each one as a spec an agent can implement on its own (scope, acceptance criteria), not as a note. Title it the way this repo titles commits and PRs, reusing its existing scope names rather than coining new ones; attach it as a sub-issue to the matching open epic when one exists; and set GitHub's `blocked_by` dependency where one issue cannot start before another closes.
- After a merge, delete the local and remote branch and remove any associated worktree.
- Before pushing, run the full lint/typecheck/test/format gate.

<!-- mullion:briefing:end -->

## Repo specifics

- **File size:** no tracked `.ts`, `.tsx`, `.py` or `.sql` file (tests included) may exceed 1200 code lines (blank and comment-only lines excluded). The shared [`filelength`](https://github.com/s3ntin3l8/filelength) tool enforces it as a ratchet: files already over are recorded in `.filelength-baseline.json` at their current size and may only shrink, so **new code goes in a sibling file** and a baseline entry is never raised. After a split run `make file-length-update` to lower or drop the entry. The check runs as the `filelength` pre-commit hook, `make file-length` (needs Go) and the `File length` CI job, which also refuses an added or raised entry. Generated code, `.d.ts` files and `node_modules` are not measured.
- **Full gate before pushing:** `npm run lint && npm run typecheck && npm run test:coverage && npm run format:check`.
  - `test:coverage` enforces the 70% coverage gate locally; plain `npm test` does not.
  - `npm run format` fixes a failing `format:check`.
  - `make install-hooks` installs the git hooks. pre-commit runs detect-secrets, Prettier and ESLint; pre-push runs the tests and typecheck.
- **Releases:** Release Please builds versions and `CHANGELOG.md` from the squash-merge commit subject, which is the PR title. An unprefixed title silently drops the change from the changelog, and commit subjects are copied into `CHANGELOG.md` permanently.
- **PR descriptions (and commit messages) stay generic.** No personal/account-holder
  names and no private account specifics (depot/account numbers, exact balances); keep
  them concise and high-level — describe the change and the class of problem, not the
  individual account that surfaced it.
- **Templates:** PRs use `.github/pull_request_template.md` and issues use `.github/ISSUE_TEMPLATE/issue-blueprint.md`. Fill them in rather than skipping them. A UI PR's description also gets a **Visual check** section, and every PR or issue that can change code carries a `visual-expect` marker (see Commands).
- **detect-secrets** checks against `.secrets.baseline`, in pre-commit and in CI on changed files. Secrets are matched by filename, hash and type, so editing a baselined file needs the baseline refreshed in the same change.
- **Extra checks for some changes:**
  - Schema change (`packages/db/src/schema/*.ts`): run `npm run db:generate --workspace @portfolio/db` and commit the migration under `packages/db/drizzle/`.
  - `services/api/python` change: run `npm run test:py --workspace @portfolio/api` (`make pytr-venv` creates `.venv-pytr`).
  - Web e2e: run `npm run build` first. The API resolves workspace packages from `dist/`, and a stale or missing `dist/` gives "column does not exist" / "cannot find module" errors.
- **Review bot:** Hermes (`.github/workflows/hermes.yml`) auto-reviews once when a PR opens, or when a draft is marked ready. `mullion/task-*` branches are excluded. Its `@s3ntin3l8-hermes` comment trigger is the human path.
- **Workflow files:** caller jobs that invoke reusable workflows with write scopes must declare a `permissions:` block, or the run fails at startup. The `visual.yml` check on UI PRs is advisory.
- CI internals (sharded coverage, caches, CodeQL gating, mention-triggered workflows) are in `CONTRIBUTING.md` › "CI internals". Read them only when you change `.github/workflows/`.

## Stack & topology

- **Monorepo:** npm workspaces + **Turborepo**. Node ≥26, ESM, TypeScript.
- **`services/api`** — **Fastify 5 + Drizzle (Postgres)**. The only thing that touches
  the DB; hosts auth, market-data jobs, screenshot/CSV/PDF import parsing, and broker
  sync (Trade Republic via vendored `pytr`, Interactive Brokers via Flex). Started from
  `s3ntin3l8/node-backend-template`. **Auth:** Authentik OIDC — `plugins/auth.ts`
  verifies Bearer JWTs (remote JWKS in prod, an injectable key in tests via
  `buildApp({ authKey })`), or a long-lived personal access token (`pt_`-prefixed,
  hashed at rest, `/me/tokens`, mutating methods blocked for read-scoped tokens, unless a route opts in with
  `config: { scope: "read" }` — a POST that is itself read-only, i.e. `/mcp`), or an **OAuth
  connector token** (claude.ai/mobile: a dedicated Authentik provider's own issuer + audience,
  `AUTHENTIK_MCP_AUDIENCE`; treated exactly like a PAT — read-only unless it carries
  `MCP_WRITE_SCOPE`, never admin, cannot mint tokens; `docs/mcp.md`);
  upserts the user by `sub`, and exposes the `app.authenticate` preHandler — every
  route scopes queries to `request.user`. **Routes** (`src/routes/*.ts`, one file per
  domain): `me` (profile + PATs; `POST /me/jobs/backfill` re-runs the caller's own price-history backfill, write-scoped, rate-limited, audited), `account-holders`, `portfolios`, `transactions`
  (also holdings/trades/tax/income/fees/years/allocation/forecasts/contributions — the largest
  route file), `corporate-actions`, `mergers`, `loans` (skip an installment / early payoff of a cicilan, `docs/loans.md`), `imports` (+`imports/parse`,
  `imports/confirm`), `documents`, `instruments`, `quotes`, `search`, `storage`,
  `targets` (+ the new-cash `/rebalancing` what-if), `tr`, `ibkr`, `preferences`, `mcp` (read-only MCP endpoint, protocol 2026-07-28 with the 2025 handshake still served; tools, glossary resource, prompts, and the same playbooks as MCP skills, see `docs/mcp.md`),
  `assistant` (in-app chat over SSE, see `docs/assistant.md`), `admin` (incl. `admin/ai`: the shared provider connections and the one provider + model per AI task — vision and chat — read per request from `ai_task_settings`; env vars only seed a task that has no stored setting, at startup; a task with none is off; the vision and chat tasks may each also have one fallback provider + model, tried once on a 429, 5xx or failed request (chat: only on the first provider call, before any answer text) — local or nothing: a local primary never falls back to a non-local provider, `docs/assistant.md`). Schema + migrations come from
  `@portfolio/db`; the API applies them at startup.
- **`apps/web`** — **Next.js (App Router) PWA**, Tailwind + shadcn/ui, **next-intl**
  (EN/ID). Talks to the API over HTTP (base URL is config-driven → Vercel-migratable).
  Includes an in-app assistant panel (`components/assistant/`, streams `POST /assistant/chat`: a docked
  sidebar from `md`, a full-screen page on phones, with a hand-off from Add transaction that sets the
  add intent and optional depot pin; model output is untrusted — Markdown never renders images or raw HTML; opt-in document attachments
  (`assistantAttachments`, write-scoped, draft-only) go to the chat provider unredacted and are never stored or logged;
  see `docs/assistant.md`).
- **`packages/*`** — `schema` (zod + types), `core` (holdings, cost basis, XIRR/TWR,
  contributions, tax DE/ID, trade-log, allocation/rebalancing, forecasting, corp-actions,
  FX — the domain logic derived from transactions, the source of truth), `db` (Drizzle
  schema/migrations), `market-data` (provider abstraction: IDX, gold spot/Antam,
  EODHD/Yahoo/OpenFIGI), `api-client` (typed client for the PWA), `ai-tools` (the
  MCP/assistant tool definitions and playbooks, built on `api-client`).
- **Infra:** Supabase Cloud (Postgres + Storage) to start; **Authentik** (OIDC) for
  auth; self-host on Proxmox is the exit path. Local dev via `docker-compose.yml`
  (Postgres + MinIO + optional Ollama, project `pocket-dev`) — deliberately a separate
  compose project from `docker-compose.prod.yml` (project `pocket-portfolio-tracker`,
  the deployed `api`+`web` stack, pull-only — both images come from GHCR rather than
  being built on the deploy host; `make prod-build` is the escape hatch for testing
  unmerged changes locally), so a bare `docker compose` in the repo root can never
  see or touch a live deployment. `docker-compose.prod.yml` is host-agnostic (no ingress);
  the per-host Traefik labels / `proxy` network (and the optional public `/mcp` router) live in a
  **gitignored** `docker-compose.prod.override.yml` (template:
  `docker-compose.prod.override.example.yml`) that the Makefile layers on — `make prod` refuses
  to run without it unless `FORCE=1`. Always invoke the prod stack via `-f docker-compose.prod.yml
-f docker-compose.prod.override.yml --env-file .env.prod` (or `make prod`/`prod-build`/`prod-down`/
  `prod-logs`/`prod-ps`) — never add a `name:` to any compose file (the override included) without
  checking them together. The optional Postgres add-on `docker-compose.selfhost.yml` is layered on
  every `make prod*` target only with `SELFHOST=1` (`docs/self-hosting.md`).

## Commands

Run from the repo root (Turborepo fans out across workspaces):

| Command             | Does                                                        |
| ------------------- | ----------------------------------------------------------- |
| `npm ci`            | Install deps as locked (`npm install` only to change them). |
| `npm run dev`       | Run all `dev` tasks (API watch + Next dev).                 |
| `npm run build`     | Build every workspace.                                      |
| `npm run lint`      | ESLint across workspaces.                                   |
| `npm run typecheck` | `tsc --noEmit` across workspaces.                           |
| `npm test`          | Vitest across workspaces.                                   |
| `npm run format`    | Prettier write.                                             |

Target one workspace with `--workspace @portfolio/<name>` (e.g.
`npm run dev --workspace @portfolio/api`). DB: `npm run db:generate --workspace
@portfolio/db` after editing the schema (`packages/db/src/schema/*.ts`); `npm run
db:seed --workspace @portfolio/api` to seed.

**Dev via `make`** (wraps the npm scripts above, plus dev-only setup): `cp .env.example
.env` defaults `DATABASE_URL` to embedded PGlite and `STORAGE_PROVIDER` to local-folder
storage — no Docker, no Authentik (`DEV_AUTH_TOKEN` bypasses login). `make dev-setup`
(builds the workspace packages, symlinks `.env` into `apps/web/`, then seeds the demo dataset) once, then `make dev`.
`make dev-reset` wipes the PGlite dev DB + local storage; `make seed-demo` refuses to run
against a non-`pglite://` `DATABASE_URL` unless `FORCE=1` (it deletes/reinserts rows by
email plus global instrument rows by symbol). `make services` starts real local Postgres +
MinIO instead, for Postgres-parity dev. To exercise local email/password auth instead of
the `DEV_AUTH_TOKEN` bypass: set `AUTH_LOCAL_SECRET`, comment out `DEV_AUTH_TOKEN`, then
either `make seed-demo-login SEED_DEMO_PASSWORD=changeme` or just visit `/` — with zero
users in the database it shows a first-run "create your admin account" form
(`POST /auth/local/setup`, closes itself once any user exists). See README's
"Self-hosting without Authentik" for the self-host-focused version of this.

**Look at every UI change before calling it done.** Run `make visual-check ROUTES=<the routes you touched>` (Docker; routes are scene names or paths from `visual/scenes.json`, a path matches everything below it, e.g. `ROUTES=holdings,/en/insights`): it renders the merge base and your working tree against `make demo` in the pinned [visual-kit](https://github.com/s3ntin3l8/visual-kit) image and writes `visual/.out/check/report/` (`index.html` side by side, `summary.md`). Checks in parallel worktrees can run side by side: the demo takes web port 3915 and API port 3910, or the next free pair when those are taken, and prints which; `VISUAL_WEB_PORT` / `VISUAL_API_PORT` fix them (`scripts/visual-ports.mjs`; never edit the ports in `visual/scenes.json`; a web port other than 3915 has its own base cache, so its first run renders the base again). Open the changed and new shots and read the deltas (axe, console errors, horizontal overflow, unnamed controls): a diff is intended, a regression, or flake (then fix the demo or mask it, never raise the threshold). The PR description gets a **Visual check** section: routes, what changed and why, axe delta. A new route or state needs a scene in `visual/scenes.json` (tags `check`, `audit`, `presentation`). The same check runs on UI PRs in CI (advisory). The README and landing screenshots come from `make screenshots` / `make screenshots-landing`: a weekly workflow (`visual-refresh.yml`) regenerates them from `main` and opens or updates a `chore(web): refresh screenshots` PR when they drift, and a `/refresh-visuals` comment on any PR runs that refresh now (into the rolling PR, never the PR you comment on), so you rarely run them by hand and a UI PR does not commit them (`docs/screenshots` holds PNG stills only; the loop is `screenshots-landing`'s). After changing the demo or a scene, run `make visual-check REPEAT=2` (the launcher recaptures the head itself): it must report no determinism failure. `baseHarness` renders the base with the head's `scripts/demo` but the merge base's seed, so a PR that changes `scripts/demo` and `services/api/src/db/seed-demo.ts` together can fail to start its base demo, and then every scene reports "new" (the reason is only a stderr line). The demo's clock is `DEMO_NOW` (see `visual/scenes.json`); Admin page renders pin `now` to `DEMO_NOW` (and skip the client-side minute tick) for capture determinism while production is unaffected because `DEMO_NOW` is unset. Spec and profiles: visual-kit's `CONTRACT.md`; the image is pinned in `visual/Dockerfile`. **Variant rule** (a full render is on the critical path of every push to `main`, so a shot must show something no other shot shows): light and dark differ only in colour tokens, so a scene renders both only when it is where a surface (a page, or a kind of dialog, sheet, menu, panel, card or state colour; the report detail overlay is one kind whatever it shows) is seen in both; a further state of that surface sets `"schemes": ["dark"]`. An Indonesian variant (`/id/…`) only tests longer text, so it sets `"schemes": ["dark"]` and, unless it already names its viewports, `"viewports": ["phone"]`; one that also shows its own surface (`tax-final-id`, the Indonesian tax regime) follows the surface rule instead. Phone and desktop otherwise both render (the layout differs), and `viewports` narrows a scene whose surface exists or differs on one only. `presentation` scenes set neither. The keys apply to `check` and `audit` alike. Every PR or issue that can change code carries `<!-- visual-expect: scene-a, scene-b -->` (or `<!-- visual-expect: none -->` when no screen should move) in the PR description or the issue it closes, with names checked against `visual/scenes.json`: the CI comment then sorts changed scenes into expected, unexpected and expected-but-unchanged, and an unexpected change needs a reason or a fix. The marker also narrows the PR's CI run to those scenes plus the `smoke-routes` set in `visual.yml`. It renders every scene instead when there is no marker, a name is not a scene, the PR changes the render harness (`visual/scenes.json`, hooks, `visual/Dockerfile`, the `baseHarness` / `cacheKeyFiles` paths) or comes from a fork. Only the first marker counts (the PR body before the closing issue), so quote no second one. Scenes render six at a time (`"workers": 6`; on CI, 420 shots took 22, 23 and 28 min a side, against 27–28 with 3, #1869; an earlier try with 638 shots showed no gain, #1570); a scene that changes the demo user's state (a setting in `visual/hooks.mjs`'s `SCENE_SETTINGS`, a saved chat) needs `"serial": true`, and so does a scene that reads what one of them wrote (the chat list, the attachments toggle): serial scenes render after the rest, so a reader left parallel would render before its writer, differently than with one worker, and `REPEAT=2` cannot catch that (both runs share the order). Every push to `main` renders that commit as the base and caches it, so a PR whose merge base is cached renders only its own side. That run also checks the commit against its parent: a changed scene that the merged PR neither showed in its visual check nor declared in `visual-expect` is drift, flagged by a red `drift` check on the commit and a comment on the PR. When the parent's render is not cached (`drift-on-miss: true`), the run renders the parent as well as the commit, so it still reaches a verdict at about twice the time, and files both when it succeeds. Every report from a branch in this repository is published on its GitHub Pages site (`pr-<n>/`, `main/`), and the PR comment shows the changed shots with a link to it.

> **Known dev flake:** on `npm run dev` the API (`tsx watch`) can crash once at
> startup with `SyntaxError: … does not provide an export named …` from a
> `@portfolio/*` dist file. This is a benign race: `tsc --watch` is mid-emitting
> `dist/` when `tsx` first loads the module graph. It self-recovers on `tsc`'s next
> emit (usually within a few seconds). If the API stays unreachable, check for a
> stale `tsx watch` process holding the port before re-running.

> **Known console warning:** Next.js logs `Encountered a script tag while rendering
React component` from `ThemeProvider`. This is an upstream bug in `next-themes`
> (issue #387) caused by its inline FOUC-prevention `<script>` conflicting with React
> 19's new script-handling rules. Cosmetic only — themes work correctly. Track
> [pacocoursey/next-themes#387](https://github.com/pacocoursey/next-themes/issues/387)
> for a fix.

## Conventions

- **Ledger folds order by `compareLedgerOrder`, never by input order.**
- **ESM throughout** (`"type": "module"`); `.ts` sources import with `.js` specifiers
  (NodeNext resolution). Prefer `import type` (ESLint-enforced).
- **Money is never a float** — use Postgres `numeric`/decimal; every amount carries an
  explicit currency.
- **Transactions are the source of truth.** Holdings, P&L, cash balance, XIRR and net
  worth are derived in `packages/core` — never stored as primary state.
- **A `corporate_actions` row with a `portfolioId` is depot-scoped:** every reader must filter to `portfolio_id IS NULL OR` its own depot before calling `packages/core`, which never looks at it.
- **One boundary per portfolio (contributions & performance).** Each portfolio declares
  whether cash is _inside_ its investment boundary (savings/deposit accounts — Tagesgeld,
  Festgeld, a child's savings depot) or _outside_ it (mixed/checking, invest-only) via the
  `cashCounted` flag. **Contribution = net external cash crossing that boundary; the
  performance value = what's inside it — same boundary for numerator and denominator,
  always.** Cash-inside: contribution = deposits − withdrawals, value = net worth incl. cash.
  Cash-outside: contribution = net invested capital (kind-aware buys − sells), value =
  securities only, cash excluded from net worth. Never mix boundaries (cash in the value but
  not the contribution, or vice versa) — that manufactures phantom gains. Income (dividends/
  interest/coupons, `saveback`, bonus shares) is return, never contribution; `transfer_in` is
  contributed capital at its carried cost basis. A financed purchase (cicilan) contributes the
  investor's own money only — the down payment on the contract date and each installment when
  paid — while the value nets the outstanding principal, so value − contribution is the asset's
  gain minus the financing costs paid. Cash-outside, every financing leg (`isFinancingLeg`)
  counts at its cash amount (drawdown subtracts, repayment principal + margin and loan fee legs
  add, and the financing costs join the instrument's pool cost so a sale carries them out);
  cash-inside nothing changes (`docs/loans.md`, #1459). Lives in `packages/core/src/contributions.ts`'s
  `walkInsideDays`/`walkOutsideDays` (the shared boundary walk) + `summarizePortfolio`.
  `boundaryFlowPoints` (that walk's per-transaction projection) and `transferFlowPoints` (just
  its transfer-sourced points) are exported for XIRR-style consumers — see the next bullet.
  The walks' average-cost pool is split-aware: pass the valuation's `corporateActions` to
  `contributionStats`/`boundaryFlowPoints`/`transferFlowPoints`/`boundaryFlows` (#823). The
  value side's cash/liabilities half is `netWorthInputs` (`packages/core/src/valuation.ts`) —
  the live valuation and the backfill both write `portfolio_snapshots` through it; never
  re-derive cash or loans inline (#820). Period P&L (`periodReturn`) nets out each portfolio's
  own boundary flows after its own opening snapshot (#824). Changing `cashCounted` enqueues a
  snapshot rebuild from the depot's first transaction.
- **`transfer_in` / `transfer_out` are first-class transaction types** (since PR #309,
  migration 0044). Depot-to-depot share transfers (Depotübertrag): cash-neutral, shares move
  at carried cost basis — no P&L on `transfer_out` (not a disposal). This replaces the legacy
  `bonus`+`kind:"transfer_in"` sub-type pattern (those rows should be migrated). Inside-boundary:
  `transfer_in` is an inflow at carried cost, `transfer_out` an outflow at carried cost — the
  running average cost of the shares leaving (same pool as the outside walk), never the row's own
  price, which broker feeds set to 0 —
  `boundaryFlowPoints(txns, "inside", …)` is the complete, correct flow list for XIRR here, since
  cost-basis and cash-received valuation coincide for deposit/withdrawal/transfer_in/transfer_out.
  Outside-boundary: `transfer_in` at gross cost, `transfer_out` at running average cost — but
  `boundaryFlowPoints(txns, "outside", …)` values a `sell` at cost-of-sold and excludes dividends
  entirely (contribution tracking, not cash flow), so an XIRR-style consumer must NOT delegate to
  it wholesale there; compose non-transfer rows via `cashFlow()` (proceeds, income included) with
  `transferFlowPoints(txns, "outside", …)` for the transfer rows instead — see
  `services/api/src/routes/transactions/shared/flows.ts`. Getting this distinction wrong is
  exactly how #736 (transfers valued at ≈0) happened, and re-collapsing the two is how a second,
  different bug (dropping realized gains/dividends from `totalReturnPct`) would happen next.
  **FX date follows the paired value:** the all-time XIRR (`/networth`) converts every flow at
  today's rate, because its terminal value is today's; the per-year XIRR (`/insights`) pairs
  flows with past year-end net worths, so it converts each flow at its own date
  (`boundaryFlows(…, "flowDate")`); both apply `excludeFxMissingInstruments` (#1020).
  **The TWR securities sleeve is a third, separate definition:** `buildDailyValueFlows`
  (`packages/core/src/twr.ts`) and the daily snapshot job (`services/api/src/services/snapshots.ts`)
  book a transfer as an `effectiveFlow` equal to the market value it adds/removes that day
  (`transferValueFlow` — carried cost only when that path values the holding at cost), so the
  transfer day is return-neutral (#815). Don't reuse `transferFlowPoints` there, and don't move
  market-value transfer valuation into the contribution/XIRR walk. `buildDailyValueFlows` walks holdings
  incrementally via `createHoldingsCursor` (`packages/core/src/holdings.ts`, #896) instead of
  replaying `computeHoldings` per day; the cursor shares `computeHoldings`' per-event fold and
  must stay output-identical to it (rows, order, strings) — `test/holdings-cursor.test.ts` is the
  parity guard, so change the fold in one place only. Instruments on either side of a merger
  always take the full-replay path for the transfer "without this row" valuation. **Cost basis on import:** a
  broker feed without the carried basis (TR always; IBKR without `costBasisPrice`/`costBasisMoney`
  — `positionAmount` is market value and is never booked as cost) emits the `transfer_in` draft
  at price 0 with `attention: ["needs_cost_basis"]`; both confirm paths
  (`/imports/:id/confirm`, `…/transactions/resolve-drafts`) and restoring an archived row through
  `PATCH …/transactions/:id/status` refuse a price-0 `transfer_in` with 400
  `transfer_cost_basis_required` until the user enters it (#818).
- **The TWR chain's single-day guard drops a day beyond ±`SINGLE_DAY_MAX_PCT` (50%) — and neutralizes a V-pair.**
  The cap is asymmetric in effect: an artifact removing 33–50% in one day is accepted, the
  rebound that undoes it (+50…+100%) is dropped, so the artifact step stayed in the index.
  `neutralizeVPairs` (`packages/core/src/twr.ts`, shared by `chainIndex` and `aggregateValueFlows`)
  treats two ADJACENT days as neutral (both growths = 1) when the first passes the guard, the
  second fails it on size, and `|g1 × g2 − 1| ≤ V_PAIR_TOLERANCE` (1%, `sanity-gates.ts`). Anything
  else is unchanged: a lone large move, or one with an unrelated move days later, is accepted or
  dropped as before, and the cap is not made symmetric (single-asset books have real −33…−50%
  days). The growths already net out each day's `effectiveFlow`, so a transfer day is g = 1 and a
  large flow on the artifact day simply stops the pair cancelling (not paired). Multi-day
  artifacts are out of scope. Guard: `twr.test.ts`, `ledgers/twr-v-pair.ts`.
- **A missing FX rate is never 1:1 and never a failed request — it is a flagged exclusion.**
  `getFxRates`/`getFxRatesForDates` carry the latest cached rate forward (`getFxRates` only within
  `FX_MAX_CARRY_FORWARD_DAYS` = 14, `packages/core/src/sanity-gates.ts` — an older rate counts as
  missing, never shown as today's); if a currency still has none, `makeFxRateFn` returns `null` and records the currency in a request-scoped set
  (`services/api/src/lib/fx-missing.ts`, opened per request in `app.ts`). Every consumer excludes
  what it can't convert — `summarizePortfolio` flags holdings `fxMissing` (display values null,
  out of every total; unlike `valuedAtCost` there is no sane number) and lists
  `fxMissingCurrencies`; per-transaction consumers use `partitionConvertible` (drops whole
  instruments, so no cost basis is split), pure sums `excludeMissingFx`, row/series consumers
  `fxAvailable`/`tryConvert` — and the response is a 200 carrying `fxMissingCurrencies` (top-level
  on object responses, plus the `x-fx-missing-currencies` header on every shape; cached
  derivations replay it). The web shows `FxMissingBanner` when it's non-empty. The daily/intraday
  snapshot jobs and the backfill skip a portfolio rather than persist a partial value (#816). The one
  exception is the backfill when the missing currency appears only on price rows (not a declared or
  transaction currency): it drops just those rows, so that instrument is valued at cost until its first
  convertible price, then follows the usual carry-forward window (#1179) — the live valuation still excludes it, so a snapshot row can include a
  holding at cost that `summarizePortfolio` flags `fxMissing`.
  `convert()` still throws `FxRateMissingError` as a last resort — reaching it is a bug (logged).
  Never add a `?? "1"` fallback.
  **A read-scoped PAT loads FX from cached rates only** (audit A7): no provider fetch, no
  persisted `fx_rates` row. That is the request-scoped default (`lib/fx-cached-only.ts`):
  `defaultFxProvider()` is `null` inside such a request and is every FX loader's default
  provider, so a route that passes none is covered. `withDerivationCache` and
  `derivationCacheKey` key that request's results apart (`:ro`), so a possibly-degraded
  result is never served to a session. A loader that needs "the configured provider"
  regardless of the request calls `getFxProvider()`; don't use it as a default.
  Quotes follow the same rule through `readThroughQuotes` (`services/api/src/services/price-cache.ts`), the one
  place that enforces it: no `getQuotes` call, no `last_prices` write, cached rows served whatever
  their fetch age but still dropped when `isStaleQuote`.
- **A holding with no usable market price is valued at cost basis, not skipped/zero.**
  Nothing economic happened on the day a price feed goes silent, so treating it as worth 0
  understates net worth by the whole cost basis, not by the (unknown) gain/loss since purchase.
  Applies in `summarizePortfolio`/`netWorth` (`packages/core`) and in the historical backfill's
  day-by-day reconstruction (`buildDailyValueFlows`, `services/api/src/services/backfill/core.ts`)
  — `HoldingValuation.valuedAtCost` / `PortfolioSummary.holdings[].valuedAtCost` flags it for the
  UI to disclose (on a row merged across depots it means EVERY valued depot is at cost; a mix is
  `valuedAtCostPartial`, a real but partly measured P&L, #1193). The historical path additionally distinguishes "never priced at all" (cost
  fallback) from "priced before, but this particular gap exceeds the carry-forward window"
  (stays excluded, unchanged) via an explicit `hasEverPriced` callback — collapsing that
  distinction would make a genuinely-priced holding with an ordinary data gap bounce to cost and
  back on every reveal, corrupting the TWR index with a fake single-day return. The live/daily
  valuation path (`services/api/src/services/valuation.ts`, feeding `recordDailySnapshots`) makes
  no such distinction — any miss there always falls back to cost, so a feed recovering after a
  stale gap DOES still bounce that one day's snapshot from cost to market value. This is a
  smaller, accepted artifact (cost is a much closer approximation than the pre-#744 zero), not a
  claim that the live path is immune to bouncing — `portfolio_snapshots` is itself a series the
  history chart reads, same as the backfill's. Replicating `hasEverPriced`'s full gap-vs-never
  distinction there was judged not worth the complexity for a single day's number; revisit if it
  proves visibly wrong in practice. Both paths share one staleness threshold,
  `MAX_PRICE_CARRY_FORWARD_DAYS` (`packages/core/src/sanity-gates.ts`) — they used to disagree
  (7 vs. 10 days) before issue #744 unified them. The same threshold also gates _live_ provider
  quotes by their own `asOf` (`isStaleQuote`, `services/api/src/services/price-cache.ts`, used
  by `readThroughQuotes` in that file and `refreshHeldPrices` in
  `services/api/src/services/refresh.ts`, both via `dropStaleQuotes`, and by
  `services/api/src/routes/quotes.ts`): an older quote counts as a miss and is not
  cached, so a dead feed drops to the cost path instead of being marked to its last price
  forever (audit B13).
  The nightly sweep (`services/api/src/services/backfill/sweep.ts`) also heals a hole in the
  MIDDLE of a held instrument's prices (longer than that window, last year, not before the
  portfolio first held it) with a bounded `fromDate`/`tailOnly` re-fetch, and a fetch that
  returns candles but leaves such a hole open counts as a dead-feed miss (`priceGapRemains`),
  so the cooldown stops re-fetching an unfillable gap every night.
  A tail run (`fromDate`) only rewrites snapshots from that date on, yet must value its first days
  exactly as the full run does: `loadSeedPrices` (`backfill/shared.ts`) hands it the last price before
  `fromDate` within the carry-forward window (a weekend start has no candle of its own — without the
  seed every holding fell to cost, and the TWR chain booked that step as a real loss), and
  `hasEverPriced`/"truncated" read the earliest price from the portfolio's inception on
  (`loadEarliestPriceDates`), never the run's window. `hasEverPriced` also reads only the rows
  valuation really reads: not a manual-price bond's stored manual row and not a row dropped for a
  missing FX rate (#1179); neither read counts anything older than inception (`prices` is shared
  across portfolios). Seed and earliest date are
  both bounded at inception so a tail run matches the full run. A full run also deletes snapshots
  dated before the first transaction.
  A feed in that cooldown (`isDeadFeedCoolingDown`, `DEAD_FEED_MISS_THRESHOLD` misses, last one within as many
  days) is skipped by every backfill fetch, `force` included, unless `retryDeadFeeds` is set — valuation reads the
  stored prices, so skipping changes no number.
- **Every gain figure names its basis.** `GainSummary` (`packages/core/src/gain-summary.ts`,
  on `/networth` and `/portfolios/:id/summary` as `gain`) is the one derivation of
  `{ value, costOfOpen, netContributed, unrealized, realized, income }` — built from
  `summarizePortfolio` + `contributionStats` on the same instruments and boundary, no new walk.
  In the web every gain number renders through `GainFigure` with a basis label ("vs cost of
  holdings" for unrealized-over-open-cost: Holdings rail; "vs net contributed" for
  value-over-contributions: Savings, Reports › Savings), and the two headline figures open the
  same `GainExplainer` dialog. A row valued at cost or without an FX rate has no measured gain:
  its P&L cells render "—" (neutral), never a green "+0.00". Headline net worth is formatted
  by `formatNetWorth` everywhere (hero, rail) so no surface rounds differently.
- **Long German labels carry soft hyphens.** `Tax.distribution.capDesc` (en/id) writes
  "Sparer\u00adpausch\u00adbetrag" with U+00AD so a narrow phone tile breaks it between syllables.
  The character is invisible in diffs and editors, so keep it when rewriting the message
  (`tax-cards.test.tsx` guards it).
- **Line boxes are whole pixels.** A fractional line box puts text on a half pixel, where raster rounding differs between renders (#1220, #1221, #1224). The `--text-*` tokens in `globals.css` are rem values that are whole px at the 16 px root, and a component's own `leading-*` must be too (`text-xs leading-5`, not `leading-relaxed`; a ratio only where size × ratio is whole, e.g. `text-hero leading-tight`). `apps/web/test/type-scale.test.ts` checks both the tokens and every class string under `apps/web/src`.
- **Blurred surfaces and motion tokens (web).** Anything that blurs what is behind it carries `material-chrome` (a surface that holds content: goes solid) or `material-blur` (a scrim: only loses the blur) so `prefers-reduced-transparency` / `prefers-contrast: more` are honoured (`globals.css`; `test/material-chrome.test.ts` fails a file that uses `backdrop-blur-*` without one). A new interactive `backdrop-filter` layer also needs `useRepaintOnResume` (#451). Animation tokens (`--animate-*`) go in a plain `@theme` block, never `@theme inline`: inline bakes the value into the utility, so the `prefers-reduced-motion` `:root` override cannot reach it. Overlay enter/exit lives in the `ui/` primitives keyed on Radix `data-[state=…]`; `test/motion-tokens.test.ts` checks every `animate-*` class used there resolves to a token.
- **The URL is the view state (web).** Scope is `?scope=all|p:<id>|h:<id>`: the proxy
  (`apps/web/src/proxy.ts`) copies a valid value into the `x-pocket-scope` request header and
  `getRawScope` (`lib/server-api/_shared.ts`) prefers it over the `pf` cookie (default for
  scope-less URLs, still written by the switcher). Internal links that should keep scope use
  `ScopeLink`/`withScope`. Shallow view-state params — the hero chart range (`?range=`),
  Income year and grouping (`?year=`, `?group=`), holdings map switches (`?view=`, `?basis=`),
  Accounts sheets (`?sheet=`, `?person=`, `?depot=`), Savings projection (`?projection=`,
  `?years=`), Tax holder (`?holder=`), Trades year (`?year=`), and report detail close — all go
  through `replaceUrlParam`/`syncUrlParams` (`lib/url-state.ts`), which strip Next's internal
  history keys so `useSearchParams` follows the write while custom history state (such as
  `useBackToClose`'s marker) survives; the Tax year (`PeriodSelect`) is a `router.replace`.
  Scope changes `router.push`; range/period never add
  history entries. The URL is the source of truth; the `pf` cookie is the fallback for
  scope-less URLs only (written on a switcher click, not on a deep link). The `(app)` layout (scope picker props) is not re-rendered by a
  search-param navigation or by back/forward across scopes, so `ScopeSync` (in `AppShell`) compares the URL's
  effective scope with the scope the layout rendered for (`serverScope`) and `router.refresh()`es on a
  mismatch. Ids only in params — never personal data.
- **Estimated Vorabpauschale is derived, never stored.** For DE-regime funds with no
  broker-booked `vorabpauschale` row for a completed year, `estimateVorabRows`
  (`packages/core/src/tax/vorab-estimate.ts`, loaded by `services/api/src/services/vorab-estimate.ts`) adds
  `estimated: true` accrual rows to every DE-regime trade log (Tax, Trades, Sparplan; boundary
  prices batched once per request via `loadVorabPrices`); a broker row for the same
  (instrument, year) that carries a `vorabBase` always wins (a base-less one, e.g. TR CSV, doesn't), and a missing price/Basiszins means no row (never 0). The
  §18 Abs. 2 monthly reduction applies to the Vorabpauschale itself, after cap and
  distributions. See `docs/tax.md`.
- **Freistellungsauftrag (FSA) has two levels, don't conflate them.** The legal
  per-person cap lives on `accountHolders.taxAllowanceAnnual` (Sparerpauschbetrag, default
  €1,000/€2,000 jointly assessed). The actual FSA is _allocated_ per depot via
  `portfolios.taxAllowanceAnnual` — same-holder portfolios should sum to ≤ the holder's
  cap, but this is only checked and surfaced as an over-allocation warning (`tax.ts`), not
  a hard DB constraint. Feeds `trade-log.ts`'s `vorabByYear`/`vorabCredit` and `tax.ts`'s
  Teilfreistellung netting.
- **`userPreferences` holds two global tax switches**: `taxRegime` (default `"DE"`, the
  other value routes to the Indonesian final-tax module) and `costBasisMode` (default
  `"purchase_price"`). Changing either changes which `packages/core` tax module and
  cost-basis convention every portfolio's numbers are computed with — check both before
  assuming DE-style realization-based tax logic applies. Server-side, `costBasisMode` is
  resolved by `resolveCostBasisMode` (`?costBasis=` query wins, else the saved preference) —
  never read `?costBasis=` alone. Loss netting is one-way (`computePotsUsage`): general-pot
  losses offset stock gains, stock losses only offset stock gains; the default capital-gains
  rate is 26.375% (`effectiveCapitalGainsTaxRate`); see `docs/tax.md`.
- **A gate decides only on a successful answer.** Anything that 404s/redirects on `me`
  (the admin layout and pages) goes through `requireAdmin()` (`apps/web/src/lib/server-api/user.ts`):
  only a successful non-admin answer is `notFound()`; a failed lookup (429/401/5xx) renders
  `<AdminGateFailure>` (DataState + retry), never "Page not found". Non-gating uses (nav item,
  settings row) may hide on failure via `loadMe()`.
- **Response contracts live in `@portfolio/schema`** (`packages/schema/src/schema/responses.ts`):
  `/networth`, `/portfolios/:id/summary`, both paginated transaction lists, `/networth/tax/summary`, `/networth/tax/detail`, `/portfolios/:id/tax/detail`, both fees and both years routes and `/admin/jobs/runs`. They mirror what
  the routes actually serialize (loose objects; money is a decimal string that may carry Decimal.js
  exponent form). `createApiClient({ validateResponses })` checks those twelve responses and throws
  `ApiError` (502, body `invalid_response: <path> — <issues>`) on drift; the web turns it on outside
  production. API route tests `parse` real responses against the same schemas, and
  `packages/api-client/src/response-contract.type-test.ts` fails `tsc` if a schema stops being
  assignable to the client interface. Change a serializer → change the schema in the same PR.
- **Imports never auto-commit.** Screenshot/CSV parses become _draft_ records that the
  user confirms before a transaction is written. One exception: a broker connection's opt-in
  `autoBookSynced` (off by default) books broker-sync rows only, and only those that pass
  `isAutoBookable`, through the same `confirmDraftRows` path as the manual confirm
  (`services/api/src/services/confirm-drafts.ts`); CSV/PDF/screenshot/assistant stay drafts. Dedup runs at three levels: **file-level**
  (same file re-upload → `contentHash`), **within-source transaction-level** (the
  `(portfolioId, source, externalId)` unique index + `onConflictDoNothing`), and
  **cross-source economic** (a source-independent `(instrument, type, day, qty, price)`
  fingerprint flags likely CSV-vs-PDF re-imports in the review screen, count-aware so
  genuine same-day repeats aren't suppressed). For a broker sync, rows of the same broker
  are never economic-match candidates; the externalId decides. Raw screenshots are deleted after a
  confirmed parse (parsed JSON is kept).
  AI-assisted entry (`propose_transactions` → `POST /imports/propose`) follows the same rule:
  it only ever creates drafts (parser `ai`, booked as `source="manual"` — never a
  document, so it can be flagged a duplicate of another source but never enrich it). With a
  known depot (the body's, else the only one) and no duplicate to decide, the drafts are also
  written as `status: "draft"` transactions (`services/api/src/services/materialize-import.ts`, shared with
  `POST /imports/:id/materialize`); the import is then `confirmed`, so whether the proposal
  still waits is read from its rows (`services/api/src/services/import-rows.ts`), never the import record.
  Otherwise it stays an import draft. A repeat proposal never writes. Write tools are offered
  only to write-scoped credentials (`createTools(client, { write })`).
- **Tests** live in each workspace's `test/`. The API uses an embedded **PGlite**
  Postgres (`pglite://` URLs) so tests need no external DB; `app.inject()` for routes.
- **Analysis integrity** (`docs/integrity.md`): hand-derived golden ledgers (`services/api/test/integrity/`,
  expected values are never pasted from a run), cross-endpoint invariants (`services/api/src/services/integrity/`),
  metamorphic relations, and `GET /me/integrity` / `npm run integrity` to run the invariants read-only against
  real data. A new derived figure gets a ledger; a new rule must follow from a documented definition.
- Config is read from `app.config` (typed in `services/api/src/plugins/env.ts`), not
  `process.env` directly. After editing the Drizzle schema (`packages/db/src/schema/*.ts`),
  run `npm run db:generate --workspace @portfolio/db` and commit the migration under
  `packages/db/drizzle/`.
- **Logging:** pino to stdout by default. Set `LOG_DIR` (see `.env.example`) to also fan
  out to a `pino-roll` rotating file (daily rotation, 20 MB cap, 14-day retention) —
  `resolveLogDestination()` in `services/api/src/app.ts`. Same secret redaction (auth
  headers, cookies, TR phone/pin, `DB_ENCRYPTION_KEY`, …) applies to both sinks. Leave
  unset for Docker/prod setups that already capture stdout via journald/CloudWatch; both
  `docker-compose.yml`'s (profile `full`) and `docker-compose.prod.yml`'s `api` service
  pass `LOG_DIR` through opt-in (unset by default) and mount their own project-scoped
  `apilogs` volume for it.

## Testing & coverage

- **Runner:** Vitest. The root `vitest.config.ts` aggregates every workspace via
  `test.projects`; `npm test` / `npm run test:coverage` run them together and merge
  coverage into `./coverage`.
- **Coverage gate: 70%** (lines/functions/branches/statements) enforced two ways — the
  root Vitest `thresholds` (fails `test:coverage` locally) and `coverage-fail-under: 70`
  in CI. **Keep it green: new code lands with tests.** Excluded from the gate:
  entrypoints/CLIs (`server.ts`, `db/seed.ts`) and framework boilerplate
  (`app/**`, `proxy.ts`, `i18n/**`, configs, `*.d.ts`). `vitest.config.ts` also excludes
  `apps/web/src/components/**` (every client component: their tests run, but they do not
  count toward the 70%), `apps/web/src/auth.ts` and `services/api/src/services/scheduler.ts`.
- **API/packages:** Node env. The API uses embedded **PGlite** (`pglite://` URLs) so
  tests need no external Postgres; routes use `app.inject()`.
- **Web e2e (Playwright):** specs in `apps/web/e2e/`, run with `npm run e2e
--workspace @portfolio/web` (boots PGlite + demo seed + `next dev` on ports 3101/3105, see
  CONTRIBUTING.md). Excluded from Vitest; `turbo test` never runs it. In CI it runs in two
  shards (the `e2e-shard` matrix job in `.github/workflows/ci-cd.yml`, each with its own
  database, so a spec file must not depend on another one having run); the `e2e` job over both
  is a required status check on `main`. Each shard **builds the workspace packages first**: the API
  resolves them from `dist/`, so a fresh checkout has no `dist/` to run against.
- **Python (pytr):** the vendored Trade Republic entrypoints in `services/api/python`
  have **pytest** unit tests (`test_tr_export.py`, `test_tr_export_transfers.py`,
  `test_tr_documents.py`, `test_tr_login.py`) for what the Node mapper tests don't exercise,
  such as the detail-extraction heuristics. Run with `npm run test:py --workspace
@portfolio/api` (uses `.venv-pytr`) or `python -m pytest services/api/python`; CI runs
  them in the `test-python` job. Outside the Vitest coverage gate.
- **Web:** **jsdom + React Testing Library** (`@vitejs/plugin-react`). Render client
  components inside `NextIntlClientProvider` with `messages/en.json`. Client components
  (`apps/web/src/components/**`), server components and pages are excluded from coverage.
- **Note:** Vitest 4 bundles Vite 8, so the root `package.json` pins
  `overrides.vite: ^8` to dedupe Vite (otherwise `plugin-react` binds the wrong copy
  and JSX fails to transform).

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
