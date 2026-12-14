import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq, sql, ne, and } from "drizzle-orm";
import { z } from "zod";
import { users, documents, apiTokens, adminAuditLog, screenshotImports } from "@portfolio/db";
import { deleteStorageObjectsByKey } from "../../storage/receipts.js";
import { hashPassword } from "../../plugins/auth.js";
import { normalizeEmail } from "../auth.js";
import { groupUnmappedEvents } from "../../services/pytr/unmapped.js";

const createUserSchema = z.object({
  email: z.string().email().transform(normalizeEmail),
  name: z.string().trim().min(1).optional(),
  isAdmin: z.boolean().optional().default(false),
});

const setPasswordBodySchema = z.object({
  // Keep the user's PATs through the reset (default: revoke them).
  keepTokens: z.boolean().optional(),
  // Allow creating a local password for a user who has none and signs in via OIDC.
  allowLocalFallback: z.boolean().optional(),
});

const setAdminSchema = z.object({
  isAdmin: z.boolean(),
});

/** pw_ + 24 url-safe chars (~144 bits) — shown once, same shape as a PAT secret. */
function generateTempPassword(): string {
  return `pw_${randomBytes(18).toString("base64url")}`;
}

const totalCount = (types: { count: number }[]) => types.reduce((n, t) => n + t.count, 0);

export function registerUsersRoutes(app: FastifyInstance) {
  // Unmapped / unparseable broker events across ALL users (admin troubleshooting). The per-user
  // grouping is the one `/imports/unmapped-types` uses, so the two cannot disagree. Users with no
  // gaps are omitted; sorted by most affected events first (by total event count).
  // No route-local rateLimit: every Settings render as an admin and every Admin overview render
  // calls this, so a route-local cap 429s the visual pipeline; bounded by the global
  // RATE_LIMIT_MAX bucket in plugins/security.ts.
  app.get("/admin/imports/unmapped-types", { preHandler: app.requireAdmin }, async () => {
    const rows = await app.db
      .select({
        userId: screenshotImports.userId,
        email: users.email,
        status: screenshotImports.status,
        createdAt: screenshotImports.createdAt,
        parsedJson: screenshotImports.parsedJson,
      })
      .from(screenshotImports)
      .innerJoin(users, eq(users.id, screenshotImports.userId))
      .where(ne(screenshotImports.status, "discarded"));
    const byUser = new Map<string, { email: string; rows: typeof rows }>();
    for (const r of rows) {
      const entry = byUser.get(r.userId) ?? { email: r.email, rows: [] };
      entry.rows.push(r);
      byUser.set(r.userId, entry);
    }
    return Array.from(byUser, ([userId, { email, rows: userRows }]) => ({
      userId,
      email,
      types: groupUnmappedEvents(userRows),
    }))
      .filter((u) => u.types.length > 0)
      .sort((a, b) => totalCount(b.types) - totalCount(a.types));
  });

  // No route-local rateLimit: loadAdminPage() calls this on every /admin overview render, so a
  // route-local cap 429s the visual pipeline; bounded by the global RATE_LIMIT_MAX bucket in
  // plugins/security.ts.
  app.get("/admin/users", { preHandler: app.requireAdmin }, async () => {
    const rows = await app.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        createdAt: users.createdAt,
        onboardingCompletedAt: users.onboardingCompletedAt,
        // The stored admin flag. Local-auth users take their admin status from it; an OIDC
        // user's comes from the IdP group on each request, so this is false for them unless
        // it was set here.
        isAdmin: users.isAdmin,
        // Signs in with a local password (created here or by local setup, or given one).
        // Set password and the admin switch only apply to these users.
        localLogin: sql<boolean>`(users.auth_sub like 'local|%' or users.password_hash is not null)`,
        // One scalar subquery per figure. Joining portfolios→transactions, documents
        // and tokens side by side multiplies their row counts per user (a cartesian
        // fan-out that took ~17 s with a few thousand rows) before count(distinct).
        // Columns are written qualified: drizzle drops table prefixes in a
        // single-table select, which would make "id" ambiguous inside the subqueries.
        portfolioCount: sql<number>`(select count(*) from portfolios p
            where p.user_id = users.id)`,
        transactionCount: sql<number>`(select count(*) from transactions t
            inner join portfolios p on p.id = t.portfolio_id
            where p.user_id = users.id)`,
        documentCount: sql<number>`(select count(*) from documents d
            where d.user_id = users.id)`,
        storageBytes: sql<number>`coalesce((select sum(d.size_bytes)
            from documents d where d.user_id = users.id), 0)`,
        tokenCount: sql<number>`(select count(*) from api_tokens a
            where a.user_id = users.id)`,
      })
      .from(users)
      .orderBy(sql`${users.createdAt} desc`);

    return rows.map((r) => ({
      ...r,
      portfolioCount: Number(r.portfolioCount),
      transactionCount: Number(r.transactionCount),
      documentCount: Number(r.documentCount),
      storageBytes: Number(r.storageBytes),
      tokenCount: Number(r.tokenCount),
      localLogin: Boolean(r.localLogin),
    }));
  });

  /**
   * POST /admin/users
   * Admin-created user for local password auth — the second-and-later-user path once
   * POST /auth/local/setup has bootstrapped the first admin. Returns a generated temp
   * password ONCE (never stored in plaintext, never logged); the admin communicates it
   * to the new user out of band. This is also the recovery path in place of a
   * self-service forgot-password flow (there is no mailer in this project).
   */
  app.post(
    "/admin/users",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      preHandler: app.requireAdmin,
    },
    async (request, reply) => {
      const parsed = createUserSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "validation_error", issues: parsed.error.issues });
      }
      const { email, name, isAdmin } = parsed.data;

      const tempPassword = generateTempPassword();
      let created;
      try {
        [created] = await app.db
          .insert(users)
          .values({
            authSub: `local|${email}`,
            email,
            name: name ?? null,
            passwordHash: hashPassword(tempPassword),
            isAdmin,
          })
          .returning({ id: users.id, email: users.email, isAdmin: users.isAdmin });
      } catch (err) {
        // An existing OIDC or seeded user with the same email trips users_email_unique —
        // surface as a friendly 409 rather than a 500 (same pattern as mergers.ts).
        const e = err as { code?: string; cause?: { code?: string }; message?: string };
        if (
          e.code === "23505" ||
          e.cause?.code === "23505" ||
          /duplicate key|unique constraint/i.test(e.message ?? "")
        ) {
          return reply.code(409).send({ error: "email_already_exists" });
        }
        throw err;
      }

      await app.db.insert(adminAuditLog).values({
        actorSub: request.user!.authSub,
        action: "create_user",
        target: created.id,
        meta: { email, isAdmin },
      });

      return reply.code(201).send({ ...created, tempPassword });
    },
  );

  /**
   * POST /admin/users/:id/set-password
   * Admin resets another user's password — the recovery path for a locked-out local
   * user, standing in for a self-service forgot-password flow. Returns a generated temp
   * password ONCE and stamps passwordChangedAt so any of the user's existing local JWTs
   * (up to 7 days old) stop working immediately, not just future logins.
   */
  app.post(
    "/admin/users/:id/set-password",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      preHandler: app.requireAdmin,
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsedBody = setPasswordBodySchema.safeParse(request.body ?? {});
      if (!parsedBody.success) {
        return reply.code(400).send({ error: "validation_error", issues: parsedBody.error.issues });
      }
      const { keepTokens, allowLocalFallback } = parsedBody.data;

      const [target] = await app.db
        .select({ authSub: users.authSub, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      if (!target) {
        return reply.code(404).send({ error: "user_not_found" });
      }
      // An OIDC-only user (no local password, not a locally-created account) is managed in
      // the IdP. Planting a password here creates a parallel login that would survive the
      // account being disabled in Authentik, so it needs an explicit opt-in.
      const oidcOnly = !target.passwordHash && !target.authSub.startsWith("local|");
      if (oidcOnly && !allowLocalFallback) {
        return reply.code(409).send({ error: "oidc_user_requires_allow_local_fallback" });
      }

      const tempPassword = generateTempPassword();
      const [updated] = await app.db
        .update(users)
        .set({ passwordHash: hashPassword(tempPassword), passwordChangedAt: new Date() })
        .where(eq(users.id, id))
        .returning({ id: users.id, email: users.email });

      if (!updated) {
        return reply.code(404).send({ error: "user_not_found" });
      }

      // Same rule as a self-service change: PATs do not survive a password reset.
      if (!keepTokens) {
        await app.db.delete(apiTokens).where(eq(apiTokens.userId, id));
      }

      await app.db.insert(adminAuditLog).values({
        actorSub: request.user!.authSub,
        action: "admin_set_password",
        target: id,
        // Record both the caller's input and the effective decision (oidcOnly + flag => the
        // reset created a local login for an OIDC-only user).
        meta: {
          keepTokens: keepTokens === true,
          allowLocalFallback: allowLocalFallback === true,
          oidcOnly,
        },
      });

      return { ...updated, tempPassword };
    },
  );

  /**
   * PATCH /admin/users/:id/admin
   * Promote/demote local-auth admin status (users.isAdmin — OIDC admins derive theirs
   * from the Authentik group claim per-request and never read this column). Refuses to
   * demote the last remaining admin so a deployment can't lock itself out of /admin/*.
   */
  app.patch(
    "/admin/users/:id/admin",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      preHandler: app.requireAdmin,
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = setAdminSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "validation_error", issues: parsed.error.issues });
      }
      const { isAdmin } = parsed.data;

      if (!isAdmin) {
        const [{ count }] = await app.db
          .select({ count: sql<number>`count(*)` })
          .from(users)
          .where(and(eq(users.isAdmin, true), ne(users.id, id)));
        if (Number(count) === 0) {
          return reply.code(400).send({ error: "cannot_demote_last_admin" });
        }
      }

      const [updated] = await app.db
        .update(users)
        .set({ isAdmin })
        .where(eq(users.id, id))
        .returning({ id: users.id, email: users.email, isAdmin: users.isAdmin });

      if (!updated) {
        return reply.code(404).send({ error: "user_not_found" });
      }

      await app.db.insert(adminAuditLog).values({
        actorSub: request.user!.authSub,
        action: isAdmin ? "grant_admin" : "revoke_admin",
        target: id,
        meta: {},
      });

      return updated;
    },
  );

  app.post(
    "/admin/users/:id/revoke-tokens",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      preHandler: app.requireAdmin,
    },
    async (request) => {
      const { id } = request.params as { id: string };

      const [{ count }] = await app.db
        .select({ count: sql<number>`count(*)` })
        .from(apiTokens)
        .where(eq(apiTokens.userId, id));

      await app.db.delete(apiTokens).where(eq(apiTokens.userId, id));

      await app.db.insert(adminAuditLog).values({
        actorSub: request.user!.authSub,
        action: "revoke_user_tokens",
        target: id,
        meta: { revokedCount: Number(count) },
      });

      return { revoked: Number(count) };
    },
  );

  app.post(
    "/admin/users/:id/reset-onboarding",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      preHandler: app.requireAdmin,
    },
    async (request) => {
      const { id } = request.params as { id: string };

      await app.db.update(users).set({ onboardingCompletedAt: null }).where(eq(users.id, id));

      await app.db.insert(adminAuditLog).values({
        actorSub: request.user!.authSub,
        action: "reset_user_onboarding",
        target: id,
        meta: {},
      });

      return { reset: true };
    },
  );

  app.post(
    "/admin/users/:id/delete",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      preHandler: app.requireAdmin,
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };

      if (id === request.user!.id) {
        return reply.code(400).send({ error: "cannot_delete_self" });
      }

      const docs = await app.db
        .select({ id: documents.id, storageKey: documents.storageKey })
        .from(documents)
        .where(eq(documents.userId, id));

      if (docs.length > 0) {
        await deleteStorageObjectsByKey(app, docs, `admin-delete-user-${id}`);
      }

      await app.db.delete(users).where(eq(users.id, id));

      await app.db.insert(adminAuditLog).values({
        actorSub: request.user!.authSub,
        action: "delete_user",
        target: id,
        meta: { docCount: docs.length },
      });

      return { deleted: true };
    },
  );
}
