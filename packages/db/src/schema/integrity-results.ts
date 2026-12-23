import { pgTable, uuid, jsonb, timestamp } from "drizzle-orm/pg-core";
import { users } from "./users.js";

/**
 * The caller's last successful data check (`GET /me/integrity`, docs/integrity.md): one row per
 * user, the whole report as served. Its findings carry amounts, so it is never logged.
 */
export const integrityResults = pgTable("integrity_results", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  report: jsonb("report").$type<Record<string, unknown>>().notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
}).enableRLS();
