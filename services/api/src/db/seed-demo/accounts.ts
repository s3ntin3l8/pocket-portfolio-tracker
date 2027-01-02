import { eq } from "drizzle-orm";
import {
  accountHolders,
  portfolios,
  trConnections,
  ibkrConnections,
  documents,
  type users,
} from "@portfolio/db";
import type { getDb } from "../client.js";
import { SEED_EMAIL, type SeedAccounts } from "./context.js";
import { demoId } from "./helpers.js";

export async function seedAccounts(
  db: ReturnType<typeof getDb>,
  user: typeof users.$inferSelect,
  now: Date,
  daysAgo: (n: number, hour?: number) => Date,
): Promise<SeedAccounts> {
  // --- Account holders -----------------------------------------------------

  const [self, child] = await db
    .insert(accountHolders)
    .values(
      [
        {
          userId: user.id,
          // Deliberately generic/fictional — this name renders directly in captured
          // screenshots (e.g. the Tax screen's "{holder} — {year}" header), which land
          // in the README and the PWA manifest. Never a real name (CLAUDE.md: "No
          // personal/account-holder names… in public artifacts").
          name: "Sample Investor",
          type: "self",
          birthYear: now.getUTCFullYear() - 34,
          // German tax profile: FSA cap + effective KapSt+Soli rate — powers /tax.
          taxAllowanceAnnual: "1000",
          capitalGainsTaxRate: "0.26375",
          churchTax: false,
          taxResidence: "DE",
        },
        {
          userId: user.id,
          name: "Sample Child",
          type: "child",
          birthYear: now.getUTCFullYear() - 9,
        },
      ].map((holder, sortOrder) => ({ ...holder, sortOrder })),
    )
    .returning();
  // Stable ids (see demoId): re-keyed before anything references them.
  for (const holder of [self, child]) {
    const id = demoId(SEED_EMAIL, "account-holder", holder.name);
    await db.update(accountHolders).set({ id }).where(eq(accountHolders.id, holder.id));
    holder.id = id;
  }

  // --- Portfolios ------------------------------------------------------------

  const [
    idPortfolio,
    trPortfolio,
    goldPortfolio,
    mfPortfolio,
    cashPortfolio,
    ibkrPortfolio,
    kidPortfolio,
  ] = await db
    .insert(portfolios)
    .values(
      [
        {
          userId: user.id,
          name: "Stockbit — IDX Equities",
          baseCurrency: "IDR",
          accountHolderId: self.id,
          brokerage: "Stockbit",
          country: "ID",
          cashCounted: false,
        },
        {
          userId: user.id,
          name: "Trade Republic",
          baseCurrency: "EUR",
          accountHolderId: self.id,
          brokerage: "Trade Republic",
          country: "DE",
          cashCounted: false,
          // Per-depot FSA allocation, within the holder's €1,000 cap above.
          taxAllowanceAnnual: "1000",
        },
        {
          userId: user.id,
          name: "Pegadaian Gold",
          baseCurrency: "IDR",
          accountHolderId: self.id,
          brokerage: "Pegadaian",
          country: "ID",
          cashCounted: false,
        },
        {
          userId: user.id,
          name: "Bibit Reksa Dana",
          baseCurrency: "IDR",
          accountHolderId: child.id,
          brokerage: "Bibit",
          country: "ID",
          cashCounted: false,
        },
        {
          userId: user.id,
          name: "DKB Tagesgeld",
          baseCurrency: "EUR",
          accountHolderId: self.id,
          brokerage: "DKB",
          country: "DE",
          // Cash-inside boundary: a savings account, not a mixed checking account.
          cashCounted: true,
        },
        // The holdings map's busy depot: many US equities, so the map has a group of small cells.
        {
          userId: user.id,
          name: "Interactive Brokers",
          baseCurrency: "EUR",
          accountHolderId: self.id,
          brokerage: "Interactive Brokers",
          country: "DE",
          cashCounted: false,
        },
        // The child's second depot (Germany), so grouping by person and the depot code have an
        // owner with depots in two countries, and the map has a small group in its own row.
        {
          userId: user.id,
          name: "Trade Republic Kinderdepot",
          baseCurrency: "EUR",
          accountHolderId: child.id,
          brokerage: "Trade Republic",
          country: "DE",
          cashCounted: false,
        },
      ].map((portfolio, i, all) => ({
        ...portfolio,
        // Position within the holder's depots (creation order in this list).
        sortOrder: all.slice(0, i).filter((o) => o.accountHolderId === portfolio.accountHolderId)
          .length,
      })),
    )
    .returning();
  // Stable ids (see demoId): re-keyed before anything references them.
  for (const p of [
    idPortfolio,
    trPortfolio,
    goldPortfolio,
    mfPortfolio,
    cashPortfolio,
    ibkrPortfolio,
    kidPortfolio,
  ]) {
    const id = demoId(SEED_EMAIL, "portfolio", p.name);
    await db.update(portfolios).set({ id }).where(eq(portfolios.id, p.id));
    p.id = id;
  }

  // An expired Trade Republic login bound to the TR depot, so Holdings shows the renew banner
  // (visual scene `holdings-tr-expired`). The credentials are placeholders: nothing decrypts
  // them in the demo, and the Renew button is never pressed.
  await db.insert(trConnections).values({
    userId: user.id,
    portfolioId: trPortfolio.id,
    phoneEnc: "demo-placeholder",
    pinEnc: "demo-placeholder",
    status: "expired",
    lastSyncAt: daysAgo(2),
  });

  // A working Interactive Brokers connection on the IBKR depot, so a connected broker card (its
  // ⋯ menu and the disconnect confirm, scene `accounts-depot-ibkr-disconnect`) has something to
  // show. Placeholder token and query id, no account id; the demo runs on PGlite, where the
  // scheduler (and so the daily Flex sync) is off, and Sync is never pressed.
  await db.insert(ibkrConnections).values({
    userId: user.id,
    portfolioId: ibkrPortfolio.id,
    tokenEnc: "demo-placeholder",
    queryId: "demo-placeholder",
    status: "connected",
    lastSyncAt: daysAgo(1),
    // One cash gap and one position gap (synthetic), so the reconciliation banner on Activity
    // and the "Needs attention" rows have something to render. NVDA carries an ISIN below so the
    // position gap resolves to its holding. The cash gap's driftSincePrev (5.00) is above
    // DRIFT_THRESHOLD (0.50) and below the 55.00 gap, so detectAnomalies emits
    // reconciliation_drift and reconciliationItems folds it into the merged
    // reconciliation_gap_drift row the reconciliation scenes rely on — keep it in that range.
    lastReconciliation: {
      checkedAt: daysAgo(1).toISOString(),
      cash: [
        {
          currency: "EUR",
          reported: "412.80",
          derived: "357.80",
          diff: "55.00",
          driftSincePrev: "5.00",
        },
      ],
      positions: [{ isin: "US67066G1040", reported: "10.4", derived: "9.4", diff: "1" }],
    },
  });

  // Annual tax reports in the inbox (Reports › Documents, the coverage grid): rows only, no
  // stored file, so the grid and list render but a download in the demo has nothing to serve.
  // Gaps on purpose: Interactive Brokers and Bibit have no 2025 report, and Pegadaian (gold)
  // has none at all. The year-end Depotauszug is a depot statement, kind `other`, not a report.
  // Fixed dates, so the page reads the same on every run.
  const DEMO_DOCS: [typeof trPortfolio, number, string, "pytr" | "upload", number, string][] = [
    [trPortfolio, 2022, "Steuerbericht_2022.pdf", "pytr", 166_012, "2023-02-04"],
    [trPortfolio, 2023, "Steuerbericht_2023.pdf", "pytr", 179_340, "2024-02-05"],
    [trPortfolio, 2024, "Steuerbericht_2024.pdf", "pytr", 192_118, "2025-02-06"],
    [trPortfolio, 2025, "Steuerbericht_2025.pdf", "pytr", 65_204, "2026-02-07"],
    [trPortfolio, 2025, "Depotauszug_31-12-2025.pdf", "pytr", 212_480, "2026-01-05"],
    [cashPortfolio, 2024, "Jahressteuerbescheinigung_2024.pdf", "upload", 89_310, "2025-03-12"],
    [cashPortfolio, 2025, "Jahressteuerbescheinigung_2025.pdf", "upload", 102_044, "2026-03-19"],
    [ibkrPortfolio, 2023, "ActivityStatement_2023.pdf", "upload", 113_552, "2024-03-08"],
    [ibkrPortfolio, 2024, "ActivityStatement_2024.pdf", "upload", 126_730, "2025-03-10"],
    [idPortfolio, 2025, "Bukti_potong_2025.pdf", "upload", 176_206, "2026-03-21"],
    [kidPortfolio, 2025, "Steuerbericht_2025.pdf", "pytr", 110_118, "2026-02-12"],
  ];
  await db.insert(documents).values(
    DEMO_DOCS.map(([p, taxYear, filename, source, sizeBytes, stored]) => ({
      id: demoId(SEED_EMAIL, "document", p.name, String(taxYear), filename),
      userId: user.id,
      portfolioId: p.id,
      storageKey: `demo/tax_report/${taxYear}/${filename}`,
      mimeType: "application/pdf",
      originalFilename: filename,
      sizeBytes,
      status: "retained",
      source,
      category: "tax_report",
      kind: filename.startsWith("Depotauszug") ? "other" : "annual_tax_report",
      taxYear,
      storedAt: new Date(`${stored}T09:00:00Z`),
    })),
  );

  return {
    holders: { self, child },
    portfolios: {
      idPortfolio,
      trPortfolio,
      goldPortfolio,
      mfPortfolio,
      cashPortfolio,
      ibkrPortfolio,
      kidPortfolio,
    },
  };
}
