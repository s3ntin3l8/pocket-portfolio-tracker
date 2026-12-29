import { eq } from "drizzle-orm";
import { users, apiTokens, adminAuditLog } from "@portfolio/db";
import type { DB } from "../db/client.js";
import { generateTempPassword, hashPassword } from "../plugins/auth.js";
import { normalizeEmail } from "../routes/auth.js";

export type LocalPasswordResetResult =
  { status: "reset"; tempPassword: string } | { status: "not_found" } | { status: "refused" };

/**
 * Command-line counterpart of POST /admin/users/:id/set-password, for when no admin can
 * sign in (`db/reset-password.ts`). Same effects: a new temporary password,
 * passwordChangedAt (ends existing local sessions), personal access tokens deleted, and an
 * audit row. An OIDC-only account is refused unless `allowLocalFallback` is set.
 */
export async function resetLocalPassword(
  db: DB,
  email: string,
  options: { allowLocalFallback?: boolean } = {},
): Promise<LocalPasswordResetResult> {
  const allowLocalFallback = options.allowLocalFallback === true;
  const [target] = await db
    .select({ id: users.id, authSub: users.authSub, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, normalizeEmail(email)))
    .limit(1);
  if (!target) return { status: "not_found" };

  const oidcOnly = !target.passwordHash && !target.authSub.startsWith("local|");
  if (oidcOnly && !allowLocalFallback) return { status: "refused" };

  const tempPassword = generateTempPassword();
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash: hashPassword(tempPassword), passwordChangedAt: new Date() })
      .where(eq(users.id, target.id));
    await tx.delete(apiTokens).where(eq(apiTokens.userId, target.id));
    await tx.insert(adminAuditLog).values({
      actorSub: "cli",
      action: "cli_set_password",
      target: target.id,
      meta: { allowLocalFallback, oidcOnly },
    });
  });

  return { status: "reset", tempPassword };
}
