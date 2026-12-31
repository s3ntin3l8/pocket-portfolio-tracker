import {
  pgTable,
  uuid,
  text,
  numeric,
  integer,
  boolean,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { users } from "./users.js";
import { portfolios } from "./portfolios.js";
import { accountHolders } from "./account-holders.js";
import { lossPotEnum } from "./enums.js";

export const allocationTargets = pgTable(
  "allocation_targets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    portfolioId: uuid("portfolio_id").references(() => portfolios.id, {
      onDelete: "cascade",
    }),
    dimension: text("dimension").notNull(),
    targetKey: text("target_key").notNull(),
    targetPct: numeric("target_pct").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("allocation_targets_scope_dim_key_idx").on(
      t.userId,
      t.portfolioId,
      t.dimension,
      t.targetKey,
    ),
    index("allocation_targets_user_idx").on(t.userId),
  ],
).enableRLS();

export const lossCarryforward = pgTable(
  "loss_carryforward",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    holderId: uuid("holder_id")
      .notNull()
      .references(() => accountHolders.id, { onDelete: "cascade" }),
    taxYear: integer("tax_year").notNull(),
    pot: lossPotEnum("pot").notNull(),
    amount: numeric("amount").notNull(),
    /**
     * The currency of `amount`. A German loss carry-forward is booked in EUR, but the
     * column said nothing about it — the currency was implied by a constant in another
     * package. Every amount carries its own currency here.
     */
    currency: text("currency").notNull().default("EUR"),
    source: text("source").notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("loss_carryforward_holder_year_pot_idx").on(t.holderId, t.taxYear, t.pot),
    index("loss_carryforward_holder_idx").on(t.holderId),
  ],
).enableRLS();

/**
 * A holder's German tax settings for one past (or current) tax year. Each column is optional:
 * null falls back to the holder's value today, then (the cap only) to the statutory default of
 * the year (`taxSettingsFor` in `@portfolio/core`).
 */
export const holderTaxSettingsYear = pgTable(
  "holder_tax_settings_year",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    holderId: uuid("holder_id")
      .notNull()
      .references(() => accountHolders.id, { onDelete: "cascade" }),
    taxYear: integer("tax_year").notNull(),
    /** A euro amount, like `account_holders.tax_allowance_annual`. */
    taxAllowanceAnnual: numeric("tax_allowance_annual"),
    capitalGainsTaxRate: numeric("capital_gains_tax_rate"),
    churchTax: boolean("church_tax"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("holder_tax_settings_year_holder_year_idx").on(t.holderId, t.taxYear)],
).enableRLS();

/**
 * One depot's German Freistellungsauftrag allocation for one tax year. A year without a row
 * falls back to `portfolios.taxAllowanceAnnual` (today's value) — see `depotAllocationFor` in
 * `services/api/src/routes/transactions/tax-plans.ts`. The amount is in EUR, like the depot
 * allocation it overrides.
 */
export const portfolioTaxAllocationYear = pgTable(
  "portfolio_tax_allocation_year",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    portfolioId: uuid("portfolio_id")
      .notNull()
      .references(() => portfolios.id, { onDelete: "cascade" }),
    taxYear: integer("tax_year").notNull(),
    taxAllowanceAnnual: numeric("tax_allowance_annual").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("portfolio_tax_allocation_year_portfolio_year_idx").on(t.portfolioId, t.taxYear),
  ],
).enableRLS();
