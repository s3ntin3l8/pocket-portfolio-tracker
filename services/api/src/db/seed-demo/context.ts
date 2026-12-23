import type { users, accountHolders, portfolios, instruments, transactions } from "@portfolio/db";
import { normalizeEmail } from "../../routes/auth.js";
import type { getDb } from "../client.js";
import type { createDateHelpers } from "./helpers.js";

export const SEED_EMAIL = normalizeEmail(process.env.SEED_DEMO_EMAIL || "demo@pocket.invalid");

type AccountHolder = typeof accountHolders.$inferSelect;
type Portfolio = typeof portfolios.$inferSelect;
type Instrument = typeof instruments.$inferSelect;

export interface SeedAccounts {
  holders: { self: AccountHolder; child: AccountHolder };
  portfolios: {
    idPortfolio: Portfolio;
    trPortfolio: Portfolio;
    goldPortfolio: Portfolio;
    mfPortfolio: Portfolio;
    cashPortfolio: Portfolio;
    ibkrPortfolio: Portfolio;
    kidPortfolio: Portfolio;
  };
}

export interface SeedInstruments {
  instruments: Record<
    | "bbca"
    | "bbri"
    | "byon"
    | "goto_"
    | "tlkm"
    | "ori020"
    | "ori023"
    | "gsrt"
    | "sbr015t2"
    | "privBond"
    | "vwce"
    | "iwda"
    | "vfv"
    | "aapl"
    | "msft"
    | "xau"
    | "rdSaham"
    | "longFund",
    Instrument
  >;
  basket: Instrument[];
}

export type SeedContext = ReturnType<typeof createDateHelpers> &
  SeedAccounts &
  SeedInstruments & {
    db: ReturnType<typeof getDb>;
    now: Date;
    user: typeof users.$inferSelect;
    /** Every block appends its rows here; `seedDemo` inserts them in one go. */
    txRows: (typeof transactions.$inferInsert)[];
    /** Filled by `seedPegadaian`, read by the price history. */
    goldPlanInsts: { id: string; symbol: string; assetClass: string; currency: string }[];
  };
