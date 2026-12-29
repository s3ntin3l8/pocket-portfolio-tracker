import type { FastifyInstance } from "fastify";
import { and, eq, gte, or, sql } from "drizzle-orm";
import { adminAuditLog } from "@portfolio/db";

/**
 * Whether the account of this sign-in subject was deleted (by its owner or an admin) since
 * a token was issued. Such a token must not create the account again; a later one may.
 * `issuedAt` is the JWT `iat` in seconds; a token without one counts as older.
 */
export async function wasAccountDeletedSince(
  db: Pick<FastifyInstance["db"], "select">,
  authSub: string,
  issuedAt: number | undefined,
): Promise<boolean> {
  const [entry] = await db
    .select({ id: adminAuditLog.id })
    .from(adminAuditLog)
    .where(
      and(
        or(
          and(eq(adminAuditLog.action, "delete_own_account"), eq(adminAuditLog.target, authSub)),
          and(
            eq(adminAuditLog.action, "delete_user"),
            sql`${adminAuditLog.meta}->>'authSub' = ${authSub}`,
          ),
        ),
        gte(adminAuditLog.at, new Date((issuedAt ?? 0) * 1000)),
      ),
    )
    .limit(1);
  return entry !== undefined;
}
