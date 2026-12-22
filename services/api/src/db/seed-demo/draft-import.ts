import { Decimal } from "decimal.js";
import { screenshotImports, type transactions } from "@portfolio/db";
import type { getDb } from "../client.js";
import { SEED_EMAIL } from "./context.js";
import { demoId } from "./helpers.js";

/**
 * The draft import the Import review scenes open (`/en/transactions/import/<id>`, see
 * `visual/scenes.json`): a Trade Republic CSV, unconfirmed, with one draft in each state the
 * review shows. Two drafts copy committed rows, so the live duplicate check reads one as
 * already imported (`csvRow`, same source) and one as an enrichment (`manualRow`). The rest
 * are new: a buy, a low-confidence buy, a sell, cash interest and an inbound transfer without
 * its cost basis; plus an event that needs mapping and a line the parser could not read.
 * Committed rows carry no ISIN, so the matching drafts are identified by name.
 */
export async function seedDraftImport(
  db: ReturnType<typeof getDb>,
  userId: string,
  portfolioId: string,
  csvRow: typeof transactions.$inferInsert,
  manualRow: typeof transactions.$inferInsert,
  daysAgo: (n: number, hour?: number) => Date,
): Promise<void> {
  const vwce = { ticker: "VWCE", name: "Vanguard FTSE All-World UCITS ETF" };
  const copy = (row: typeof transactions.$inferInsert, confidence: number) => ({
    ...vwce,
    assetClass: "etf",
    action: row.type,
    quantity: row.quantity,
    unit: "shares",
    price: row.price,
    fees: "0",
    total: new Decimal(row.quantity!).times(row.price!).toFixed(2),
    currency: "EUR",
    executedAt: (row.executedAt as Date).toISOString(),
    confidence,
  });
  const draft = (
    days: number,
    d: {
      assetClass: string;
      action: string;
      ticker: string;
      isin?: string;
      wkn?: string;
      name: string;
      quantity: string;
      price: string;
      fees?: string;
      currency: string;
      confidence: number;
      attention?: string[];
    },
  ) => ({
    unit: d.assetClass === "cash" ? "currency" : "shares",
    fees: "0",
    ...d,
    // A transfer without its cost basis has no total yet.
    total: d.price === "0" ? null : new Decimal(d.quantity).times(d.price).toFixed(2),
    executedAt: daysAgo(days).toISOString(),
  });
  const drafts = [
    copy(csvRow, 0.99),
    copy(manualRow, 0.97),
    draft(12, {
      assetClass: "etf",
      action: "buy",
      ticker: "IWDA",
      isin: "IE00B4L5Y983",
      wkn: "A0RPWH",
      name: "iShares Core MSCI World UCITS ETF",
      quantity: "5",
      price: "88.40",
      fees: "1.00",
      currency: "EUR",
      confidence: 0.98,
    }),
    draft(20, {
      assetClass: "etf",
      action: "transfer_in",
      ticker: "IWDA",
      isin: "IE00B4L5Y983",
      wkn: "A0RPWH",
      name: "iShares Core MSCI World UCITS ETF",
      quantity: "2",
      price: "0",
      currency: "EUR",
      confidence: 0.92,
      attention: ["needs_cost_basis"],
    }),
    draft(9, {
      assetClass: "equity",
      action: "buy",
      ticker: "AAPL",
      isin: "US0378331005",
      wkn: "865985",
      name: "Apple Inc.",
      quantity: "2",
      price: "226.10",
      fees: "1.00",
      currency: "USD",
      confidence: 0.74,
    }),
    draft(6, {
      assetClass: "equity",
      action: "sell",
      ticker: "MSFT",
      isin: "US5949181045",
      wkn: "870747",
      name: "Microsoft Corporation",
      quantity: "1",
      price: "409.80",
      fees: "1.00",
      currency: "USD",
      confidence: 0.95,
    }),
    draft(14, {
      assetClass: "cash",
      action: "interest",
      ticker: "EUR",
      name: "Interest on cash",
      quantity: "1",
      price: "1.84",
      currency: "EUR",
      confidence: 0.88,
    }),
  ];
  const errors = [
    {
      message:
        "Unmapped event type: SSP_CORPORATE_ACTION_INSTRUMENT (no mapping yet, event kept for review)",
      severity: "attention",
      code: "unmapped_event_type",
      eventId: "demo-corporate-action",
      eventType: "SSP_CORPORATE_ACTION_INSTRUMENT",
      raw: {
        isin: "IE00BK5BQT80",
        name: "Vanguard FTSE All-World UCITS ETF",
        currency: "EUR",
        executedAt: daysAgo(25).toISOString(),
        shares: 1,
      },
    },
    {
      message: 'Line 41: "Account statement balance" could not be read',
      severity: "info",
      line: 41,
    },
  ];
  await db.insert(screenshotImports).values({
    id: demoId(SEED_EMAIL, "import", "tr-csv"),
    userId,
    portfolioId,
    parser: "tr-csv",
    parsedJson: { drafts, errors },
    status: "draft",
    createdAt: daysAgo(1),
  });
}
