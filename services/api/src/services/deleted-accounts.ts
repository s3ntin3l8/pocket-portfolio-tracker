import type { FastifyInstance } from "fastify";
import { and, eq, gte, or, sql } from "drizzle-orm";
import { adminAuditLog } from "@portfolio/db";

/**
 * Whether the account of this sign-in subject was deleted (by its owner or an admin) since
 * a token was issued. Such a token must not create the account again; a later one may.
 * `issuedAt` is the JWT `iat` in seconds; a token without one counts as older.
 *
 * The comparison is deliberately fail-closed: `at` has millisecond precision while `iat`
 * is whole seconds, so a token whose `iat` falls in the same second as the deletion
 * (including one minted immediately after it) counts as older and is refused until the
 * clock ticks over to the next second. The opposite bound would let a token from that
 * same second — possibly the one that performed the deletion — re-create the account.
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
