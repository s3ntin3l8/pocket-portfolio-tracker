import type { BenchmarkSymbolEntry } from "./types-performance.js";

// --- Response shapes (mirror the API) ------------------------------------

export interface User {
  id: string;
  authSub: string;
  email: string;
  name: string | null;
  displayCurrency: string;
  /** Null until the onboarding flow finishes (or is explicitly skipped). */
  onboardingCompletedAt: string | null;
  /** Derived from the Authentik admin group each request; gates the admin UI. */
  isAdmin: boolean;
}

/** "self" | "child" | "other". A portfolio whose holder is "child" is a Kinderdepot. */
export type AccountHolderType = "self" | "child" | "other";

/** A person an investment account belongs to. Linked from any number of portfolios so
 * birth year + child-ness are entered once and shared (see issue #207). */
export interface AccountHolder {
  id: string;
  userId: string;
  name: string;
  type: AccountHolderType;
  /** Birth year — powers the "to age 18" forecast for a child. Null if unknown. */
  birthYear: number | null;
  // German tax profile (all optional).
  /** Annual Sparerpauschbetrag (e.g. "1000" for €1,000). Null = not configured. */
  taxAllowanceAnnual: string | null;
  /** Kapitalertragsteuer rate (e.g. "0.25" for 25%). Null = not configured (defaults to 0.25). */
  capitalGainsTaxRate: string | null;
  /** Church-tax surcharge flag. */
  churchTax: boolean | null;
  /** ISO-3166-1 alpha-2 tax residence (e.g. "DE"). Null = not configured. */
  taxResidence: string | null;
  /** Display position among the user's holders (0-based). Display only. */
  sortOrder: number;
  createdAt: string;
}

export interface AccountHolderInput {
  name: string;
  type: AccountHolderType;
  birthYear?: number | null;
  taxAllowanceAnnual?: string | null;
  capitalGainsTaxRate?: string | null;
  churchTax?: boolean | null;
  taxResidence?: string | null;
}

export interface UserPreferences {
  dashboardPeriod: "ytd" | "1y" | "5y" | "max";
  dashboardKpis: string[] | null;
  /** Global cost-basis method — replaces the old per-page `?costBasis=` toggle. */
  costBasisMode: "purchase_price" | "total_paid";
  /** Global tax regime — drives the Tax screen (DE/ID) and the sparplan harvest gate. */
  taxRegime: "DE" | "ID";
  /**
   * User's selected reference indices (1–3 entries). The first one (displayOrder
   * = 0) drives the existing BenchmarkCard on /insights; all of them drive the
   * new per-year comparison card. Empty array would only happen during a failed
   * migration; the API normalizes to a single ^GSPC default in that case.
   */
  benchmarkSymbols: BenchmarkSymbolEntry[];
  /** Risk-free rate for Sharpe/Sortino (decimal fraction). Null = auto-detect. */
  riskFreeRate: number | null;
  /** User's target retirement age. Null = no retirement forecast target. */
  retirementAge: number | null;
  /** Opt-in: keep assistant conversations server-side (off by default). */
  assistantSaveHistory: boolean;
  /** Opt-in: attach documents to an assistant chat (off by default). */
  assistantAttachments: boolean;
}

/** A personal access token's metadata (never the secret). */
export interface ApiToken {
  id: string;
  name: string;
  tokenPrefix: string;
  scope: "read" | "write";
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

/** The create response — the only place the plaintext `token` is ever returned. */
export interface ApiTokenWithSecret extends ApiToken {
  token: string;
}
