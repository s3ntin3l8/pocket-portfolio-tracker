import { trimTrailingSlashes } from "../lib/trim-trailing-slashes.js";
import { withTimeout } from "@portfolio/market-data";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import fp from "fastify-plugin";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { jwtVerify, createRemoteJWKSet } from "jose";
import type { JWTVerifyGetKey, JWTVerifyOptions } from "jose";
import { eq } from "drizzle-orm";
import { users, apiTokens } from "@portfolio/db";
import { ownedPortfolio } from "../routes/helpers.js";
import { wasAccountDeletedSince } from "../services/deleted-accounts.js";
import type { PortfolioWithHolder } from "../lib/portfolio.js";

// A key (local public key for tests) or a JWKS resolver function (remote, prod).
export type AuthKey = CryptoKey | Uint8Array | JWTVerifyGetKey;

/** Prefix that marks a personal access token, distinguishing it from a JWT (`eyJ…`). */
export const PAT_PREFIX = "pt_";

/** SHA-256 (hex) of a secret — what we store and look PATs up by; never the secret. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** `iss` / `aud` stamped on local-login JWTs and required when verifying them. */
export const LOCAL_JWT_ISSUER = "pocket-portfolio-tracker:local";
export const LOCAL_JWT_AUDIENCE = "pocket-portfolio-tracker:api";

// Methods a read-scoped PAT may not use. GET/HEAD/OPTIONS are always allowed.
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// --- Local password auth helpers ------------------------------------------------

const HASH_ALGO = "scrypt";
const HASH_KEYLEN = 64;
const HASH_SALT_BYTES = 16;

/** Hash a password with a random salt: `"scrypt:salt:hash"`. */
export function hashPassword(password: string): string {
  const salt = randomBytes(HASH_SALT_BYTES).toString("hex");
  const derived = scryptSync(password, salt, HASH_KEYLEN).toString("hex");
  return `${HASH_ALGO}:${salt}:${derived}`;
}

/** pw_ + 24 url-safe chars (~144 bits) — shown once, same shape as a PAT secret. */
export function generateTempPassword(): string {
  return `pw_${randomBytes(18).toString("base64url")}`;
}

/** Verify a password against a stored hash produced by `hashPassword`. */
export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== HASH_ALGO) return false;
  const [, salt, hash] = parts;
  const derived = scryptSync(password, salt, HASH_KEYLEN).toString("hex");
  // Constant-time comparison to prevent timing attacks.
  return timingSafeEqual(Buffer.from(derived), Buffer.from(hash));
}

// Fixed dummy hash used by `timingSafeVerifyPassword` when the user doesn't exist or
// has no password set — ensures the "no account" and "wrong password" code paths take
// the same time (scrypt) so a timing attacker cannot distinguish registered emails.
const DUMMY_SALT = "0000000000000000";
const DUMMY_HASH = scryptSync("dummy-password", DUMMY_SALT, HASH_KEYLEN).toString("hex");
const DUMMY_PASSWORD_HASH = `${HASH_ALGO}:${DUMMY_SALT}:${DUMMY_HASH}`;

/**
 * Verify a password, or run a dummy scrypt round to mask whether the user exists.
 * Returns false when the user/passwordHash is missing (after paying the scrypt cost),
 * so the caller cannot distinguish "no such user" from "wrong password" by timing.
 */
export function timingSafeVerifyPassword(
  password: string,
  stored: string | null | undefined,
): boolean {
  if (!stored) {
    // Pay the scrypt cost against the dummy hash so both paths take ~same time.
    verifyPassword(password, DUMMY_PASSWORD_HASH);
    return false;
  }
  return verifyPassword(password, stored);
}

/**
 * A lazy JWKS resolver that discovers the signing keys from the issuer via OIDC
 * discovery (`<issuer>/.well-known/openid-configuration` → `jwks_uri`). Lets the API
 * be configured with only AUTHENTIK_ISSUER — no separate AUTHENTIK_JWKS_URL. Discovery
 * runs once, on the first token verification, then the JWKS is cached (and refreshed
 * by `createRemoteJWKSet` as needed). Injectable fetch keeps it unit-testable.
 */
export function createIssuerJwks(
  issuer: string,
  fetchImpl: typeof fetch = fetch,
  // The JWKS builder is a seam so tests can avoid a real network fetch.
  buildJwks: (jwksUri: URL) => JWTVerifyGetKey = createRemoteJWKSet,
): JWTVerifyGetKey {
  const doFetch = withTimeout(fetchImpl);
  let jwks: JWTVerifyGetKey | null = null;
  const base = issuer.endsWith("/") ? issuer : `${issuer}/`;
  return async (protectedHeader, token) => {
    if (!jwks) {
      const res = await doFetch(new URL(".well-known/openid-configuration", base));
      if (!res.ok) throw new Error(`oidc_discovery_failed_${res.status}`);
      const doc = (await res.json()) as { jwks_uri?: string };
      if (!doc.jwks_uri) throw new Error("oidc_no_jwks_uri");
      jwks = buildJwks(new URL(doc.jwks_uri));
    }
    return jwks(protectedHeader, token);
  };
}

export interface AuthPluginOptions {
  authKey?: AuthKey;
}

export interface AuthedUser {
  id: string;
  authSub: string;
  // Derived from the Authentik `groups` claim each request — not stored on the row.
  isAdmin: boolean;
  // How this request authenticated: an interactive Authentik session ("jwt"), a local
  // password login ("local"), a personal access token ("pat"), or an OAuth access token
  // issued to an AI connector ("oauth"). Minting a new PAT or changing the password
  // requires an interactive session ("jwt" or "local").
  authMethod: "jwt" | "local" | "pat" | "oauth";
  // "write" for interactive sessions; a PAT or connector token carries its own scope
  // (read-only unless granted).
  scope: "read" | "write";
}

/**
 * True when the request authenticated with a read-scoped PAT. Side-effecting GETs
 * (enqueueing jobs, persisting provider results) must degrade to read-through-only
 * for these callers instead of spending quota or writing rows.
 */
export function isReadOnlyPat(request: FastifyRequest): boolean {
  return isDelegated(request.user) && request.user!.scope === "read";
}

/**
 * A credential handed to a tool or connector (PAT, OAuth connector token) rather than an
 * interactive login. It may never mint credentials or change the password.
 */
export function isDelegated(user: Pick<AuthedUser, "authMethod"> | undefined): boolean {
  return user?.authMethod === "pat" || user?.authMethod === "oauth";
}

/** Scopes granted to an OAuth access token (`scope` string claim, or a `scp` array). */
export function tokenScopes(payload: Record<string, unknown>): string[] {
  if (typeof payload.scope === "string") return payload.scope.split(/\s+/).filter(Boolean);
  if (Array.isArray(payload.scp))
    return payload.scp.filter((x): x is string => typeof x === "string");
  return [];
}

/** Returns the authenticated user or throws — use inside `authenticate`d handlers. */
export function requireUser(request: FastifyRequest): AuthedUser {
  if (!request.user) throw new Error("unauthenticated");
  return request.user;
}

/**
 * Authentik OIDC auth. Verifies a Bearer JWT (remote JWKS in prod, an injected key
 * in tests), then upserts the user by `sub` and sets `request.user`. The actual
 * per-route guard is the decorated `app.authenticate` preHandler.
 */
export const authPlugin = fp<AuthPluginOptions>(async (app: FastifyInstance, opts) => {
  // Prefer an injected key (tests); else an explicit JWKS URL; else derive the JWKS
  // from the issuer via OIDC discovery so AUTHENTIK_JWKS_URL is optional.
  // When neither OIDC path is configured, check for local password auth (AUTH_LOCAL_SECRET)
  // which uses a symmetric HMAC key instead of a remote JWKS.
  const usingInjectedKey = opts.authKey != null;
  const keyResolver: AuthKey | null =
    opts.authKey ??
    (app.config.AUTHENTIK_JWKS_URL
      ? createRemoteJWKSet(new URL(app.config.AUTHENTIK_JWKS_URL))
      : app.config.AUTHENTIK_ISSUER
        ? createIssuerJwks(app.config.AUTHENTIK_ISSUER)
        : null);

  // Local auth symmetric key — used alongside OIDC or as standalone fallback.
  const usingLocalAuth = app.config.AUTH_LOCAL_SECRET !== "";
  const localJwtKey: Uint8Array | null = usingLocalAuth
    ? new TextEncoder().encode(app.config.AUTH_LOCAL_SECRET)
    : null;

  // Fail closed for OIDC: a real deployment (no injected test key) must bind every token
  // to THIS service via both issuer and audience to prevent cross-client token reuse.
  // Local auth uses a private symmetric key so this check doesn't apply.
  if (keyResolver && !usingInjectedKey) {
    const missing = [
      !app.config.AUTHENTIK_ISSUER && "AUTHENTIK_ISSUER",
      !app.config.AUTHENTIK_AUDIENCE && "AUTHENTIK_AUDIENCE",
    ].filter((x): x is string => Boolean(x));
    if (missing.length > 0) {
      throw new Error(
        `Authentication is configured but ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not set — ` +
          `refusing to start with signature-only token validation`,
      );
    }
  }

  // OAuth for AI connectors (claude.ai / mobile → /mcp): a dedicated Authentik provider whose
  // tokens carry its own client_id as audience (and its own issuer, which contains the
  // application slug). Accepted next to the normal web-login tokens; see docs/mcp.md.
  const mcpAudience = app.config.AUTHENTIK_MCP_AUDIENCE;
  const mcpIssuer = app.config.AUTHENTIK_MCP_ISSUER || app.config.AUTHENTIK_ISSUER;
  const mcpKeyResolver: AuthKey | null = !mcpAudience
    ? null
    : (opts.authKey ??
      (mcpIssuer && mcpIssuer === app.config.AUTHENTIK_ISSUER && keyResolver
        ? keyResolver
        : mcpIssuer
          ? createIssuerJwks(mcpIssuer)
          : null));
  if (mcpAudience && !mcpKeyResolver) {
    throw new Error(
      "AUTHENTIK_MCP_AUDIENCE is set but there is no issuer to verify its tokens against — " +
        "set AUTHENTIK_MCP_ISSUER (or AUTHENTIK_ISSUER)",
    );
  }

  const anyAuthConfigured = keyResolver != null || localJwtKey != null || mcpKeyResolver != null;

  // A read-scoped credential may not mutate. PATs and connector tokens share this gate:
  // method-based, plus two route-level opt-ins — `config: { scope: "write" }` makes a GET that
  // mutates state or spends provider quota need a write credential, and `scope: "read"` is the
  // inverse for a POST that only reads (the MCP transport; whatever it does internally goes
  // back through the API and is gated there).
  const blockedForReadScope = (request: FastifyRequest) => {
    const routeScope = request.routeOptions?.config?.scope;
    const methodMutates = MUTATING_METHODS.has(request.method) && routeScope !== "read";
    return methodMutates || routeScope === "write";
  };

  // A 401 on the OAuth-protected MCP resource tells the client where to find the metadata
  // that starts the flow (RFC 9728 / MCP authorization).
  if (app.config.PUBLIC_API_URL && mcpAudience) {
    const metadataUrl = `${trimTrailingSlashes(app.config.PUBLIC_API_URL.trim())}/.well-known/oauth-protected-resource/mcp`;
    app.addHook("onSend", async (request, reply, payload) => {
      if (reply.statusCode === 401 && request.routeOptions?.config?.oauthResource) {
        reply.header(
          "www-authenticate",
          `Bearer resource_metadata="${metadataUrl}"${
            request.headers.authorization ? ', error="invalid_token"' : ""
          }`,
        );
      }
      return payload;
    });
  }

  app.decorate("authenticate", async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      return reply.code(401).send({ error: "missing_token" });
    }
    const token = header.slice(7);

    // Personal access token: our own long-lived credential, looked up by hash on a
    // unique index (no timing-unsafe secret comparison). PATs carry their own scope;
    // the secret is never logged. This check runs before the JWT guards below so PATs
    // work independently of any OIDC or local auth config. PATs never grant admin
    // outside local development — a leaked PAT must not be an admin credential in any
    // real deployment (test included, so this stays covered by the "never" tests).
    if (token.startsWith(PAT_PREFIX)) {
      const [row] = await app.db
        .select()
        .from(apiTokens)
        .where(eq(apiTokens.tokenHash, hashToken(token)))
        .limit(1);
      if (!row || (row.expiresAt && row.expiresAt.getTime() <= Date.now())) {
        return reply.code(401).send({ error: "invalid_token" });
      }
      const [u] = await app.db.select().from(users).where(eq(users.id, row.userId)).limit(1);
      if (!u) return reply.code(401).send({ error: "invalid_token" });
      // Stamp last-used (one indexed UPDATE) so the token list shows activity.
      await app.db
        .update(apiTokens)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiTokens.id, row.id));
      const scope = row.scope === "write" ? "write" : "read";
      if (scope === "read" && blockedForReadScope(request)) {
        return reply.code(403).send({ error: "read_only_token" });
      }
      request.user = {
        id: u.id,
        authSub: u.authSub,
        // DEV_AUTH_TOKEN (see seed-demo.ts) is a PAT, so this is the only way the
        // local dev bypass can ever see admin-only screens (storage/providers/etc.).
        isAdmin: app.config.NODE_ENV === "development",
        authMethod: "pat",
        scope,
      };
      request.userId = u.id;
      app.verifiedCredentials.add(header);
      return;
    }

    // JWT verification — try OIDC first, then local auth, in case both are configured.
    let sub: string | undefined;
    let email: string | undefined;
    let isAdmin = false;
    let emailVerified = false;
    let authMethod: AuthedUser["authMethod"] | undefined;
    let tokenIssuedAt: number | undefined;

    // Try OIDC (remote JWKS / issuer OIDC discovery)
    if (keyResolver) {
      try {
        const verifyOpts: JWTVerifyOptions = {
          issuer: app.config.AUTHENTIK_ISSUER || undefined,
          audience: app.config.AUTHENTIK_AUDIENCE || undefined,
        };
        const { payload } =
          typeof keyResolver === "function"
            ? await jwtVerify(token, keyResolver, verifyOpts)
            : await jwtVerify(token, keyResolver, verifyOpts);
        if (payload.sub) {
          sub = payload.sub;
          email = typeof payload.email === "string" ? payload.email : `${sub}@users.noreply`;
          const groups = Array.isArray(payload.groups) ? payload.groups : [];
          const adminGroup = app.config.AUTHENTIK_ADMIN_GROUP;
          isAdmin = adminGroup !== "" && groups.includes(adminGroup);
          emailVerified = payload.email_verified === true;
          authMethod = "jwt";
          tokenIssuedAt = payload.iat;
        }
      } catch {
        // OIDC verification failed — fall through to local auth if configured
      }
    }

    // Try an AI connector's OAuth token (its own audience/issuer). Treated like a PAT: read-only
    // unless it was granted MCP_WRITE_SCOPE, never admin, and no more reach than a PAT.
    let oauthScope: "read" | "write" = "read";
    if (!authMethod && mcpKeyResolver) {
      try {
        const verifyOpts: JWTVerifyOptions = { issuer: mcpIssuer, audience: mcpAudience };
        const { payload } =
          typeof mcpKeyResolver === "function"
            ? await jwtVerify(token, mcpKeyResolver, verifyOpts)
            : await jwtVerify(token, mcpKeyResolver, verifyOpts);
        if (payload.sub) {
          sub = payload.sub;
          email = typeof payload.email === "string" ? payload.email : `${sub}@users.noreply`;
          emailVerified = payload.email_verified === true;
          isAdmin = false;
          authMethod = "oauth";
          oauthScope = tokenScopes(payload).includes(app.config.MCP_WRITE_SCOPE) ? "write" : "read";
        }
      } catch {
        // Not a connector token either — fall through to local auth / 401
      }
      if (authMethod === "oauth" && oauthScope === "read" && blockedForReadScope(request)) {
        return reply.code(403).send({ error: "read_only_token" });
      }
    }

    // Try local auth (symmetric HS256 JWT signed by /auth/local/login)
    if (!authMethod && localJwtKey) {
      try {
        const { payload } = await jwtVerify(token, localJwtKey, {
          algorithms: ["HS256"],
          issuer: LOCAL_JWT_ISSUER,
          audience: LOCAL_JWT_AUDIENCE,
        });
        if (payload.sub) {
          sub = payload.sub;
          email = typeof payload.email === "string" ? payload.email : `${sub}@users.noreply`;
          authMethod = "local";
          tokenIssuedAt = payload.iat;
        }
      } catch {
        // Local verification failed — fall through to error
      }
    }

    if (!sub || !authMethod) {
      if (!anyAuthConfigured) {
        return reply.code(503).send({ error: "auth_not_configured" });
      }
      return reply.code(401).send({ error: "invalid_token" });
    }

    const [found] = await app.db.select().from(users).where(eq(users.authSub, sub!)).limit(1);
    let user = found;
    let migrated = false;
    if (!user) {
      // Local tokens are never JIT-inserted: a local sub always names a pre-existing row
      // (login/setup only sign a row's own authSub), so a miss here means the user was
      // deleted while their 7-day token was still live. Inserting would resurrect them as
      // a brand-new, empty, non-admin account under the same credentials.
      if (authMethod === "local") {
        return reply.code(401).send({ error: "invalid_token" });
      }
      // A connector token never creates or rebinds an account: it acts for a user who already
      // has one (made by a normal web login). Otherwise a read-only credential would mutate
      // user rows, and everyone the connector application admits would get an account.
      if (authMethod === "oauth") {
        return reply.code(401).send({ error: "account_required" });
      }
      // A token from before the account was deleted (an open tab, a second device) must
      // not bring it back.
      if (await wasAccountDeletedSince(app.db, sub!, tokenIssuedAt)) {
        return reply.code(401).send({ error: "invalid_token" });
      }
      // OIDC JIT-insert. The happy path is a brand-new user; the recovery path handles
      // the local→OIDC migration when the email we want to use is already taken by a
      // row originally created via local auth.
      //
      // Postgres unique-violation is 23505; drizzle/PGlite may nest it under `cause`,
      // so match the message as a driver-portable fallback. Same pattern as
      // routes/mergers.ts and routes/admin/users.ts.
      let created: typeof users.$inferSelect | undefined;
      let wasMigrated = false;
      try {
        [created] = await app.db.insert(users).values({ authSub: sub!, email: email! }).returning();
      } catch (err) {
        const e = err as { code?: string; cause?: { code?: string }; message?: string };
        const isUniqueViolation =
          e.code === "23505" ||
          e.cause?.code === "23505" ||
          /duplicate key|unique constraint/i.test(e.message ?? "");
        if (!isUniqueViolation) throw err;
        const [existing] = await app.db
          .select()
          .from(users)
          .where(eq(users.email, email!))
          .limit(1);
        // Only migrate when the colliding row is itself a local account (authSub
        // starts with "local|"). An OIDC row with the same email means a different
        // identity claims this address — silently rebinding its authSub to the new
        // sub would be an account merge/hijack. The 401 below leaves both rows
        // untouched; admin can reconcile out-of-band.
        if (!existing || !existing.authSub.startsWith("local|")) {
          return reply.code(401).send({ error: "invalid_token" });
        }
        // Rebinding a local account by e-mail alone is only safe when the IdP vouches
        // for the address; an unverified claim could be set to match any local user.
        if (!emailVerified) {
          return reply.code(401).send({ error: "email_unverified" });
        }
        const [migratedRow] = await app.db
          .update(users)
          .set({ authSub: sub!, email: email! })
          .where(eq(users.id, existing.id))
          .returning();
        if (!migratedRow) throw err;
        created = migratedRow;
        wasMigrated = true;
      }
      user = created;
      migrated = wasMigrated;
    }

    if (migrated) {
      // Migration just happened: any previously-issued local JWT (signed with the row's
      // OLD authSub) is stale by definition, and this request's bearer was issued
      // before the migration ran. Reject with a distinct code so the web app can show
      // "account linked, please re-authenticate" — the next OIDC login finds the
      // freshly-migrated row by its new authSub.
      return reply.code(401).send({ error: "auth_migrated_relogin" });
    }

    if (authMethod === "local") {
      isAdmin = user.isAdmin;
      // Reject tokens issued before the password last changed — the closest thing to
      // "sign out everywhere" a stateless JWT allows, since changing the password
      // otherwise leaves any already-issued token valid for the rest of its 7-day life.
      // Second-resolution (JWT `iat` is whole seconds): a token minted in the same
      // wall-clock second as the change is let through rather than risk bouncing a
      // legitimate re-login that lands in that same second. A ~1s revocation window is
      // an acceptable trade against a stolen token otherwise surviving up to 7 days.
      if (user.passwordChangedAt && tokenIssuedAt !== undefined) {
        const changedAtSeconds = Math.floor(user.passwordChangedAt.getTime() / 1000);
        if (tokenIssuedAt < changedAtSeconds) {
          return reply.code(401).send({ error: "invalid_token" });
        }
      }
    }

    request.user = {
      id: user.id,
      authSub: user.authSub,
      isAdmin,
      authMethod,
      scope: authMethod === "oauth" ? oauthScope : "write",
    };
    request.userId = user.id;
    app.verifiedCredentials.add(header);
  });

  // Admin-only guard: authenticate, then require the Authentik admin group. Used by
  // /admin routes that mutate server-wide config (data-provider settings).
  app.decorate("requireAdmin", async (request: FastifyRequest, reply: FastifyReply) => {
    await app.authenticate(request, reply);
    // authenticate already sent an error response (401/503) — don't continue.
    if (reply.sent) return reply;
    if (!request.user?.isAdmin) {
      return reply.code(403).send({ error: "forbidden" });
    }
  });

  app.decorate(
    "requirePortfolio",
    async function (this: FastifyInstance, request: FastifyRequest, reply: FastifyReply) {
      const { portfolioId } = request.params as { portfolioId?: string };
      if (!portfolioId) return reply.code(400).send({ error: "portfolio_id_required" });
      const portfolio = await ownedPortfolio(this, request.userId, portfolioId);
      if (!portfolio) return reply.code(404).send({ error: "portfolio_not_found" });
      request.portfolio = portfolio;
    },
  );
});

declare module "fastify" {
  interface FastifyContextConfig {
    /** `"write"`: even a GET on this route needs a write-scoped credential (PATs).
     *  `"read"`: a read-scoped PAT may use this route despite a mutating method (a
     *  POST that is itself read-only, e.g. the MCP transport). */
    scope?: "write" | "read";
    /** The OAuth-protected MCP resource: a 401 here carries a `WWW-Authenticate` challenge that
     *  points clients at the protected-resource metadata, so they can start the OAuth flow. */
    oauthResource?: boolean;
  }
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
    requirePortfolio: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  }
  interface FastifyRequest {
    user?: AuthedUser;
    userId: string;
    portfolio: PortfolioWithHolder;
    timingMeta?: Record<string, unknown>;
    timingName?: string;
  }
}
