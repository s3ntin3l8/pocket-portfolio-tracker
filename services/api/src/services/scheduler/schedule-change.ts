import { sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { adminAuditLog } from "@portfolio/db";
import { getDb } from "../../db/client.js";

/**
 * `boss.schedule(name, cron)`, recording a cron change first. pg-boss's upsert replaces the cron
 * but keeps the schedule's `created_on`, so the Admin timeline would project the new cron over
 * slots that ran under the old one and report them missed. A `schedule_changed` audit row
 * (actor `system`) marks the change; `/admin/jobs/runs` judges missed slots only after the latest
 * one (docs/admin-jobs.md). Reading the stored cron is best-effort: a failure never blocks the
 * schedule.
 */
export async function scheduleTracked(
  boss: Pick<PgBoss, "schedule">,
  name: string,
  cron: string,
): Promise<void> {
  try {
    const db = getDb();
    const raw = await db.execute<{ cron: string }>(
      sql`SELECT cron FROM pgboss.schedule WHERE name = ${name} AND key = ''`,
    );
    const rows = Array.isArray(raw) ? raw : ((raw as { rows?: { cron: string }[] }).rows ?? []);
    const previous = rows[0]?.cron;
    if (previous !== undefined && previous !== cron) {
      await db.insert(adminAuditLog).values({
        actorSub: "system",
        action: "schedule_changed",
        target: name,
        meta: { from: previous, to: cron },
      });
    }
  } catch {
    // No schedule table yet (first boot) or a transient error: nothing to compare against.
  }
  await boss.schedule(name, cron);
}
