import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { users, apiTokens, transactions, transactionSources } from "@portfolio/db";
import { PAT_PREFIX, hashToken, hashPassword } from "../plugins/auth.js";
import { ensureDb, getDb, closeDb } from "./client.js";
import { loadConfig } from "../plugins/env.js";
import { configureServices } from "../services/configure.js";
import { seedAccounts } from "./seed-demo/accounts.js";
import { seedAuditLog } from "./seed-demo/audit-log.js";
import { seedBibit } from "./seed-demo/bibit.js";
import { ensureIncomeThisYear } from "./seed-demo/current-year-income.js";
import { SEED_EMAIL, type SeedContext } from "./seed-demo/context.js";
import { seedDkbAndOthers } from "./seed-demo/dkb-and-others.js";
import { seedDraftImport } from "./seed-demo/draft-import.js";
import { createDateHelpers, demoId } from "./seed-demo/helpers.js";
import { seedHistory } from "./seed-demo/history.js";
import { seedInstruments } from "./seed-demo/instruments.js";
import { seedMarketData } from "./seed-demo/market-data.js";
import { seedPegadaian } from "./seed-demo/pegadaian.js";
import { seedStockbit } from "./seed-demo/stockbit.js";
import { seedTradeRepublic } from "./seed-demo/trade-republic.js";

export {
  demoPriceSeries,
  demoSnapshotWalk,
  demoBenchmarkWalk,
  DEMO_GSPC_YEAR_END_CLOSES,
  DEMO_GSPC_TODAY,
} from "./seed-demo/helpers.js";

/**
 * Rich demo dataset for the screenshot pipeline (see `visual/` at the repo root, and the plan doc `.claude/plans/can-we-make-some-distributed-seal.md`).
 * Distinct from `seed.ts` (a single near-empty admin user for a fresh dev DB) — this
 * seeds a full portfolio/transaction/price graph spanning every asset class so every
 * hero screen (dashboard, holdings, insights, reports, tax) renders real, non-empty
 * data. Idempotent: re-running deletes the demo user (cascades through every
 * FK-owned row) and rebuilds from scratch, so it's safe to run repeatedly against the
 * same throwaway PGlite dir.
 *
 * Writes the freshly-minted personal-access-token secret to `patOutPath` (never
 * hardcoded — avoids tripping detect-secrets and avoids a stale committed credential).
 * The screenshot driver reads it back to mint a forged Auth.js session cookie
 * (`Authorization: Bearer pt_…`) — see `apps/web/scripts/mint-session.mjs` for why
 * this bypasses Authentik without touching real auth code.
 *
 * Dates are relative to the run date (not hardcoded), so screenshots regenerated
 * later stay looking current rather than visibly stale.
 */
const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || "";
const DEMO_AUTH_SUB = SEED_PASSWORD ? `local|${SEED_EMAIL}` : "demo|pocket";

// --- seed ------------------------------------------------------------------
export async function seedDemo(patOutPath?: string, now = new Date()): Promise<void> {
  const { daysAgo, monthsAgoDate, couponDateTime, couponDate } = createDateHelpers(now);
  const db = getDb();

  // Idempotent re-seed: delete the demo user, which cascades (onDelete: "cascade")
  // through account_holders, portfolios, instruments-owned transaction rows,
  // api_tokens, etc. down to every row this script owns. Instruments are global
  // reference data (not user-owned) — cleaned up separately by symbol below so a
  // re-run doesn't violate the (market, symbol) unique index.
  // Delete by email to handle authSub changes (e.g. PAT mode → local auth mode).
  await db.delete(users).where(eq(users.email, SEED_EMAIL));

  const passwordHash = SEED_PASSWORD ? hashPassword(SEED_PASSWORD) : undefined;
  const [user] = await db
    .insert(users)
    .values({
      authSub: DEMO_AUTH_SUB,
      email: SEED_EMAIL,
      name: "Demo",
      passwordHash,
      // In local-password mode this is the documented alternative to
      // POST /auth/local/setup for bootstrapping a self-host (README, .env.example) —
      // it must produce an admin for the same reason that route does: GET
      // /auth/local/setup-status closes the bootstrap the moment ANY user row exists,
      // and only an existing admin can promote one via PATCH /admin/users/:id/admin.
      // A non-admin first user here would permanently lock the deployment out of
      // /admin/*. Not set in PAT/dev-bypass mode (no password) — that path already gets
      // isAdmin from NODE_ENV === "development" (plugins/auth.ts), not this column.
      isAdmin: Boolean(SEED_PASSWORD),
      // The demo user already owns a full dataset — without this, the first visit after
      // `make dev-setup` is bounced into the new-user onboarding wizard (the same
      // backfill rule the onboarding migration applies to users with real portfolios).
      // Real users are gated in apps/web's (app) layout: a resolved `me` with a null
      // `onboardingCompletedAt` redirects to /onboarding until /me's onboarding-complete
      // route (routes/me.ts) sets it. Seeding it here only exempts the demo user.
      onboardingCompletedAt: new Date(),
    })
    .returning();

  // pt_ + 43 url-safe chars (32 bytes) — same shape routes/me.ts mints for a real PAT.
  // When no output path is given AND the target is a PGlite dev database, use a
  // deterministic secret so the value can be hardcoded in the dev environment config
  // (DEV_AUTH_TOKEN in .env). A random secret is used for any real Postgres database
  // to prevent planting a known backdoor credential in a shared/staging environment.
  const isDevPglite = !patOutPath && process.env.DATABASE_URL?.startsWith("pglite://");
  const secret = isDevPglite
    ? `${PAT_PREFIX}dev-pat-for-local-development-only`
    : `${PAT_PREFIX}${randomBytes(32).toString("base64url")}`;
  await db.insert(apiTokens).values({
    userId: user.id,
    name: "screenshot-pipeline",
    scope: "write",
    tokenHash: hashToken(secret),
    tokenPrefix: secret.slice(0, 12),
  });

  const { holders, portfolios } = await seedAccounts(db, user, now, daysAgo);
  const { instruments, basket } = await seedInstruments(db, daysAgo, couponDate);
  const { trPortfolio } = portfolios;
  const { vwce } = instruments;

  // --- Transactions ------------------------------------------------------------
  //
  // Spans buy/sell/dividend/coupon/interest/savings_plan/deposit/withdrawal/
  // transfer_in/transfer_out/bonus_cash/fee/tax/adjustment — every major type
  // the UI renders except `split` (which is modeled via `corporate_actions`
  // rows below — a `split` transaction is a no-op in the engine and was removed).
  // Data ranges from ~2020 to present (~2200 days) so Reports, Insights, and
  // Tax screens have multi-year history to show.

  const txRows: (typeof transactions.$inferInsert)[] = [];

  const ctx: SeedContext = {
    db,
    now,
    daysAgo,
    monthsAgoDate,
    couponDateTime,
    couponDate,
    user,
    holders,
    portfolios,
    instruments,
    basket,
    txRows,
    goldPlanInsts: [],
  };
  await seedStockbit(ctx);
  await seedTradeRepublic(ctx);
  await seedPegadaian(ctx);
  await seedBibit(ctx);
  await seedDkbAndOthers(ctx);
  ensureIncomeThisYear(ctx);

  // A Trade Republic CSV re-import, read back as one draft for its own Savings plan row:
  // that row is marked as CSV-sourced so the draft is a same-source duplicate. The source
  // changes no figure, only the row's source chip.
  const vwcePlan = txRows.filter(
    (r) =>
      r.portfolioId === trPortfolio.id && r.instrumentId === vwce.id && r.type === "savings_plan",
  );
  vwcePlan[0]!.source = "csv";

  // Fixed ids (see demoId), built from the row's content so that a new seed row does not move
  // the ids of the others; `seen` numbers rows that are otherwise equal.
  const seen = new Map<string, number>();
  for (const row of txRows) {
    if (row.id) continue;
    const content = [
      row.portfolioId,
      row.instrumentId ?? "",
      row.type,
      row.executedAt!.toISOString(),
      row.quantity ?? "",
      row.price ?? "",
      row.fees ?? "",
      row.tax ?? "",
      row.currency,
    ];
    const key = content.join("|");
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    row.id = demoId(SEED_EMAIL, "transaction", ...content, String(n));
  }

  await db.insert(transactions).values(txRows);

  // The itemised taxes of the two taxed dividends above, as a broker's dividend statement
  // carries them (`transaction_sources.tax_components`, read by `loadItemisedTaxes`). Each sums
  // to its row's `tax`. No stored document: the rows exist for the Tax page's withheld-by-kind
  // and foreign-tax drill-downs (scenes `tax-withheld`, `tax-country`).
  const WITHHELD_SOURCES: [string, Record<string, string>][] = [
    ["vwce-dividend-withheld", { kapitalertragsteuer: "7.01", solidaritaetszuschlag: "0.39" }],
    [
      "msft-dividend-withheld",
      { quellensteuer: "1.62", kapitalertragsteuer: "1.08", solidaritaetszuschlag: "0.06" },
    ],
  ];
  await db.insert(transactionSources).values(
    WITHHELD_SOURCES.map(([key, taxComponents]) => {
      const id = demoId(SEED_EMAIL, "transaction", key);
      const row = txRows.find((r) => r.id === id)!;
      return {
        id: demoId(SEED_EMAIL, "transaction-source", key),
        transactionId: id,
        sourceType: "pdf" as const,
        externalId: `demo:${key}`,
        tax: row.tax,
        perShare: row.perShare,
        shares: row.shares,
        taxComponents,
      };
    }),
  );

  await seedDraftImport(db, user.id, trPortfolio.id, vwcePlan[0]!, vwcePlan[1]!, daysAgo);

  await seedMarketData(ctx);
  await seedHistory(ctx);
  await seedAuditLog(db, DEMO_AUTH_SUB, daysAgo);

  if (patOutPath) {
    await writeFile(patOutPath, secret, "utf8");
  }

  console.log(`Demo data seeded for user ${user.id} (${txRows.length} transactions).`);
}

// Allow running directly: `tsx src/db/seed-demo.ts [patOutPath]`.
const invokedDirectly = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (invokedDirectly) {
  configureServices(await loadConfig());
  await ensureDb();
  await seedDemo(process.argv[2]);
  await closeDb();
}
