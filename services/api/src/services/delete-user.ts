import type { FastifyInstance } from "fastify";
import { asc, eq, or } from "drizzle-orm";
import { documents, users } from "@portfolio/db";
import { deleteStorageObjectsByKey } from "../storage/receipts.js";

// The app's database or a transaction on it.
type Executor = Pick<FastifyInstance["db"], "select" | "delete">;

/**
 * Deletes a whole account, for both the admin route and `DELETE /me`: the user's stored
 * documents first, then the `users` row (every other table cascades from it, the broker
 * connections included). The order matters: after the cascade no row names the files, so a
 * file that cannot be removed throws and leaves the account in place for another attempt.
 */
export async function deleteUserAccount(
  app: FastifyInstance,
  db: Executor,
  userId: string,
  context: string,
): Promise<{ docCount: number; authSub: string | undefined }> {
  app.pytr.cancelPairing(userId);

  const docs = await db
    .select({ id: documents.id, storageKey: documents.storageKey })
    .from(documents)
    .where(eq(documents.userId, userId));

  if (docs.length > 0) {
    await deleteStorageObjectsByKey(app, docs, context, { strict: true });
  }

  const [deleted] = await db
    .delete(users)
    .where(eq(users.id, userId))
    .returning({ authSub: users.authSub });

  return { docCount: docs.length, authSub: deleted?.authSub };
}

/**
 * Locks every admin row and the caller's, in one order, for the last-admin check: a second
 * admin deleting themselves at the same time waits here, then no longer sees the first.
 * The lock on the caller's row also holds back new documents until the delete is done.
 */
export function lockAdminRows(db: Pick<FastifyInstance["db"], "select">, userId: string) {
  return db
    .select({ id: users.id, isAdmin: users.isAdmin })
    .from(users)
    .where(or(eq(users.isAdmin, true), eq(users.id, userId)))
    .orderBy(asc(users.id))
    .for("update");
}
