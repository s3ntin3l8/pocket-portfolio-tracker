import { describe, it, expect, vi, beforeAll } from "vitest";
import { sql } from "drizzle-orm";
import { adminAuditLog } from "@portfolio/db";
import { ensureDb, getDb } from "../../src/db/client.js";
import { scheduleTracked } from "../../src/services/scheduler/schedule-change.js";

describe("scheduleTracked", () => {
  beforeAll(async () => {
    await ensureDb();
  });

  it("schedules even without a schedule table (first boot), recording nothing", async () => {
    const boss = { schedule: vi.fn(async () => {}) };
    await scheduleTracked(boss, "scrape-nav", "0 1 * * *");
    expect(boss.schedule).toHaveBeenCalledWith("scrape-nav", "0 1 * * *");
    expect(await getDb().select().from(adminAuditLog)).toEqual([]);
  });

  it("records a schedule_changed row only when the stored cron differs", async () => {
    const db = getDb();
    await db.execute(sql`CREATE SCHEMA IF NOT EXISTS pgboss`);
    await db.execute(sql`CREATE TABLE pgboss.schedule (name text, key text DEFAULT '', cron text)`);
    await db.execute(
      sql`INSERT INTO pgboss.schedule (name, cron) VALUES ('ibkr-sync', '0 */6 * * *')`,
    );
    const boss = { schedule: vi.fn(async () => {}) };
    await scheduleTracked(boss, "ibkr-sync", "0 */6 * * *");
    expect(await db.select().from(adminAuditLog)).toEqual([]);
    await scheduleTracked(boss, "ibkr-sync", "0 * * * *");
    const rows = await db.select().from(adminAuditLog);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorSub: "system",
      action: "schedule_changed",
      target: "ibkr-sync",
      meta: { from: "0 */6 * * *", to: "0 * * * *" },
    });
    expect(boss.schedule).toHaveBeenCalledTimes(2);
  });
});
