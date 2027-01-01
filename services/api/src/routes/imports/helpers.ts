import { and, eq } from "drizzle-orm";
import { portfolios, screenshotImports } from "@portfolio/db";
import type { FastifyInstance } from "fastify";
import type { DbOrTx } from "../../services/materialize-drafts/types.js";

// Helpers shared by the import upload, confirm, and resolve-manual routes
// (imports.ts, confirm.ts, resolve-manual.ts) — account-number matching and the
// in-transaction draft lock guard. ownedPortfolio was moved to routes/helpers.ts.

/**
 * Normalize an account number for comparison: strip non-alphanumerics, lowercase.
 * Returns null when the input is empty/null so two blank values never match.
 */
export function normalizeAccountNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const n = raw.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return n || null;
}

/**
 * Do two account identifiers refer to the same account? Exact normalized match, or a
 * suffix match (one is the tail of the other, ≥6 chars) so a full IBAN in one document
 * matches a short depot/Kontonummer in another (e.g. DKB IBAN `DE78…1066505387` vs the
 * stored Kontonummer `1066505387`). Blank on either side never matches.
 */
export function accountsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeAccountNumber(a);
  const nb = normalizeAccountNumber(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  return short.length >= 6 && long.endsWith(short);
}

/**
 * Does a portfolio match a single identifier detected in a document? A portfolio carries
 * up to two identifiers (depot account number + bank IBAN); a given document only shows
 * one, so we test the detected value against both. Keeps the OR in one place across the
 * import call sites (auto-prefill match + mismatch verdict).
 */
export function portfolioMatchesAccount(
  p: { accountNumber: string | null; iban: string | null },
  detected: string | null | undefined,
): boolean {
  return accountsMatch(p.accountNumber, detected) || accountsMatch(p.iban, detected);
}

/**
 * Verdict on whether a file's detected account number conflicts with the *selected*
 * target portfolio (#197). Returns null when there's nothing to warn about (no detected
 * number, it matches the selected portfolio, or there's nothing comparable on either
 * side). Otherwise names the likely-owner portfolio (`other_portfolio`) or flags a soft
 * mismatch when the selected portfolio's own account number differs (`no_match`).
 */
export async function accountMismatchVerdict(
  app: FastifyInstance,
  userId: string,
  detected: string | null | undefined,
  selectedPortfolioId: string,
): Promise<
  | { kind: "other_portfolio"; matchedPortfolioId: string; matchedName: string; detected: string }
  | { kind: "no_match"; detected: string }
  | null
> {
  if (!normalizeAccountNumber(detected)) return null;
  const rows = await app.db
    .select({
      id: portfolios.id,
      name: portfolios.name,
      accountNumber: portfolios.accountNumber,
      iban: portfolios.iban,
    })
    .from(portfolios)
    .where(eq(portfolios.userId, userId));
  const selected = rows.find((p) => p.id === selectedPortfolioId);
  if (selected && portfolioMatchesAccount(selected, detected)) return null;
  const other = rows.find(
    (p) => p.id !== selectedPortfolioId && portfolioMatchesAccount(p, detected),
  );
  if (other) {
    return {
      kind: "other_portfolio",
      matchedPortfolioId: other.id,
      matchedName: other.name,
      detected: detected as string,
    };
  }
  // No portfolio matches: warn only when the selected portfolio has its own (differing)
  // account number or IBAN — otherwise there's nothing to compare against.
  if (selected?.accountNumber || selected?.iban) {
    return { kind: "no_match", detected: detected as string };
  }
  return null;
}

export type LockDraftImportResult =
  | { kind: "ok"; parsedJson: unknown }
  | { kind: "not_found" }
  | { kind: "not_draft"; error: "already_confirmed" | "not_draft" };

/**
 * The row-locked read behind `lockDraftImport`, exported so a test can assert the
 * `FOR UPDATE` clause on PGlite (which serialises transactions on its single connection
 * and therefore cannot exercise the lock through a concurrent race).
 */
export function lockDraftImportRow(tx: DbOrTx, importId: string, userId: string) {
  return tx
    .select({
      status: screenshotImports.status,
      parsedJson: screenshotImports.parsedJson,
    })
    .from(screenshotImports)
    .where(and(eq(screenshotImports.id, importId), eq(screenshotImports.userId, userId)))
    .for("update");
}

/**
 * Re-read and row-lock (`FOR UPDATE`) a `screenshot_imports` row inside a write
 * transaction so concurrent confirm / resolve-manual calls serialise and cannot
 * double-book the import's drafts.
 */
export async function lockDraftImport(
  tx: DbOrTx,
  importId: string,
  userId: string,
): Promise<LockDraftImportResult> {
  const [lockedImp] = await lockDraftImportRow(tx, importId, userId);
  if (!lockedImp) {
    return { kind: "not_found" };
  }
  if (lockedImp.status !== "draft") {
    return {
      kind: "not_draft",
      error: lockedImp.status === "confirmed" ? "already_confirmed" : "not_draft",
    };
  }
  return { kind: "ok", parsedJson: lockedImp.parsedJson };
}
