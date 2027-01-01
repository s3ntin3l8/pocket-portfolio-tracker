import Fastify, { type FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import env from "@fastify/env";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

const schema = {
  type: "object",
  required: [],
  properties: {
    NODE_ENV: {
      type: "string",
      default: "production", // fail-closed: dev-only privileges need an explicit "development"
      enum: ["development", "production", "test"],
    },
    PORT: {
      type: "number",
      default: 3000,
    },
    // Bind address. All interfaces by default (the container's network is the
    // boundary); the demo instance binds 127.0.0.1 only.
    HOST: {
      type: "string",
      default: "0.0.0.0",
    },
    LOG_LEVEL: {
      type: "string",
      default: "info",
      enum: ["fatal", "error", "warn", "info", "debug", "trace"],
    },
    DATABASE_URL: {
      type: "string",
      default: "postgres://postgres:postgres@localhost:5432/portfolio",
    },
    DB_ENCRYPTION_KEY: {
      type: "string",
      default: "",
    },
    // Web Push (installed-PWA notifications). All three unset = push is off and every send is
    // a no-op. Generate a pair with `make vapid-keys`. The private key is a secret.
    VAPID_PUBLIC_KEY: {
      type: "string",
      default: "",
    },
    VAPID_PRIVATE_KEY: {
      type: "string",
      default: "",
    },
    // A `mailto:` or https URL the push service can contact the operator at.
    VAPID_SUBJECT: {
      type: "string",
      default: "",
    },
    // Migration aid only: accept stored values lacking the `enc:` prefix (rows written
    // before encryption was enabled). Leave false once existing rows are re-encrypted.
    DB_ENCRYPTION_ALLOW_PLAINTEXT: {
      type: "boolean",
      default: false,
    },
    AUTHENTIK_ISSUER: {
      type: "string",
      default: "",
    },
    AUTHENTIK_AUDIENCE: {
      type: "string",
      default: "",
    },
    AUTHENTIK_JWKS_URL: {
      type: "string",
      default: "",
    },
    // Authentik group whose members are admins (may configure data providers from the
    // UI). Empty ⇒ no admins. The group must be emitted in the token's `groups` claim.
    AUTHENTIK_ADMIN_GROUP: {
      type: "string",
      default: "",
    },
    // Local password auth fallback (no Authentik needed). When set, the API accepts JWTs
    // signed with this key (HS256) from /auth/local/login and the web app uses a
    // credentials-based login form instead of Authentik OIDC. Must be a strong random
    // secret — use the same value in both API and web env configs.
    AUTH_LOCAL_SECRET: {
      type: "string",
      default: "",
    },
    CORS_ORIGIN: {
      type: "string",
      default: "",
    },
    // Public origin of the web app (https://pocket.example.com). Only used to turn the relative
    // import-review path into a link an external AI client (MCP) can open; unset = path only.
    // --- OAuth for AI connectors (claude.ai / mobile → /mcp). See docs/mcp.md. ---
    // Public origin of THIS API (https://api.example.com): the OAuth protected-resource
    // metadata and the WWW-Authenticate challenge point clients at it. Unset = no OAuth
    // discovery (personal access tokens keep working).
    PUBLIC_API_URL: {
      type: "string",
      default: "",
    },
    // client_id of a dedicated Authentik OAuth provider for the connector. Its tokens are
    // accepted next to the normal web-login ones, with PAT-like read/write scope.
    AUTHENTIK_MCP_AUDIENCE: {
      type: "string",
      default: "",
    },
    // Issuer of that provider (its URL contains the application slug, so it differs from
    // AUTHENTIK_ISSUER). Defaults to AUTHENTIK_ISSUER.
    AUTHENTIK_MCP_ISSUER: {
      type: "string",
      default: "",
    },
    // Scope that upgrades a connector token from read-only to write (draft-only tools).
    MCP_WRITE_SCOPE: {
      type: "string",
      default: "pocket:write",
    },
    PUBLIC_WEB_URL: {
      type: "string",
      default: "",
    },
    RATE_LIMIT_MAX: {
      type: "number",
      // Per verified credential, else per client IP (see plugins/security.ts). One
      // server-rendered page fans out to 10-15 API calls, so the budget is page-shaped
      // rather than request-shaped.
      default: 600,
    },
    RATE_LIMIT_WINDOW: {
      type: "string",
      default: "1 minute",
    },
    // In-app assistant cost cap: chat turns per user per hour (each turn can run several
    // model calls). Per user, not per credential — a refreshed login token must not reset it.
    ASSISTANT_RATE_LIMIT_MAX: {
      type: "number",
      default: 30,
    },
    TRUSTED_PROXY_CIDRS: {
      type: "string",
      default: "",
    },
    // How long a cached last-price stays fresh before a live re-fetch (ms).
    MARKET_DATA_TTL_MS: {
      type: "number",
      default: 900000, // 15 minutes
    },
    // --- Trade Republic (pytr) ---
    // Interpreter that runs the vendored pytr entrypoints; the venv's python in prod.
    PYTR_PYTHON_BIN: {
      type: "string",
      default: "python3",
    },
    // How pytr mints the AWS-WAF token at pairing time: the no-browser solver.
    // (pytr's 'playwright' strategy is an optional extra we don't install.)
    PYTR_WAF_STRATEGY: {
      type: "string",
      default: "awswaf",
      enum: ["awswaf"],
    },
    // Master switch for the Trade Republic feature (subprocess + routes).
    PYTR_ENABLED: {
      type: "boolean",
      default: true,
    },
    // --- Interactive Brokers (Flex Web Service) ---
    // Base URL for the Flex Web Service (override for testing/staging).
    IBKR_FLEX_BASE_URL: {
      type: "string",
      default: "https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService",
    },
    // pg-boss cron for the daily IBKR Flex sync (EOD data — daily, not hourly).
    IBKR_SYNC_CRON: {
      type: "string",
      default: "0 2 * * *", // daily 02:00 UTC (~09:00 WIB)
    },
    // --- Object storage (S3-compatible: MinIO, AWS, Supabase /storage/v1/s3, R2) ---
    // Env-level default active provider ("s3" | "folder") when the storage_settings table
    // has no row yet (first boot) — see resolveStorageSettings/getStorageSettingsResponse
    // in services/storage-settings.ts. A DB row always overrides this.
    STORAGE_PROVIDER: {
      type: "string",
      default: "s3",
    },
    // Endpoint URL for S3-compatible backends. Leave blank to use AWS's default endpoint.
    // MinIO (local): http://localhost:9000
    // Supabase Storage: https://<project>.supabase.co/storage/v1/s3
    STORAGE_ENDPOINT: {
      type: "string",
      default: "",
    },
    STORAGE_REGION: {
      type: "string",
      default: "us-east-1",
    },
    // No default: a made-up name would be somebody else's bucket. With S3 as the provider,
    // startup refuses an empty value (see plugins/storage.ts).
    STORAGE_BUCKET: {
      type: "string",
      default: "",
    },
    STORAGE_ACCESS_KEY: {
      type: "string",
      default: "",
    },
    STORAGE_SECRET_KEY: {
      type: "string",
      default: "",
    },
    // true for MinIO and Supabase (path-style URL), false for AWS (virtual-hosted-style).
    STORAGE_FORCE_PATH_STYLE: {
      type: "boolean",
      default: true,
    },
    // Default presigned-URL TTL in seconds (used by app.storage.getSignedUrl).
    STORAGE_SIGNED_URL_TTL: {
      type: "number",
      default: 3600,
    },
    // Base directory for the folder (local-disk) storage provider.
    // Resolved relative to the API working directory; use an absolute path for production.
    STORAGE_FOLDER_PATH: {
      type: "string",
      default: "./.storage",
    },
    // External origin used to build folder-provider signed URLs (e.g. https://api.example.com).
    // Empty ⇒ root-relative path (/storage/…) — correct for same-origin reverse-proxy topology.
    STORAGE_PUBLIC_URL: {
      type: "string",
      default: "",
    },
    // --- FX ---
    // "none" disables live FX lookups (cached/seeded rates only); "" picks a provider.
    FX_PROVIDER: {
      type: "string",
      default: "",
      enum: ["", "none"],
    },
    FX_BASE_URL: {
      type: "string",
      default: "",
    },
    // --- Market data. A credential stored by an admin wins over these. ---
    TWELVEDATA_API_KEY: {
      type: "string",
      default: "",
    },
    GOLDAPI_KEY: {
      type: "string",
      default: "",
    },
    EODHD_API_KEY: {
      type: "string",
      default: "",
    },
    COINGECKO_API_KEY: {
      type: "string",
      default: "",
    },
    OPENFIGI_API_KEY: {
      type: "string",
      default: "",
    },
    ANTAM_BUYBACK_URL: {
      type: "string",
      default: "",
    },
    GALERI24_BUYBACK_URL: {
      type: "string",
      default: "",
    },
    UBS_BUYBACK_URL: {
      type: "string",
      default: "",
    },
    NAV_BASE_URL: {
      type: "string",
      default: "",
    },
    // Instrument enrichment from Boerse Frankfurt. Only "true" switches it on.
    BORSE_FRANKFURT_ENABLED: {
      type: "boolean",
      default: false,
    },
    OLLAMA_VISION_MODEL: {
      type: "string",
      default: "",
    },
    // Request timing output. Only "true" switches it on.
    TIMING_ENABLED: {
      type: "boolean",
      default: false,
    },
    // Directory for rolling log files. Empty (default) = disabled; logs go to stdout only.
    // Set to an absolute path (e.g. /var/log/api) or a relative one (e.g. ./logs) in .env
    // to also persist logs to a rotating file (daily rotation, 20 MB size cap, 14-day retention).
    // The directory is created automatically. Docker/production environments that capture
    // stdout via journald/CloudWatch should leave this unset.
    LOG_DIR: {
      type: "string",
      default: "",
    },
  },
};

/**
 * Resolve `*_FILE` indirection for known env vars: if `FOUND_X_FILE` points to a readable
 * file, replace `FOUND_X` with the file's trimmed contents. This is the standard Docker /
 * Kubernetes / Docker-Swarm convention for handing secrets to a process — the secret value
 * never appears in `docker inspect` output, environment listings, or core dumps, only its
 * on-disk path. `_FILE` takes precedence over the inline `VAR` when both are set.
 *
 * Reads happen at startup, so a later mount (e.g. a Docker secret appearing after the
 * process boots) won't be picked up — that's intentional, secrets must be present at boot.
 *
 * Loud failure on a missing/unreadable file: a misconfigured secret MUST NOT silently fall
 * back to "" or to the inline value, because that produces a running service that appears
 * up but authenticates with the wrong key (or no key at all).
 */
export function resolveFileSecrets(
  prefixes: readonly string[] = [
    "DB_ENCRYPTION_KEY",
    "STORAGE_SECRET_KEY",
    "AUTH_LOCAL_SECRET",
    "VAPID_PRIVATE_KEY",
  ],
) {
  for (const prefix of prefixes) {
    const filePath = process.env[`${prefix}_FILE`];
    if (!filePath) continue;
    let raw: string;
    try {
      raw = fs.readFileSync(filePath, "utf8");
    } catch (err) {
      const reason = (err as NodeJS.ErrnoException).code ?? "unknown";
      throw new Error(
        `Cannot read ${prefix}_FILE at ${filePath} (${reason}). Refusing to start with a missing secret.`,
        { cause: err },
      );
    }
    const value = raw.trim();
    if (!value) {
      throw new Error(
        `${prefix}_FILE at ${filePath} is empty. Refusing to start with an empty secret.`,
      );
    }
    // Overwrite the inline var so @fastify/env picks up the file's contents below.
    process.env[prefix] = value;
  }
}

/** Whether @fastify/env should read a developer's `.env`.
 *
 * Tests stay hermetic. Vitest sets `VITEST` for the whole run, including the case
 * that deletes `NODE_ENV` to prove the fail-closed default (#1154). Checking only
 * `NODE_ENV !== "test"` is wrong for that case: `undefined !== "test"`, so the
 * plugin loaded `.env`, and `.env.example` ships `NODE_ENV=development` — which
 * makes a personal access token an admin. `NODE_ENV=test` still skips dotenv
 * outside Vitest (one-off runners that aren't Vitest).
 */
export function shouldLoadDotenv(env: NodeJS.ProcessEnv = process.env): boolean {
  return !env.VITEST && env.NODE_ENV !== "test";
}

/**
 * Copy the working directory's `.env` into `env` before anything reads it. `buildApp`
 * needs `TRUSTED_PROXY_CIDRS`, `LOG_DIR` and `LOG_LEVEL` to build the logger and the
 * Fastify instance, which happens before `envPlugin` (and its dotenv load) can run.
 *
 * Same file and parser as `@fastify/env`, and a variable that is already set (even to
 * "") is left alone, so precedence stays: real environment first, then `.env`.
 */
export function loadDotenvEarly(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): void {
  if (!shouldLoadDotenv(env)) return;
  let content: string;
  try {
    content = fs.readFileSync(path.join(cwd, ".env"), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
  for (const [key, value] of Object.entries(parseEnv(content))) {
    if (env[key] === undefined) env[key] = value;
  }
}

/**
 * These two switches are on only for the exact value "true". Any other set value (including
 * "" or "1") has always meant off, so map it to "false" instead of failing validation.
 *
 * Deliberately rewrites `env` in place, like `resolveFileSecrets`: @fastify/env reads it next.
 */
function normalizeSwitches(env: NodeJS.ProcessEnv = process.env): void {
  for (const key of ["BORSE_FRANKFURT_ENABLED", "TIMING_ENABLED"]) {
    if (env[key] !== undefined && env[key] !== "true") env[key] = "false";
  }
}

/** Minimum length of AUTH_LOCAL_SECRET (the HS256 signing key for local-login JWTs). */
export const MIN_AUTH_LOCAL_SECRET_LENGTH = 32;

export const envPlugin = fp(async (app) => {
  resolveFileSecrets();
  normalizeSwitches();
  await app.register(env, {
    schema: schema,
    // Don't read the developer's .env during tests — keep them hermetic (#1154).
    dotenv: shouldLoadDotenv(),
  });
  const localSecret = app.config.AUTH_LOCAL_SECRET;
  if (localSecret && localSecret.length < MIN_AUTH_LOCAL_SECRET_LENGTH) {
    throw new Error(
      `AUTH_LOCAL_SECRET must be at least ${MIN_AUTH_LOCAL_SECRET_LENGTH} characters ` +
        `(got ${localSecret.length}). Generate one with: openssl rand -base64 48`,
    );
  }
});

export type AppConfig = FastifyInstance["config"];

/** The validated config for a command-line script, which has no app of its own. */
export async function loadConfig(): Promise<AppConfig> {
  loadDotenvEarly();
  const app = Fastify();
  await app.register(envPlugin);
  const { config } = app;
  await app.close();
  return config;
}

declare module "fastify" {
  interface FastifyInstance {
    config: {
      NODE_ENV: "development" | "production" | "test";
      PORT: number;
      HOST: string;
      LOG_LEVEL: "fatal" | "error" | "warn" | "info" | "debug" | "trace";
      DATABASE_URL: string;
      DB_ENCRYPTION_KEY: string;
      DB_ENCRYPTION_ALLOW_PLAINTEXT: boolean;
      VAPID_PUBLIC_KEY: string;
      VAPID_PRIVATE_KEY: string;
      VAPID_SUBJECT: string;
      AUTHENTIK_ISSUER: string;
      AUTHENTIK_AUDIENCE: string;
      AUTHENTIK_JWKS_URL: string;
      AUTHENTIK_ADMIN_GROUP: string;
      AUTH_LOCAL_SECRET: string;
      CORS_ORIGIN: string;
      PUBLIC_WEB_URL: string;
      PUBLIC_API_URL: string;
      AUTHENTIK_MCP_AUDIENCE: string;
      AUTHENTIK_MCP_ISSUER: string;
      MCP_WRITE_SCOPE: string;
      RATE_LIMIT_MAX: number;
      RATE_LIMIT_WINDOW: string;
      ASSISTANT_RATE_LIMIT_MAX: number;
      TRUSTED_PROXY_CIDRS: string;
      MARKET_DATA_TTL_MS: number;
      PYTR_PYTHON_BIN: string;
      PYTR_WAF_STRATEGY: "awswaf";
      PYTR_ENABLED: boolean;
      IBKR_FLEX_BASE_URL: string;
      IBKR_SYNC_CRON: string;
      STORAGE_PROVIDER: string;
      STORAGE_ENDPOINT: string;
      STORAGE_REGION: string;
      STORAGE_BUCKET: string;
      STORAGE_ACCESS_KEY: string;
      STORAGE_SECRET_KEY: string;
      STORAGE_FORCE_PATH_STYLE: boolean;
      STORAGE_SIGNED_URL_TTL: number;
      STORAGE_FOLDER_PATH: string;
      STORAGE_PUBLIC_URL: string;
      FX_PROVIDER: "" | "none";
      FX_BASE_URL: string;
      TWELVEDATA_API_KEY: string;
      GOLDAPI_KEY: string;
      EODHD_API_KEY: string;
      COINGECKO_API_KEY: string;
      OPENFIGI_API_KEY: string;
      ANTAM_BUYBACK_URL: string;
      GALERI24_BUYBACK_URL: string;
      UBS_BUYBACK_URL: string;
      NAV_BASE_URL: string;
      BORSE_FRANKFURT_ENABLED: boolean;
      OLLAMA_VISION_MODEL: string;
      TIMING_ENABLED: boolean;
      LOG_DIR: string;
    };
  }
}
