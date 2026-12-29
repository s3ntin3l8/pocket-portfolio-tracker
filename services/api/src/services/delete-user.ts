import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { documents, users } from "@portfolio/db";
import { deleteStorageObjectsByKey } from "../storage/receipts.js";

// The app's database or a transaction on it.
type Executor = Pick<FastifyInstance["db"], "select" | "delete">;

/**
 * Deletes a whole account, for both the admin route and `DELETE /me`: the user's stored
 * documents first, then the `users` row (every other table cascades from it, the broker
 * connections included). The order matters: after the cascade no row names the files.
 */
export async function deleteUserAccount(
  app: FastifyInstance,
  db: Executor,
  userId: string,
  context: string,
): Promise<{ docCount: number }> {
  app.pytr.cancelPairing(userId);

  const docs = await db
    .select({ id: documents.id, storageKey: documents.storageKey })
    .from(documents)
    .where(eq(documents.userId, userId));

  if (docs.length > 0) {
    await deleteStorageObjectsByKey(app, docs, context);
  }

  await db.delete(users).where(eq(users.id, userId));

  return { docCount: docs.length };
}
