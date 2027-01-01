# Self-hosting with Docker

This runs the production stack (`api` and `web`, pulled from GHCR) on your own host, with the
optional Postgres add-on (`docker-compose.selfhost.yml`). If you already run Postgres, see
[Bring your own Postgres](#bring-your-own-postgres).

## Prerequisites

- A Linux host with Docker Engine and the Compose plugin (`docker compose`), `git`, `make` and
  `openssl`. The `backend` network has IPv6 enabled; see the comment on it in
  `docker-compose.prod.yml` if your host needs IPv6 egress.
- A way to reach the web app: a reverse proxy (with HTTPS) or a published port, see
  [Ingress](#ingress).
- An S3-compatible bucket for uploaded documents, unless you keep them on the server's disk,
  see [Document storage](#document-storage).
- A checkout of this repository. The compose files and the Makefile come from it:

  ```bash
  git clone https://github.com/s3ntin3l8/pocket-portfolio-tracker.git
  cd pocket-portfolio-tracker
  ```

## Configure `.env.prod`

Create `.env.prod` in the repository root. Write it from the block below rather than copying
all of `.env.example`, whose defaults are for local development (an embedded database, a
localhost Ollama URL).

```bash
# Database (the add-on). The same password in both places.
POSTGRES_PASSWORD=<openssl rand -hex 32>
DATABASE_URL=postgres://pocket:<the same password>@postgres:5432/portfolio

# Encrypts stored broker and provider credentials. Back it up.
DB_ENCRYPTION_KEY=<openssl rand -base64 32>

# Web app. AUTH_URL is the exact origin you browse to (scheme, host, port).
AUTH_SECRET=<openssl rand -base64 32>
AUTH_URL=https://pocket.example.com
# Only for the Traefik override: the bare hostname, no scheme.
WEB_HOST=pocket.example.com

# Login with email and password, no identity provider. At least 32 characters.
AUTH_LOCAL_SECRET=<openssl rand -base64 48>

# Document storage (S3-compatible)
STORAGE_ENDPOINT=https://s3.example.com
STORAGE_REGION=us-east-1
STORAGE_BUCKET=pocket
STORAGE_ACCESS_KEY=<access key>
STORAGE_SECRET_KEY=<secret key>
# false for AWS S3 (then leave STORAGE_ENDPOINT empty)
STORAGE_FORCE_PATH_STYLE=true

# Release images. The default, `edge`, follows every commit on main.
IMAGE_TAG=latest
```

Replace each `<...>` with a value (for the `openssl` ones, run the command and paste its
output), then `chmod 600 .env.prod`. Notes:

- `API_URL`, the address the web app uses to reach the API, is already set to
  `http://api:3000` in `docker-compose.prod.yml`. A value in `.env.prod` is ignored.
- `POSTGRES_USER` (default `pocket`) and `POSTGRES_DB` (default `portfolio`) are optional. If
  you change them, change `DATABASE_URL` to match. Postgres applies them, and the password,
  only when it first creates its volume.
- To sign in through Authentik instead of (or as well as) local accounts, set
  `AUTHENTIK_ISSUER`, `AUTHENTIK_AUDIENCE`, `AUTHENTIK_CLIENT_ID`, `AUTHENTIK_CLIENT_SECRET`
  and `AUTHENTIK_ADMIN_GROUP`; `.env.example` explains each one. Leave `AUTH_LOCAL_SECRET`
  out if you want Authentik only.
- Compose warns about unset variables such as `AUTHENTIK_ISSUER`. That is expected for the
  parts you do not use.
- Everything else (market data keys, AI providers, notifications) is optional. See
  `.env.example`; `docker-compose.prod.yml` lists what reaches the containers.

### Document storage

The default is an S3-compatible bucket (AWS S3, Cloudflare R2, Hetzner, a MinIO you run
yourself, Supabase Storage). Create the bucket first: the API does not create it in production.

`STORAGE_BUCKET` is required with S3, and has no default: without it the API refuses to start.
If settings were saved in **Admin → Storage**, they override `.env.prod`; when they select S3
and no bucket is set in either place, the API starts but refuses every storage operation until
you enter one there.
Your browser downloads documents from signed URLs on `STORAGE_ENDPOINT`, so that address must
be reachable from the browser, not only from the server.

To keep documents on the server's disk instead, replace the `STORAGE_*` lines above with
`STORAGE_PUBLIC_URL` unset or empty (the prod stack defaults it to `/api/backend`) and
`STORAGE_PROVIDER=folder`; set an absolute API origin only if you expose `/storage` yourself.
The files then live in the `apistorage` volume, see
[Storing files on the server's disk](../README.md#storing-files-on-the-servers-disk). The
add-on ships no object store.

## Ingress

`docker-compose.prod.yml` publishes nothing. How `web` is reached goes into
`docker-compose.prod.override.yml` (gitignored), which the Makefile picks up by itself. Do not
set `name:` in it. `make prod` refuses to start without this file.

With an existing Traefik, start from the example and adapt it:

```bash
cp docker-compose.prod.override.example.yml docker-compose.prod.override.yml
docker network inspect proxy >/dev/null 2>&1 || docker network create proxy
```

With another reverse proxy on the same host, publish the web port on loopback and point the
proxy at it:

```yaml
services:
  web:
    ports:
      - "127.0.0.1:3005:3005"
```

For a trusted LAN without a proxy, use `"3005:3005"` and `AUTH_URL=http://<host-ip>:3005`.
Passwords and session cookies then travel unencrypted, and installing the app as a PWA needs
HTTPS.

## Start

```bash
make prod SELFHOST=1
```

Pass `SELFHOST=1` to **every** production target, so they all see the same services:

```bash
make prod-ps SELFHOST=1
make prod-logs SELFHOST=1
make prod-down SELFHOST=1
```

`make prod-build SELFHOST=1` builds the images from your checkout instead of pulling them.

On the first run `make prod` warns that no containers exist yet and waits five seconds. That is
expected. The API waits for Postgres to be healthy, then creates the schema. Postgres has no
published port and is only on the `backend` network.

## First run: create the admin account

With `AUTH_LOCAL_SECRET` set, open your `AUTH_URL`. While the database has no users, the page
shows a "create your admin account" form. It closes for good once a user exists, so fill it in
right after the first start, before anyone else can reach the address. Add further users under
**Admin → Users**. See also
[Self-hosting without Authentik](../README.md#self-hosting-without-authentik).

## Update

Take a [backup](#backups) first: the API applies database migrations at startup, and they
cannot be rolled back. If the update changes the Postgres image in
`docker-compose.selfhost.yml`, follow [Postgres major upgrades](#postgres-major-upgrades)
instead.

```bash
git pull
make prod SELFHOST=1
```

With `IMAGE_TAG=latest` this moves to the newest release. Read `CHANGELOG.md` for upgrade
notes.

## Backups

Back up three things:

1. the database,
2. the document storage: your bucket (with your provider's tools or a sync such as `rclone`),
   or with folder storage the [`apistorage` volume](#back-up-folder-storage),
3. `DB_ENCRYPTION_KEY`, kept somewhere other than the database dump. Without it the stored
   broker and provider credentials cannot be read, and they have to be entered again.

Keeping all of `.env.prod` in a password manager covers the third.

The commands below use this shortcut. Leave out the override file if you have none.

```bash
pocket() {
  docker compose -f docker-compose.prod.yml -f docker-compose.selfhost.yml \
    -f docker-compose.prod.override.yml --env-file .env.prod "$@"
}
```

### Dump the database

```bash
pocket exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > pocket.dump
```

The data lives in the Docker volume `pocket-portfolio-tracker_selfhost-pgdata`. Use the dump
rather than copying the volume of a running server. `docker compose down -v` and
`docker volume rm` delete it.

### Back up folder storage

Only while folder storage is active (`STORAGE_PROVIDER=folder` or Folder chosen in **Admin → Storage**). With the stack running:

```bash
pocket exec -T api tar -C /app/storage -cf - . > storage.tar
```

To put the files back, once the stack is up again:

```bash
pocket exec -T api tar -C /app/storage -xf - < storage.tar
```

`docker compose down -v` and `docker volume rm` delete this volume too.

### Restore

This replaces the current database with the dump.

```bash
pocket stop web api
pocket up -d --wait postgres
pocket exec -T postgres sh -c 'dropdb --force -U "$POSTGRES_USER" "$POSTGRES_DB" &&
  createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
pocket exec -T postgres sh -c \
  'pg_restore --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < pocket.dump
make prod SELFHOST=1
```

On a new host, put back `.env.prod` (with the same `DB_ENCRYPTION_KEY`) before restoring.

## Postgres major upgrades

The add-on stays on one Postgres major (17). A newer major cannot open the old data directory,
so moving up needs a dump and a restore. If an update changes the image tag in
`docker-compose.selfhost.yml`:

1. **Before** `git pull`, stop the app (`pocket stop web api`),
   [dump the database](#dump-the-database) and check that the dump is there.
2. `make prod-down SELFHOST=1`
3. `docker volume rm pocket-portfolio-tracker_selfhost-pgdata`
4. `git pull`
5. [Restore](#restore) the dump. Starting Postgres there creates a new, empty volume.

Minor updates (17.x) arrive with `make prod` and need none of this.

## Bring your own Postgres

Without the add-on, run plain `make prod` (no `SELFHOST`) and point `DATABASE_URL` at your
server. You need none of the `POSTGRES_*` variables.

```bash
DATABASE_URL=postgres://pocket:<password>@db.example.internal:5432/portfolio
```

- Use Postgres 17, the version the add-on and local development use.
- The role needs its own database with the right to create schemas and the `pg_trgm` extension
  (the database owner has both).
- The server must accept TLS: the API requires it for any host name other than `localhost`,
  `127.0.0.1` or `postgres`. The job queue reads its settings from the URL alone, so if your
  server refuses unencrypted connections add `?sslmode=require` (the queue's driver then also
  verifies the certificate).
- `localhost` in the URL means the API container, not your host. Use an address the container
  can reach.
- Use a direct or session-mode connection, not a transaction pooler. `.env.example` has the
  Supabase variants.
- Backups and major upgrades are yours to handle. Keep `DB_ENCRYPTION_KEY` with them.
