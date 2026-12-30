import { inArray } from "drizzle-orm";
import { adminAuditLog } from "@portfolio/db";
import type { getDb } from "../client.js";
import { SEED_EMAIL } from "./context.js";
import { demoId } from "./helpers.js";

/**
 * A few admin actions for Admin › Audit log. The table is not user-owned, so deleting the demo
 * user leaves it behind: the rows have stable ids and are replaced on every re-seed. The last
 * one's actor has no user row, as after that account was deleted.
 */
export async function seedAuditLog(
  db: ReturnType<typeof getDb>,
  actorSub: string,
  daysAgo: (n: number, hour?: number) => Date,
): Promise<void> {
  const rows = [
    {
      key: "trigger-job",
      action: "trigger_job",
      target: "backfill-stale-history",
      meta: { force: true },
      at: daysAgo(1, 8),
      actorSub,
    },
    {
      key: "set-credential",
      action: "set_credential",
      target: "eodhd",
      meta: { keyHint: "…demo", hasUrl: false },
      at: daysAgo(3, 14),
      actorSub,
    },
    {
      key: "create-user",
      action: "create_user",
      target: demoId(SEED_EMAIL, "audit-log", "created-user"),
      meta: { email: "new.member@example.com", isAdmin: false },
      at: daysAgo(9, 11),
      actorSub,
    },
    {
      key: "storage-settings",
      action: "update_storage_settings",
      target: "storage",
      meta: { activeProvider: "folder" },
      at: daysAgo(34, 17),
      actorSub: "demo|former-admin",
    },
  ].map(({ key, ...row }) => ({ id: demoId(SEED_EMAIL, "audit-log", key), ...row }));

  await db.delete(adminAuditLog).where(
    inArray(
      adminAuditLog.id,
      rows.map((r) => r.id),
    ),
  );
  await db.insert(adminAuditLog).values(rows);
}
