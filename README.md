<img src="apps/web/public/icon.svg" width="64" height="64" alt="Pocket logo" />

# Pocket - self-hosted portfolio tracker

A personal portfolio tracker (English/Indonesian UI) that imports transactions from
**screenshots** (LLM vision), **CSV/PDF** (broker-specific parsers for DKB, Interactive
Brokers, Trade Republic, Coinbase), and direct **broker sync** — Trade Republic
(push-approval) and Interactive Brokers (Flex token-pull) — then tracks **equities,
gold, bonds, mutual funds (reksa dana), and cash** with live IDX prices and a real-time
gold ticker.

Broker sync holds one account per broker per login (see
[Trade Republic](docs/trade_republic.md#one-connection-per-login) and
[Interactive Brokers](docs/interactive_brokers.md#one-connection-per-login)).

Beyond holdings and P&L, it covers a full portfolio-management workflow: contribution
vs. performance tracking (XIRR/TWR), a round-trip **trade log**, **allocation** breakdown
with drift/rebalancing targets, German and Indonesian **tax** reporting (Freistellungsauftrag,
Indonesian final-tax regime), corporate actions and fund mergers, savings/contribution
overlays, and Cmd-K search across instruments and transactions.

Transactions are the single source of truth — holdings, P&L, cash balance, XIRR and net
worth are all derived, never stored.

## Screenshots

<table>
  <tr>
    <td><img src="docs/screenshots/holdings-light-desktop.png" alt="Holdings — light" /></td>
    <td><img src="docs/screenshots/holdings-dark-desktop.png" alt="Holdings — dark" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/activity-light-desktop.png" alt="Activity — light" /></td>
    <td><img src="docs/screenshots/tax-dark-desktop.png" alt="Tax — dark" /></td>
  </tr>
</table>

<table>
  <tr>
    <td><img src="docs/screenshots/holdings-dark-mobile.png" width="200" alt="Holdings — mobile, dark" /></td>
    <td><img src="docs/screenshots/activity-light-mobile.png" width="200" alt="Activity — mobile, light" /></td>
    <td><img src="docs/screenshots/insights-dark-mobile.png" width="200" alt="Insights — mobile, dark" /></td>
    <td><img src="docs/screenshots/tax-light-mobile.png" width="200" alt="Tax — mobile, light" /></td>
  </tr>
</table>

Captured from a scripted demo dataset spanning every asset class (equities, ETFs, gold, a
bond, a mutual fund, cash) — regenerate anytime the UI changes with `make screenshots`
(see [Reproducing the screenshots](#reproducing-the-screenshots)).

## Architecture

A npm-workspaces + Turborepo monorepo (Node ≥26, ESM, TypeScript).

| Workspace              | What it is                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `services/api`         | **Fastify 5 + Drizzle (Postgres)** — the only thing that touches the DB. Auth, market-data jobs, screenshot/CSV/PDF import parsing, Trade Republic/IBKR broker sync, REST API. |
| `apps/web`             | **Next.js (App Router) PWA** — Tailwind + shadcn/ui, next-intl (EN/ID). Talks to the API over HTTP.                                                                            |
| `packages/schema`      | Zod schemas + shared types.                                                                                                                                                    |
| `packages/core`        | Derivations: holdings, cost basis, XIRR/TWR, contributions, tax (DE/ID), trade log, allocation/rebalancing, forecasting, corporate actions, FX.                                |
| `packages/db`          | Drizzle schema + migrations.                                                                                                                                                   |
| `packages/market-data` | Provider abstraction for live prices (see [docs/data_providers.md](docs/data_providers.md)).                                                                                   |
| `packages/api-client`  | Typed HTTP client for the PWA.                                                                                                                                                 |
| `packages/ai-tools`    | Tool set and playbooks for the MCP endpoint and in-app assistant (see [docs/mcp.md](docs/mcp.md)).                                                                             |

**Auth** is Authentik OIDC: the API verifies Bearer JWTs and scopes every query to the
authenticated user; the web app logs in via Auth.js v5. **Infra** is Supabase Cloud
(Postgres + Storage) to start, with self-hosting on Proxmox as the exit path.

See [`AGENTS.md`](AGENTS.md) for the full architecture.

## Quick start

```bash
npm install            # install all workspace deps (single root lockfile)
cp .env.example .env   # configure environment (defaults to PGlite + local storage)
make dev-setup          # builds the workspace packages, links .env into apps/web, seeds the demo dataset
make dev                # API watch (:3000) + Next dev (:3005)
```

The web app serves on `:3005` and the API on `:3000`. No Docker and no Authentik are
needed for this path — `DATABASE_URL` defaults to an embedded PGlite database and
`DEV_AUTH_TOKEN` bypasses the Authentik login (see `.env.example`'s Auth section, and
`make dev-reset` to wipe the dev database). If you'd rather run against real Postgres +
MinIO instead (Postgres-parity dev), `make services` starts them via docker-compose and
you point `DATABASE_URL`/`STORAGE_*` at them (see the comments in `.env.example`).

### Compose files

| File                               | Project                    | What it's for                                                                                                                                                                                                                                                                                  |
| ---------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker-compose.yml`               | `pocket-dev`               | Optional Postgres-parity dev backing services (`make services`). Picked up by a bare `docker compose` in the repo root.                                                                                                                                                                        |
| `docker-compose.prod.yml`          | `pocket-portfolio-tracker` | The deployed stack (`api` + `web`), pull-only from GHCR, host-agnostic (no ingress). Use `make prod`/`prod-down`/`prod-logs`/`prod-ps` rather than typing `-f docker-compose.prod.yml -f docker-compose.prod.override.yml --env-file .env.prod` yourself.                                      |
| `docker-compose.prod.build.yml`    | `pocket-portfolio-tracker` | Override of `docker-compose.prod.yml` that re-adds local `build:` blocks for both services. Used only by `make prod-build`; `make prod` ignores it.                                                                                                                                            |
| `docker-compose.prod.override.yml` | `pocket-portfolio-tracker` | **Gitignored, per host.** Your ingress: Traefik labels + external `proxy` network for `web`, and optionally the `/mcp` router for `api`. Copy it from `docker-compose.prod.override.example.yml`; `make prod`/`prod-build` refuse to run without it unless `FORCE=1`. Never set `name:` in it. |
| `docker-compose.selfhost.yml`      | `pocket-portfolio-tracker` | Optional Postgres add-on for a self-hosted deployment with no managed database. Layered between the base file and your ingress override only with `SELFHOST=1` (on every `prod*` target); deliberately has no `name:`, so it joins `docker-compose.prod.yml`'s project.                        |
| `docker-compose.traefik.yml`       | —                          | Reference only. Documents how this should slot into an existing Traefik; never `docker compose up` it directly.                                                                                                                                                                                |

Every deployed stack file pins an explicit `name:` except `docker-compose.selfhost.yml`,
which is an add-on layered onto `docker-compose.prod.yml` and deliberately has none; the
reference-only `docker-compose.traefik.yml` and the example override template carry none
either. A bare `docker compose ps`/`down` in the repo root therefore only ever sees the dev
project — it can't see or touch a deployed prod stack.

`npm run dev` also works directly once `.env` and the `apps/web/.env.local` symlink
(`make web-env`) are in place — `make dev`/`make dev-web` just add that symlink step and
free up stale dev ports first.

## Commands

Run from the repo root — Turborepo fans tasks out across workspaces.

| Command             | Does                                        |
| ------------------- | ------------------------------------------- |
| `npm run dev`       | Run all `dev` tasks (API watch + Next dev). |
| `npm run build`     | Build every workspace.                      |
| `npm run lint`      | ESLint across workspaces.                   |
| `npm run typecheck` | `tsc --noEmit` across workspaces.           |
| `npm test`          | Vitest across workspaces.                   |
| `npm run format`    | Prettier write.                             |

Target one workspace with `--workspace @portfolio/<name>` (e.g.
`npm run dev --workspace @portfolio/api`). After editing
the schema (`packages/db/src/schema/*.ts`), run
`npm run db:generate --workspace @portfolio/db` and commit the migration under
`packages/db/drizzle/`.

**Before committing:** `npm run lint && npm run typecheck && npm run test:coverage && npm run format:check`.

## Reproducing the screenshots

`make screenshots` (or `npm run screenshots`) regenerates every image in `docs/screenshots/`
(used above) from a fully scripted, throwaway demo, and copies the four the PWA install dialog's
manifest `screenshots` lists into `apps/web/public/screenshots/`. It runs
[visual-kit](https://github.com/s3ntin3l8/visual-kit) in Docker (its image pinned in
`visual/Dockerfile`, with Chromium, fonts and ffmpeg inside, so the output does not depend on the
host): visual-kit starts `make demo`, which seeds a rich mock dataset into an isolated PGlite
database (`services/api/src/db/seed-demo.ts`) and boots the API and web app against it on
dedicated loopback ports, logs in with the demo's own session (`visual/hooks.mjs` fetches it
through `visual/host-hooks.sh` from `.demo/instance.json`, no real Authentik login needed),
captures each hero screen in light/dark and mobile/desktop, then tears everything down. The
scenes, the viewports and the fixed clock (`DEMO_NOW`) are in `visual/scenes.json`; the spec is
visual-kit's `CONTRACT.md`. Docker is required.

You rarely need to run it: a weekly workflow (`.github/workflows/visual-refresh.yml`, or run it from
the Actions tab) regenerates the images and, only when one differs by more than 20 px (re-renders
are never byte-identical), opens or updates a single `chore(web): refresh screenshots` PR from
`bot/refresh-screenshots`. Comment `/refresh-visuals` on any PR (write access) to run that refresh
now: it renders `main` into the rolling PR, not into the PR you comment on, so run it after a UI
change has merged. The README shows stills only: the holdings loop is not
committed, `make screenshots-landing` renders it.

Other entry points:

| Command                          | What it does                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `make demo`                      | The same demo instance, left running; prints a URL and a throwaway login.                                                                    |
| `make screenshots-landing OUT=…` | Dark stills plus a short holdings-chart loop (webm/mp4/poster) for the project landing page, in the delivery format personal-landing checks. |
| `make screenshots-audit AUDIT=…` | Every route in light/dark on desktop, tablet and phone into `docs/audit/assets/` (local evidence for an audit).                              |
| `make visual-check ROUTES=…`     | Before/after of the routes a UI change touches, against the merge base: pixels, axe, console errors, overflow, unnamed controls.             |

`DEMO_NOW=<ISO instant>` (e.g. `DEMO_NOW=2026-10-15T10:00:00Z make demo`) moves the clock of the
seed, the API and the web app to that instant (`scripts/demo/freeze-time.mjs`; it then ticks
as normal), so relative dates, ranges and "today" read the same on any day. Without it the demo
follows the real date. Once ready, `make demo` prints `DEMO_READY url=<web url>` and, while it
runs, keeps `.demo/instance.json` (private, removed on stop) for tools that drive the demo from
outside: `{ "webUrl": "http://localhost:3915", "cookie": { "name": "authjs.session-token", "value": "…" } }`,
a session for the seeded user.

On a slow or heavily loaded host, raise `DEMO_HEALTH_TIMEOUT_MS` (default `90000`), the time
each readiness probe (API `/health`, then the web app) may take, e.g.
`DEMO_HEALTH_TIMEOUT_MS=240000 make demo`. If startup fails at any step, the demo runs the
same teardown as Ctrl-C (kills the servers it started, deletes the scratch directory) and
exits non-zero. On Linux, teardown also stops any process still running with the scratch
`HOME` that left the servers' process groups (e.g. Next's detached telemetry flush) before
deleting; elsewhere only the process groups are covered.

**Isolation is enforced, not assumed** (`scripts/demo/env.mjs`, tested in
`scripts/demo/env.test.mjs`): every demo process gets a clean environment with nothing
inherited except `PATH`/locale, all state lives in one `mktemp` directory that is deleted
afterwards, the API runs from a directory without a `.env` and Next.js is told to skip its
`.env*` files (so the real `.env` and its `apps/web/.env.local` symlink are never read), the
ports must be free, and the guard refuses to start if any database, data path or secret
points outside the scratch directory. It never invokes Docker, so a production compose
stack on the same host is out of reach.

## Configuration

All config is read from `app.config` (typed in `services/api/src/plugins/env.ts`) — see
[`.env.example`](.env.example) for the full annotated list. Highlights:

- **Database** — `DATABASE_URL` (Postgres; `pglite://` for embedded local/test — the dev
  default).
- **Auth** — `AUTHENTIK_ISSUER`, `AUTHENTIK_CLIENT_ID/SECRET`, `AUTH_SECRET`, `AUTH_URL`,
  `API_URL` (server-only — the browser reaches the API through the web app's same-origin
  proxy, never directly); `AUTHENTIK_ADMIN_GROUP` gates the provider-admin UI.
  `AUTH_LOCAL_SECRET` enables password-based login without Authentik. `DEV_AUTH_TOKEN`
  (dev/non-production only) bypasses login entirely — the dev default, paired with
  `make seed-demo`'s deterministic PAT.
- **Storage** — `STORAGE_PROVIDER` (`folder`, the dev default — no bucket required — or
  `s3` for Supabase Storage/MinIO/S3-compatible) and the matching `STORAGE_*` fields. Unset,
  the provider is `s3`, and `s3` needs `STORAGE_BUCKET`: the API refuses to start without a
  bucket (see [docs/self-hosting.md](docs/self-hosting.md#document-storage)).
- **AI providers** (screenshot parsing + the assistant) — per-provider keys (Claude / Gemini /
  OpenRouter / Ollama URL). The provider and model for each task are chosen in **Admin → AI
  providers**; `SCREENSHOT_PARSER`, `CHAT_PROVIDER` and the `*_MODEL` variables only seed that
  setting at startup, for a task that has none yet (see [docs/assistant.md](docs/assistant.md#providers)). **Upgrading from v0.2.8 or older: go through v0.2.9 first** (see [the upgrade note](docs/assistant.md#seeding-the-task-settings)), or the old admin on/off choices and chat pin are lost.
- **Market data** — provider keys (`TWELVEDATA_API_KEY`, `GOLDAPI_KEY`, `EODHD_API_KEY`,
  …) and source URLs; see [docs/data_providers.md](docs/data_providers.md).
- **Broker sync** — `DB_ENCRYPTION_KEY` (required — encrypts Trade Republic
  phone/PIN/session at rest; must decode to exactly 32 bytes, e.g. `openssl rand -base64 32`,
  or the API refuses to start) and `PYTR_PYTHON_BIN` for Trade Republic (see
  [docs/trade_republic.md](docs/trade_republic.md)); Interactive Brokers needs no server
  config, just a Flex token pasted per-portfolio (see
  [docs/interactive_brokers.md](docs/interactive_brokers.md)).

### Self-hosting with Docker

[docs/self-hosting.md](docs/self-hosting.md) covers running the production stack on your own
host: the minimum `.env.prod`, ingress, the optional Postgres add-on (`make prod SELFHOST=1`),
updates and backups.

### Storing files on the server's disk

The production compose stack can keep broker documents and receipts on the server instead of
in an S3 bucket. Set this in `.env.prod`:

```bash
STORAGE_PROVIDER=folder
```

Folder storage signs its download links with `DB_ENCRYPTION_KEY`, so that must be set. The
files go to `/app/storage` in the `api` container, which is the named volume `apistorage`
(`pocket-portfolio-tracker_apistorage` on the host). **Include that volume in your backups**:
the database only records that a file exists. Do not set `STORAGE_FOLDER_PATH`; a path outside
`/app/storage` is not on the volume (delete the line if you copied `.env.example`).

`STORAGE_PUBLIC_URL` is what goes in front of `/storage/…` in a download link. In this stack
the API is not public, so it defaults to `/api/backend` (also when set empty in `.env.prod`):
the link then goes through the web app's same-origin proxy, which needs a signed-in browser
session. You do not need to set it. Set an absolute API origin (`https://api.example.com`)
only if you expose the API's `/storage` route there yourself.

Check these before you update an existing deployment:

- `STORAGE_BUCKET` no longer defaults to `screenshots`. With S3, set it (to `screenshots` if
  that is the bucket you use), or the API refuses to start. If you ever pressed Save in
  **Admin → Storage** without having set it, the old default may be saved there: check the
  bucket shown is one you own.
- Earlier versions of the compose file ignored `STORAGE_PROVIDER`. If you use S3 and your
  `.env.prod` still says `folder` (as `.env.example` does), change it to `s3`.
- A choice saved in **Admin → Storage** wins over `.env.prod`, folder path included. If you
  saved "Folder" there before, set the path to `/app/storage`. Files already stored under
  another path are inside the old container: copy them out (`docker cp`) before recreating it.
- Switching providers does not move existing files.

### Self-hosting without Authentik

Set `AUTH_LOCAL_SECRET` (leave `AUTHENTIK_ISSUER` unset) and start the app as usual. With
no users in the database yet, the root page shows a one-time "create your admin account"
form instead of a login form — that request (`POST /auth/local/setup`) is only ever
accepted while the `users` table is empty, so the flow closes itself permanently the
moment it's used. From there, sign in with those credentials and change your password
from `/settings`. An admin can create further users, reset a locked-out user's password,
and promote/demote admin in **Admin → Users** (there's no self-service password reset,
since this project has no mailer). `docker-compose.prod.yml` forwards `AUTH_LOCAL_SECRET` to both `api` and `web`.

`AUTH_LOCAL_SECRET` must be at least 32 characters (`openssl rand -base64 48`); the API
refuses to start with a shorter value. It can also be supplied as a file via
`AUTH_LOCAL_SECRET_FILE` (Docker/Kubernetes secrets; the file wins over the inline value) —
the web container only checks that the variable is non-empty, so keep setting it there too.
Locally issued tokens carry an `iss`/`aud` and are verified against them, so tokens issued
by an older version stop working after the upgrade and users sign in again. Changing a
password (`POST /auth/local/change-password`, or an admin reset) revokes that user's
personal access tokens unless `keepTokens: true` is passed, and an admin reset of an
OIDC-only user (no local password, signs in via Authentik) is refused unless the request
sets `allowLocalFallback: true`.

**Locked out.** If no admin can sign in, reset a password from the command line. It prints a
temporary password once, ends the account's existing sessions and revokes its personal
access tokens. Sign in with it and change it in **Settings**.

```bash
# local checkout (reads DATABASE_URL from .env)
npm run auth:reset-password --workspace @portfolio/api -- <email>

# production containers
docker compose -f docker-compose.prod.yml -f docker-compose.prod.override.yml --env-file .env.prod \
  exec api node services/api/dist/db/reset-password.js <email>
```

With the embedded `pglite://` database, stop the API first: only one process may open it.
An account that only signs in through Authentik is refused unless you add
`--allow-local-fallback`. Both this command and an admin's reset in **Admin → Users** only
set a password that can actually sign in when local password auth is enabled
(`AUTH_LOCAL_SECRET` set); without it `POST /auth/local/login` answers `503 auth_not_configured`,
and `auth:reset-password` refuses to run.

**Moving from local accounts to Authentik.** If both are configured, a first OIDC login
whose e-mail matches an existing local account re-binds that account to the OIDC identity
(keeping its data). This only happens when the token carries `email_verified: true`;
otherwise the API answers `401 {"error":"email_unverified"}` and changes nothing. The
assumption is that Authentik accounts are admin-created and users cannot self-register or
edit their e-mail to an unverified value — if your Authentik policy differs, keep that
check in mind (and make sure your e-mail scope maps `email_verified` truthfully).

`NODE_ENV` defaults to `production` when unset. Personal access tokens are admin only when
it is explicitly `development` (the `.env.example` default for local dev); never set that
on a deployment.

### Deleting an account

Anyone can delete their own account in **Settings → Maintenance → Delete account**: the user,
every depot, transaction and stored document, the broker connections and the access tokens.
A local account confirms with its current password, a single sign-on account with its e-mail
address; signing in through Authentik again creates a new, empty account, while a token issued
before the deletion is refused. If a stored file cannot be removed, the account is kept and the
request can be repeated. An admin who is the
only admin cannot delete themselves while other users exist (make another user an admin first).
The sole user of an install can, which resets it: with no users left, the root page offers the
"create your admin account" form again (local auth). Server-wide settings and cached market
data stay, and so does an audit-log entry naming the deleted account's sign-in subject (for a
local account that contains the e-mail address).

## Conventions

- **ESM throughout** (`"type": "module"`); `.ts` sources import with `.js` specifiers
  (NodeNext). Prefer `import type`.
- **Money is never a float** — Postgres `numeric`/decimal; every amount carries a currency.
- **Transactions are the source of truth.** Everything else is derived in `packages/core`.
- **Imports never auto-commit.** Screenshot/CSV parses become _draft_ records the user
  confirms before a transaction is written; imports are idempotent. Raw screenshots are
  deleted after a confirmed parse (parsed JSON is kept).
- **Conventional Commits** (Release Please cuts versions). `detect-secrets` runs in
  pre-commit/CI.

## Testing

Vitest, with a 70% coverage gate (lines/functions/branches/statements) enforced locally
and in CI. The API uses embedded **PGlite** so tests need no external Postgres; routes use
`app.inject()`. The web app tests with jsdom + React Testing Library. `npm test` runs every
workspace; `npm run test:coverage` merges coverage into `./coverage`.

## CI/CD

GitHub Actions in `.github/workflows/` are thin callers of the reusable workflows in
[`s3ntin3l8/.github`](https://github.com/s3ntin3l8/.github): lint, typecheck,
test:coverage and build fan out via Turbo, then a Docker image is built from the root
`Dockerfile`. Releases are automated via
[Release Please](https://github.com/googleapis/release-please).

## License

Copyright (C) 2026 Björn Hansen

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU Affero General Public License as published by the Free
Software Foundation, either version 3 of the License, or (at your option) any
later version (SPDX: `AGPL-3.0-or-later`). See [LICENSE](LICENSE).
