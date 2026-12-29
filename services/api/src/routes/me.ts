import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, ne, or, sql } from "drizzle-orm";
import { users, apiTokens, adminAuditLog } from "@portfolio/db";
import { userUpdateSchema, apiTokenCreateSchema } from "@portfolio/schema";
import { z } from "zod";
import {
  requireUser,
  isDelegated,
  verifyPassword,
  PAT_PREFIX,
  hashToken,
} from "../plugins/auth.js";
import { getStorageProvider } from "../storage/index.js";
import { deleteUserAccount } from "../services/delete-user.js";
import { normalizeEmail } from "./auth.js";
import { deleteOwnedOr404 } from "./helpers.js";

// Columns safe to return to the client — never the hash.
const tokenColumns = {
  id: apiTokens.id,
  name: apiTokens.name,
  tokenPrefix: apiTokens.tokenPrefix,
  scope: apiTokens.scope,
  lastUsedAt: apiTokens.lastUsedAt,
  expiresAt: apiTokens.expiresAt,
  createdAt: apiTokens.createdAt,
};

// Columns safe to return to the client — never passwordHash (scrypt hash + salt for
// local auth) or the local-auth-only isAdmin/passwordChangedAt columns (isAdmin is
// re-derived below from the token; passwordChangedAt is an internal revocation stamp).
const userColumns = {
  id: users.id,
  authSub: users.authSub,
  email: users.email,
  name: users.name,
  displayCurrency: users.displayCurrency,
  onboardingCompletedAt: users.onboardingCompletedAt,
  createdAt: users.createdAt,
};

const deleteAccountSchema = z.object({
  password: z.string().optional(),
  email: z.string().optional(),
});

/**
 * The server-side check behind `DELETE /me`: a local account proves its current password,
 * a single sign-on account types its own e-mail address. The kind comes from the stored
 * `authSub`, the same rule Settings uses to pick the field.
 */
function confirmsDeletion(
  user: { authSub: string; email: string; passwordHash: string | null },
  input: z.infer<typeof deleteAccountSchema>,
): boolean {
  // Only stored data decides which check runs; what the request sent is only ever compared.
  if (user.authSub.startsWith("local|")) {
    return user.passwordHash ? verifyPassword(input.password ?? "", user.passwordHash) : false;
  }
  // An account with no stored address cannot be confirmed by sending none.
  const expected = normalizeEmail(user.email);
  return expected !== "" && normalizeEmail(input.email ?? "") === expected;
}

export async function meRoute(app: FastifyInstance) {
  // The authenticated user's profile (created on first login).
  app.get("/me", { preHandler: app.authenticate }, async (request) => {
    const { id, isAdmin } = requireUser(request);
    const [row] = await app.db.select(userColumns).from(users).where(eq(users.id, id)).limit(1);
    // isAdmin is derived from the token's group claim, not a stored column.
    return { ...row, isAdmin };
  });

  // Update the authenticated user's editable profile fields (name, display currency).
  app.patch("/me", { preHandler: app.authenticate }, async (request) => {
    const id = request.userId;
    const input = userUpdateSchema.parse(request.body);
    // An empty patch is a no-op (Drizzle rejects an empty SET) — just echo the row.
    if (Object.keys(input).length === 0) {
      const [row] = await app.db.select(userColumns).from(users).where(eq(users.id, id)).limit(1);
      return row;
    }
    const [row] = await app.db
      .update(users)
      .set(input)
      .where(eq(users.id, id))
      .returning(userColumns);
    return row;
  });

  // Delete the caller's own account and everything in it. Takes no id: it can only ever
  // delete `request.user`. 400 (not 401) on a wrong confirmation, as the web treats any
  // 401 as "session gone"; rate-limited like a password change.
  app.delete(
    "/me",
    { config: { rateLimit: { max: 5, timeWindow: "1 minute" } }, preHandler: app.authenticate },
    async (request, reply) => {
      const { id, authSub, authMethod } = requireUser(request);
      if (isDelegated({ authMethod })) {
        return reply.code(403).send({ error: "interactive_session_required" });
      }
      const parsed = deleteAccountSchema.safeParse(request.body ?? {});
      const [self] = await app.db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!self) return reply.code(404).send({ error: "user_not_found" });
      if (!parsed.success || !confirmsDeletion(self, parsed.data)) {
        return reply.code(400).send({ error: "confirmation_mismatch" });
      }

      // Resolved before the transaction: the first resolution reads its settings from the
      // database outside it, which would wait on this transaction forever on PGlite.
      await getStorageProvider(app);

      const refusal = await app.db.transaction(async (tx) => {
        // Lock every admin row (and the caller's) in one order: a second admin deleting
        // themselves at the same time waits here, then no longer sees this one. The lock on
        // the caller's row also holds back new documents until the delete is done.
        const locked = await tx
          .select({ id: users.id, isAdmin: users.isAdmin })
          .from(users)
          .where(or(eq(users.isAdmin, true), eq(users.id, id)))
          .orderBy(asc(users.id))
          .for("update");
        const current = locked.find((u) => u.id === id);
        if (!current) return "user_not_found" as const;
        // The stored flag, not the token's: a single sign-on admin's right comes from the
        // identity provider's group, which grants it again on the next sign-in.
        if (current.isAdmin && !locked.some((u) => u.id !== id && u.isAdmin)) {
          const [{ count }] = await tx
            .select({ count: sql<number>`count(*)` })
            .from(users)
            .where(ne(users.id, id));
          if (Number(count) > 0) return "last_admin" as const;
        }

        // Nothing past this point may refuse: the stored files are gone for good.
        const { docCount } = await deleteUserAccount(app, tx, id, `delete-own-account-${id}`);
        await tx.insert(adminAuditLog).values({
          actorSub: authSub,
          action: "delete_own_account",
          target: authSub,
          meta: { docCount },
        });
        return null;
      });

      if (refusal) {
        return reply.code(refusal === "last_admin" ? 409 : 404).send({ error: refusal });
      }
      return { deleted: true };
    },
  );

  // Marks onboarding as finished (or explicitly skipped) — called from either the
  // onboarding flow's completion/exit points. Idempotent; an admin can null this back
  // out via /admin/users/:id/reset-onboarding to let a user replay the flow.
  app.post("/me/onboarding/complete", { preHandler: app.authenticate }, async (request) => {
    const id = request.userId;
    const [row] = await app.db
      .update(users)
      .set({ onboardingCompletedAt: new Date() })
      .where(eq(users.id, id))
      .returning(userColumns);
    return row;
  });

  // List the caller's personal access tokens (metadata only — the secret is shown
  // exactly once, at creation).
  app.get("/me/tokens", { preHandler: app.authenticate }, async (request) => {
    const id = request.userId;
    return app.db
      .select(tokenColumns)
      .from(apiTokens)
      .where(eq(apiTokens.userId, id))
      .orderBy(desc(apiTokens.createdAt));
  });

  // Mint a new personal access token. Only from an interactive session (Authentik JWT
  // or local password login) — you can't mint a PAT with a PAT (no credential self-
  // perpetuation). Returns the plaintext token ONCE; only its hash is stored.
  app.post("/me/tokens", { preHandler: app.authenticate }, async (request, reply) => {
    const { id, authMethod } = requireUser(request);
    if (isDelegated({ authMethod })) {
      return reply.code(403).send({ error: "interactive_session_required" });
    }
    const { name, scope, expiresInDays } = apiTokenCreateSchema.parse(request.body);
    // pt_ + 43 url-safe chars (32 bytes) → ~256 bits of entropy.
    const secret = `${PAT_PREFIX}${randomBytes(32).toString("base64url")}`;
    const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000) : null;
    const [row] = await app.db
      .insert(apiTokens)
      .values({
        userId: id,
        name,
        scope,
        tokenHash: hashToken(secret),
        tokenPrefix: secret.slice(0, 12),
        expiresAt,
      })
      .returning(tokenColumns);
    // The only response that ever carries the secret.
    return reply.code(201).send({ ...row, token: secret });
  });

  // Revoke a token. Scoped to the caller so one user can't delete another's.
  app.delete<{ Params: { id: string } }>(
    "/me/tokens/:id",
    { preHandler: app.authenticate },
    async (request, reply) => {
      return deleteOwnedOr404(
        reply,
        app.db,
        apiTokens,
        and(eq(apiTokens.id, request.params.id), eq(apiTokens.userId, request.userId)),
        "not_found",
      );
    },
  );
}
