.DEFAULT_GOAL := help

.PHONY: help install install-hooks file-length file-length-update web-env pytr-venv vapid-keys services services-down dev dev-web dev-setup seed-demo seed-demo-login demo screenshots screenshots-landing screenshots-audit visual-check integrity dev-reset test test-coverage lint typecheck format build clean prod prod-build prod-down prod-logs prod-ps dev-clean-legacy-volumes

# Both compose files now pin an explicit `name:` (docker-compose.yml -> pocket-dev,
# docker-compose.prod.yml -> pocket-portfolio-tracker) so the dev and prod stacks never
# share a project — see the header comments in each file for why. Kept as variables here
# so all three prod targets stay in lockstep instead of repeating the flags.
COMPOSE_DEV := docker compose -f docker-compose.yml
# docker-compose.prod.yml is host-agnostic (no ingress). The per-host part — Traefik labels,
# the external `proxy` network, the optional MCP router — lives in a gitignored
# docker-compose.prod.override.yml (template: docker-compose.prod.override.example.yml) that
# is layered on automatically when present. `prod`/`prod-build` refuse to run without it
# (the site would come up with no ingress) unless FORCE=1.
PROD_OVERRIDE := docker-compose.prod.override.yml
PROD_OVERRIDE_FLAG := $(if $(wildcard $(PROD_OVERRIDE)),-f $(PROD_OVERRIDE))
# Optional Postgres add-on (docs/self-hosting.md), layered only with SELFHOST=1. It applies to
# every prod target, so stopping and inspecting see the same services as starting.
SELFHOST_FLAG := $(if $(filter 1,$(SELFHOST)),-f docker-compose.selfhost.yml)
COMPOSE_PROD := docker compose -f docker-compose.prod.yml $(SELFHOST_FLAG) $(PROD_OVERRIDE_FLAG) --env-file .env.prod
# `prod` pulls both images from GHCR (IMAGE_TAG defaults to `edge`); `prod-build`
# composes the production stack with a tiny override that re-adds local `build:`
# blocks, for testing an unmerged change on the deploy host without pushing to
# main. Override file lives at docker-compose.prod.build.yml.
COMPOSE_PROD_BUILD := docker compose -f docker-compose.prod.yml -f docker-compose.prod.build.yml $(SELFHOST_FLAG) $(PROD_OVERRIDE_FLAG) --env-file .env.prod
# Shell snippet shared by the two targets that (re)create containers.
REQUIRE_PROD_OVERRIDE = if [ ! -f $(PROD_OVERRIDE) ] && [ "$(FORCE)" != "1" ]; then \
		echo "error: $(PROD_OVERRIDE) not found — without it 'web' gets no ingress."; \
		echo "Copy docker-compose.prod.override.example.yml to $(PROD_OVERRIDE) and adapt it,"; \
		echo "or re-run with FORCE=1 if you really want the bare stack."; \
		exit 1; \
	fi

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies
	npm ci

install-hooks: ## Install pre-commit hooks (requires pre-commit installed)
	pre-commit install
	pre-commit install --hook-type pre-push

# File-size ratchet (needs Go; CI and the pre-commit hook use the same release).
FILELENGTH ?= GOTOOLCHAIN=auto go run github.com/s3ntin3l8/filelength/cmd/filelength@v0.4.0

file-length: ## Fail if a file passes 1200 code lines or a baselined file grows
	$(FILELENGTH)

file-length-update: ## Lower or drop .filelength-baseline.json entries after a split (never raises one)
	$(FILELENGTH) -update

web-env: ## Link root .env into apps/web so Next.js (cwd=apps/web) can read it
	ln -sf ../../.env apps/web/.env.local

pytr-venv: ## Create local pytr venv for Trade Republic sync (then set PYTR_PYTHON_BIN in .env)
	python3 -m venv .venv-pytr
	.venv-pytr/bin/pip install --upgrade pip
	.venv-pytr/bin/pip install -r services/api/python/requirements.txt
	@echo "Add to .env:  PYTR_PYTHON_BIN=$(CURDIR)/.venv-pytr/bin/python"

vapid-keys: ## Print a VAPID key pair for Web Push notifications (add to .env)
	@cd services/api && node --input-type=module -e "import { generateVAPIDKeys } from 'web-push'; const k = generateVAPIDKeys(); console.log('VAPID_PUBLIC_KEY=' + k.publicKey); console.log('VAPID_PRIVATE_KEY=' + k.privateKey); console.log('VAPID_SUBJECT=mailto:you@example.com')"

services: ## Start local Postgres + MinIO (optional — dev defaults to PGlite + local folder storage; use for Postgres-parity dev)
	$(COMPOSE_DEV) up -d postgres minio

services-down: ## Stop local backing services
	$(COMPOSE_DEV) down

# Explicit `pull` surfaces registry/auth errors before we tear down the running stack.
# `pull_policy: always` on both services means `up -d` alone would also pull, but doing
# it here keeps "did we get the new image?" answerable from exit code without
# inspecting recreated containers.
prod: ## Pull images from GHCR and start the production stack (docker-compose.prod.yml + docker-compose.prod.override.yml; requires .env.prod, see its header comment; SELFHOST=1 adds Postgres, on every prod-* target)
	@$(REQUIRE_PROD_OVERRIDE)
	@if [ -z "$$($(COMPOSE_PROD) ps -aq 2>/dev/null)" ]; then \
		echo "warning: no existing 'pocket-portfolio-tracker' project containers found."; \
		echo "If you expected this to adopt a running deployment, double-check the project"; \
		echo "name in docker-compose.prod.yml and that you're on the right host — otherwise"; \
		echo "this creates a fresh stack with empty volumes. Ctrl-C within 5s to abort."; \
		sleep 5; \
	fi
	$(COMPOSE_PROD) pull
	$(COMPOSE_PROD) up -d

prod-build: ## Build images locally instead of pulling from GHCR (escape hatch for testing unmerged changes on the host)
	@$(REQUIRE_PROD_OVERRIDE)
	@if [ -z "$$($(COMPOSE_PROD_BUILD) ps -aq 2>/dev/null)" ]; then \
		echo "warning: no existing 'pocket-portfolio-tracker' project containers found."; \
		echo "This will create a fresh stack with empty volumes. Ctrl-C within 5s to abort."; \
		sleep 5; \
	fi
	$(COMPOSE_PROD_BUILD) up -d --build

prod-down: ## Stop the production stack
	$(COMPOSE_PROD) down

prod-logs: ## Follow logs from the production stack
	$(COMPOSE_PROD) logs -f

prod-ps: ## Show production stack container status (plain `docker compose ps` here only shows the dev stack)
	$(COMPOSE_PROD) ps

# The API binds 127.0.0.1 in local dev (HOST), so a service that squats on the loopback
# address cannot shadow it: a more specific bind wins over the API's own *:3000, and the
# app then talks to the wrong server — every page says "Can't reach the API" while the
# API's request log stays empty (the requests never arrived). Production keeps 0.0.0.0:
# the container network is the boundary there. `turbo.json` declares HOST in the dev
# task's `env`, so turbo's env filter forwards it (it only forwards declared vars).
dev: web-env ## Start all dev servers (API + web via Turbo)
	@if lsof -nP -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1 || fuser 3000/tcp >/dev/null 2>&1; then \
		echo "error: port 3000 is already in use — the API cannot bind it."; \
		echo "Free it, then re-run 'make dev':"; \
		echo "    lsof -ti:3000 | xargs kill        # or: fuser -k 3000/tcp"; \
		exit 1; \
	fi
	fuser -k 3005/tcp 2>/dev/null || true
	HOST=127.0.0.1 npm run dev

dev-web: web-env ## Start only the web app dev server (mock data, no API needed)
	fuser -k 3005/tcp 2>/dev/null || true
	npm run dev --workspace @portfolio/web

dev-setup: web-env seed-demo ## One-shot first run: build the workspace packages, link .env into apps/web, seed the demo dataset

seed-demo: ## Build the workspace packages, then seed the rich demo dataset (deterministic dev PAT); refuses a non-PGlite DATABASE_URL unless FORCE=1
	@if [ ! -f .env ]; then \
		echo "No .env found — run: cp .env.example .env"; exit 1; \
	fi
	@db_url=$$(grep -E '^DATABASE_URL=' .env | tail -1 | cut -d= -f2-); \
	case "$$db_url" in \
		pglite://*) ;; \
		*) if [ -z "$(FORCE)" ]; then \
			echo "Refusing: .env's DATABASE_URL is not pglite:// ($$db_url)."; \
			echo "seed-demo deletes/reinserts rows by email plus global instrument rows by"; \
			echo "symbol — running it against a real database is destructive. Override with"; \
			echo "FORCE=1 if you really mean it."; \
			exit 1; \
		   fi ;; \
	esac
	@# The API's workspace packages resolve only to dist/, which a fresh clone does not have.
	npx turbo run build --filter=@portfolio/api^...
	npm run db:seed-demo --workspace @portfolio/api

demo: ## Isolated throwaway instance with the demo dataset (scratch PGlite, clean env, no .env/Docker); Ctrl-C deletes it
	node scripts/demo/instance.mjs

# Visual pipeline (s3ntin3l8/visual-kit): README and landing screenshots, audit evidence and the per-change
# visual check, all rendered in one pinned image against `make demo`. The image is pinned in visual/Dockerfile
# (Dependabot bumps it); visual/.kit/run.sh is extracted from it. Spec: visual-kit's CONTRACT.md.
VISUAL_IMAGE := visual-kit-local/pocket
VISUAL_RUN := VISUAL_KIT_IMAGE=$(VISUAL_IMAGE) visual/.kit/run.sh
# The four docs/screenshots images the PWA manifest lists; the app can only serve them from apps/web/public.
MANIFEST_SHOTS := holdings-dark-mobile insights-dark-mobile holdings-dark-desktop tax-dark-desktop

visual/.kit/run.sh: visual/Dockerfile
	docker build -q -t $(VISUAL_IMAGE) - < visual/Dockerfile
	mkdir -p visual/.kit && docker run --rm $(VISUAL_IMAGE) host-files | tar -x -C visual/.kit

screenshots: visual/.kit/run.sh ## README screenshots into docs/screenshots (committed) and the PWA manifest copies. FORCE=1 replaces a folder visual-kit did not write
	$(VISUAL_RUN) readme $(if $(FORCE),--force)
	@# The README shows stills only; the loop is for the landing page (screenshots-landing). Loops re-encode
	@# differently on every run, so keeping them here would make the weekly refresh PR itself noise.
	rm -f docs/screenshots/*.webm docs/screenshots/*.mp4 docs/screenshots/*.jpg
	mkdir -p apps/web/public/screenshots
	for s in $(MANIFEST_SHOTS); do cp docs/screenshots/$$s.png apps/web/public/screenshots/$$s.png; done

screenshots-landing: visual/.kit/run.sh ## Landing-page stills and loops into OUT (default ./landing-shots) for personal-landing
	$(VISUAL_RUN) landing --out "$(or $(OUT),landing-shots)" $(if $(FORCE),--force)

screenshots-audit: visual/.kit/run.sh ## Audit evidence for AUDIT=YYYY-MM-<scope>-<topic> into docs/audit/assets/ (local only)
	@test -n "$(AUDIT)" || { echo "AUDIT=YYYY-MM-<scope>-<topic> is required"; exit 1; }
	$(VISUAL_RUN) audit --slug "$(AUDIT)" $(if $(FORCE),--force)

# Only a whole number from 1 to 99 is forwarded. REPEAT_OK is a pinned mirror of the range visual-kit's launcher
# accepts (host/run.sh, checked against 0.5.1): if the launcher's range moves, move this list with it. An ambient REPEAT=yes, 0 or
# 100 in the environment is ignored with a warning, as the launcher does.
REPEAT_OK := 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 69 70 71 72 73 74 75 76 77 78 79 80 81 82 83 84 85 86 87 88 89 90 91 92 93 94 95 96 97 98 99
REPEAT_N := $(and $(REPEAT),$(if $(word 2,$(strip $(REPEAT))),,$(filter $(REPEAT_OK),$(strip $(REPEAT)))))
# An invalid REPEAT given on the command line is an error, before the image build: a typo must not look like a determinism check that ran once.
ifneq ($(filter visual-check,$(MAKECMDGOALS)),)
ifneq ($(strip $(REPEAT)),)
ifeq ($(REPEAT_N),)
ifeq ($(origin REPEAT),command line)
$(error REPEAT must be a whole number from 1 to 99, got "$(REPEAT)")
else
$(warning REPEAT="$(REPEAT)" from the environment is ignored: not a whole number from 1 to 99, so no determinism check runs)
endif
endif
endif
endif

visual-check: visual/.kit/run.sh ## Before/after of the routes a UI change touches (ROUTES=/en/holdings,tax) against BASE (default: merge base); REPEAT=N also recaptures the head N-1 times and fails if it is not deterministic; demo ports: VISUAL_WEB_PORT/VISUAL_API_PORT
	VISUAL_KIT_IMAGE=$(VISUAL_IMAGE) node scripts/visual-ports.mjs visual/.kit/run.sh check $(if $(ROUTES),--routes "$(ROUTES)") $(if $(BASE),--base "$(BASE)") $(if $(FORCE),--force) $(if $(REPEAT_N),--repeat "$(REPEAT_N)")

integrity: ## Run the analysis-integrity invariants against a running API with POCKET_TOKEN (see docs/integrity.md)
	node scripts/integrity-report.mjs

seed-demo-login: ## Seed demo data with local-password login instead of DEV_AUTH_TOKEN (requires SEED_DEMO_PASSWORD; see AUTH_LOCAL_SECRET)
	@if [ -z "$(SEED_DEMO_PASSWORD)" ]; then \
		echo "Set SEED_DEMO_PASSWORD, e.g.: make seed-demo-login SEED_DEMO_PASSWORD=changeme"; exit 1; \
	fi
	SEED_DEMO_EMAIL="$${SEED_DEMO_EMAIL:-demo@pocket.invalid}" SEED_DEMO_PASSWORD="$(SEED_DEMO_PASSWORD)" $(MAKE) seed-demo

dev-reset: ## Delete the PGlite dev database + local folder storage (next make dev re-creates + auto-migrates)
	rm -rf .pglite-dev services/api/.pglite-dev .storage services/api/.storage

dev-clean-legacy-volumes: ## One-time cleanup: remove dev Postgres/MinIO volumes orphaned by #658's compose project split
	docker volume rm pocket-portfolio-tracker_pgdata pocket-portfolio-tracker_miniodata

test: ## Run tests
	npm run test

test-coverage: ## Run tests with coverage
	npm run test:coverage

lint: ## Run linter
	npm run lint

typecheck: ## Run type checking
	npm run typecheck

format: ## Format with Prettier
	npm run format

build: ## Production build
	npm run build

clean: ## Remove node_modules and build/cache artifacts (all workspaces)
	rm -rf node_modules **/node_modules **/dist **/.next **/.turbo **/coverage .vitest-cache .turbo
