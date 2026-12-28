# Contributing

## Setup

```bash
npm install                # installs all workspace deps (single root lockfile)
cp .env.example .env       # defaults to embedded PGlite + local-folder storage
make dev-setup              # builds the workspace packages, links .env into apps/web, seeds the demo dataset
make install-hooks          # pre-commit + pre-push git hooks (see below)
```

See the Quick Start in `README.md` for running the app locally, and
[`AGENTS.md`](AGENTS.md) for the full architecture/layout tour.

### The embedded database (PGlite) and its Postgres version

Tests, e2e and the default dev setup run on PGlite, an embedded Postgres. A PGlite minor can
change the Postgres major (0.4 = PostgreSQL 17, 0.5 = 18, 0.6 = 19), so check its release
notes on each bump. PGlite 0.6 is **PostgreSQL 19**, newer than the `postgres:17-alpine` of
`docker-compose.yml` (`make services`, the Postgres-parity path). Only dev and test use it:
the production image installs without dev dependencies and talks to the real Postgres that
`DATABASE_URL` names.

Postgres can't open a data directory written by another major, so a PGlite upgrade across
one leaves an existing `.pglite-dev` unopenable. The API then fails at startup with an error
naming both versions. The dev database holds only the demo seed: `make dev-reset && make
dev-setup` recreates it (`dev-reset` also clears local file storage, `.storage/`). To keep data
you added yourself, dump it with the old PGlite first, delete only `.pglite-dev/`, and restore
the dump into a fresh directory (<https://pglite.dev/docs/upgrade>). PGlite bumps are
excluded from Dependabot's weekly group, so each one arrives as its own PR.

## Before opening a PR

`make install-hooks` wires up local git hooks that catch most of this
automatically — `pre-commit` runs detect-secrets, Prettier, and ESLint;
`pre-push` additionally runs the full test suite and a typecheck. Run the
same checks manually before opening a PR:

```bash
npm run lint && npm run typecheck && npm run test:coverage && npm run format:check
```

If `npm run format:check` fails, `npm run format` applies the fix in place.

If you changed what a screen looks like, run `make visual-check ROUTES=<routes>` (needs Docker; it
compares the merge base with your tree and writes `visual/.out/check/report/`), put the result in
the PR's **Visual check** section. Every PR or issue that can change code also carries a
`<!-- visual-expect: scene-a, scene-b -->` comment (or `<!-- visual-expect: none -->`) naming scenes from
`visual/scenes.json`: CI then renders only those plus a smoke set. Without it, or with an unknown name, a
render-harness change or a fork's PR, CI renders every scene. Checks in two worktrees can run at the same time: the demo takes ports
3915 (web) and 3910 (API), or the next free pair when those are taken, and prints which. To fix them, set
`VISUAL_WEB_PORT` / `VISUAL_API_PORT` (a taken one is an error). A web port other than 3915 has its own base
cache, so its first run renders the base again. The README images are not part of a UI PR: the weekly `visual-refresh`
workflow regenerates them from `main` and opens or updates one `chore(web): refresh screenshots` PR when they
drift. Comment `/refresh-visuals` on any PR (repository writers; anyone else is skipped silently) to run
that refresh now, once your change is merged (it renders `main` into the rolling PR, never into the PR you
comment on); `make screenshots` renders them locally (see "Reproducing the screenshots" in the README). The refresh pushes with `GITHUB_TOKEN`, so the PR's checks would wait at
`action_required`; the workflow approves them itself, only for the commit it just pushed. If checks never start on such a PR, approve them by hand in
the Actions tab.

If you changed the Drizzle schema (`packages/db/src/schema/*.ts`), also run
`npm run db:generate --workspace @portfolio/db` and commit the generated
migration under `packages/db/drizzle/`.

If you changed the vendored Trade Republic Python code
(`services/api/python`), run `npm run test:py --workspace @portfolio/api`
(needs the `.venv-pytr` venv — `make pytr-venv` creates it).

All issues and pull request descriptions must adhere to the standard
templates:

- Issue blueprint: [.github/ISSUE_TEMPLATE/issue-blueprint.md](.github/ISSUE_TEMPLATE/issue-blueprint.md)
- PR template: [.github/pull_request_template.md](.github/pull_request_template.md)

The templates enforce checking all guidelines (lint, typecheck, test,
format-check, migrations) before submission. Fill them in rather than
skipping them.

## Web e2e (Playwright)

`apps/web/e2e/` is the app's browser suite: real-browser specs for activity, accounts,
add/import, the assistant, the app frame, the holdings map, reports, settings, switches,
top-level pages and the command bar. They are **not** part of
`npm test` — they are a separate suite that runs in its own CI jobs (`e2e-shard` in
`.github/workflows/ci-cd.yml`, gated by `e2e`). One-time: `npx playwright install chromium`. Then, from the
repo root:

```bash
npm run e2e --workspace @portfolio/web
```

Playwright's `webServer` boots a `make dev`-equivalent stack on its own ports (API `3101`,
web `3105`; override with `E2E_API_PORT` / `E2E_WEB_PORT`): the API on a throwaway PGlite
database (`.pglite-e2e/`, wiped and re-seeded with the demo dataset on every run) and
`next dev`, with the `DEV_AUTH_TOKEN` bypass. No `.env` is needed, and it does not touch
your normal dev database. The first run compiles routes in `next dev`, so allow a few
minutes. Failure traces land in `apps/web/test-results/`.

Those specs never use a session, so sign-in has its own suite: `npm run e2e:auth --workspace
@portfolio/web` runs `apps/web/e2e-auth/` against a second stack with `AUTH_LOCAL_SECRET`, no
`DEV_AUTH_TOKEN` and an empty database (`.pglite-e2e-auth/`; API `3111`, web `3115`, override with
`E2E_AUTH_API_PORT` / `E2E_AUTH_WEB_PORT`). It covers first-run setup, local sign-in, the session
through `/api/backend` and sign-out; CI runs it on the first shard.

**Build the workspace packages first** — the API resolves `@portfolio/core`,
`@portfolio/db` and the other workspace packages from their `dist/` folder, so a fresh
checkout has no `dist/` to run against:

```bash
npm run build
```

(That is what each CI shard does too, with `npx turbo run build --filter=@portfolio/api...`.
Skipping it is the classic "column does not exist" / "cannot find module" failure — the
compiled `dist/` and the checked-out migrations have to agree.)

CI splits the suite into two shards (`--shard=1/2` and `--shard=2/2`): two `e2e-shard` jobs,
each with its own API, database and `next dev`, because one stack can only take one worker.
Every spec file must therefore pass without the files that ran before it. The `e2e` job is
the required check: it fails unless every shard succeeded.

In CI each shard additionally writes an HTML report to `apps/web/playwright-report/`, and every
completed shard uploads it — together with the failure traces — as the `playwright-report-1`
or `playwright-report-2` artifact. The `Run e2e` step has its own 20-minute timeout (under the
job's 30), so a hung suite fails that step instead of being cancelled: the job continues and the
diagnostics are still uploaded.

## Branching

Branch off the **latest remote** default branch, not your local one —
`git fetch` updates `origin/*` but never fast-forwards a local `main`, so a
stale local `main` is what makes a PR show up as "out-of-date with the base
branch" the moment it's opened:

```bash
git fetch origin && git checkout -b <branch> origin/main
```

No direct commits to `main` — always branch and open a PR.

## PR title

Must use a [Conventional Commits](https://www.conventionalcommits.org/)
prefix (`feat:`, `fix:`, `chore:`, `docs:`, ...) — this repo squash-merges
most PRs and Release Please parses the merge commit subject (which defaults
to the **PR title**) to cut versions/changelogs. An unprefixed title
silently drops the change from `CHANGELOG.md`.

## Keep descriptions and commit messages generic

PR/issue descriptions **and commit messages** must not contain personal or
account-holder names, or private account specifics (depot/account numbers,
exact balances). Describe the change and the class of problem, not the
individual account that surfaced it. This matters most for commit
messages — no pre-commit hook catches it, and Release Please copies commit
subjects into `CHANGELOG.md` permanently.

## Branch protection

`main` requires a PR (no direct pushes, no admin bypass) and these status
checks: `test-node / lint-and-test`, `test-node / test-merge`, `test-python`,
`dependency-review / dependency-review`, `File length / File length`, CodeQL's
`analyze / Analyze (javascript-typescript)`, and `e2e`. `test-node / test-merge` fails when any
of the four test shards fails or the merged coverage is under the floor. `e2e` takes up to about
10 minutes (its two shards run in parallel); rerun or fix a flaky spec, don't bypass the check.
A clean local run of the commands above should mean a clean CI run.

<!-- mullion:pointer:start -->

See `AGENTS.md`'s Workflow Conventions section for our process rules.
<!-- mullion:pointer:end -->

<!-- mullion:moved:start -->

## CI internals

`.github/workflows/` are thin callers of the reusable workflows in
[`s3ntin3l8/.github`](https://github.com/s3ntin3l8/.github): `ci-cd.yml` runs
**ci-node** at the root (so root scripts fan out via Turbo: lint, typecheck, build),
plus self-contained jobs — **test-python** (pytest over `services/api/python`, the
vendored pytr extraction tests — not covered by ci-node), **e2e-shard** (the Playwright
suite in `apps/web/e2e/` in two shards, which needs its own job because the shared reusable
workflow exposes no e2e input) and **e2e** (the one required result of both shards) — then
two parallel
**docker-publish** jobs (root `Dockerfile` → `@portfolio/api`, and `apps/web/Dockerfile`
→ `@portfolio/web`) once `test-node`, `test-python` and `e2e` pass. `release-please.yml` mirrors the same
two-image publish on releases. Tests run
**sharded 4-way** (`test-shards: "4"`) via `test:coverage:sharded` — the same Vitest
coverage run as `test:coverage`, but with `coverage.thresholds` disabled per-shard
(a single shard's inherently-partial coverage would otherwise trip the 70% gate); the
merged coverage across all 4 shards is what's actually checked against
`coverage-fail-under`, in a `test-merge` job that runs after the shard matrix. Turbo's
build/lint/typecheck cache is also persisted across runs (`turbo-cache: true`), and so is
Next's own `.next/cache` (`next-cache: true`; turbo's `outputs` exclude it, so the two don't
overlap).
Sharding + caching cut the job from ~5m30s to ~2m (live-validated via a smoke-test PR
before adopting).
The Actions cache is limited to 10 GB per repository. Turbo's key is per commit with a restore-key
fallback, so without a bound each entry carries every earlier build's artifacts: `cacheMaxSize` in
`turbo.json` caps the local cache (CI's and your own). `actions-cache-prune.yml` (weekly, and when a PR
closes) drops closed PRs' entries and any not restored for 7 days (visual-check base renders
included; GitHub evicts those itself), and keeps the newest `turbo-` and `nextjs-` entry per ref;
dispatch it with `dry-run` ticked to see what it would delete. The two image builds do not use the Actions
layer cache (`cache-mode: "off"` on every `docker-publish` caller): `COPY . .` precedes `npm ci`, so a build
restored almost nothing while each merge wrote about 0.6 GB of `buildkit-blob` entries (#1614).
Caller jobs invoking reusable workflows with write scopes **must declare a
`permissions:` block** or the run fails at startup. `codeql`, `dependency-review`,
`release-please`, `ghcr-cleanup` are also wired.

`codeql` and `dependency-review` are gated on `github.event.repository.private == false`
— they need GitHub Advanced Security, which is free on public repos but not private ones.
The repo **is public** (confirmed 2026-07-16), so both are live on every PR, not
conditionally skipped.

Two more workflows are mention-triggered, not push/PR-triggered: **`claude-code.yml`** runs
Claude Code itself against `@claude`-mentioned issues/PR comments/reviews; **`hermes.yml`**
runs an on-demand PR review bot on `@s3ntin3l8-hermes` comment mentions (guarded against
re-triggering itself via `github.actor`, since a submitted review's body also matches the
mention substring — see the in-file comment on the Claude→Hermes cascade, `.github#527`).
`claude-code.yml` is a thin caller of the reusable `claude-code.yml` in `s3ntin3l8/.github`
(same `workflow_call` pattern as `hermes.yml`/`hermes-review.yml`) — the trusted-commenter
gate, Node setup, and review-capable tool grants (including
`mcp__github_inline_comment__create_inline_comment` for inline suggested edits, plus
`gh pr review` for a formal Approve/Request-Changes verdict) live there once, shared with
`runway-ai-usage-tracker` and `claude-remote-session` (`.github#34`).
<!-- mullion:moved:end -->
