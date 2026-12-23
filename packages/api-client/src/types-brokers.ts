// --- Interactive Brokers ---

export type IbkrStatus = "disconnected" | "connected" | "expired" | "error";

/** Public state of the user's IBKR Flex connection — never includes the token. */
export interface IbkrConnection {
  status: IbkrStatus;
  portfolioId: string | null;
  flexAccountId: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  lastReconciliation: CashReconciliation | null;
  syncing: boolean;
  /** Clean synced transactions are booked without a manual confirm. */
  autoBookSynced: boolean;
}

export interface IbkrConnectInput {
  token: string;
  queryId: string;
  portfolioId: string;
}

export interface IbkrSyncResult {
  status: IbkrStatus;
  importId?: string;
  drafts?: number;
  errors?: number;
  reconciliation?: CashReconciliation;
}

// --- Trade Republic ---

export type TrStatus =
  | "disconnected"
  // Push sent — awaiting the user's approval in the Trade Republic mobile app.
  | "awaiting_2fa"
  | "connected"
  | "expired"
  | "error";

/** TR's reported cash + position snapshot vs our derived figures (decimal strings). */
export interface CashReconciliation {
  checkedAt: string;
  cash: { currency: string; reported: string; derived: string; diff: string }[];
  /** Per-ISIN position diff (absent on older syncs before position snapshot was added). */
  positions?: { isin: string; reported: string; derived: string; diff: string }[] | null;
}

/** Public state of the user's Trade Republic connection — never includes secrets. */
export interface TrConnection {
  status: TrStatus;
  portfolioId: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  /** Last cash reconciliation (TR-reported vs derived), or null until first synced. */
  lastReconciliation: CashReconciliation | null;
  /** True while a background sync job is running. Poll GET /tr/connection to observe. */
  syncing: boolean;
  /** Clean synced transactions are booked without a manual confirm. */
  autoBookSynced: boolean;
  /** How the in-flight pairing signs in (`authenticator` = needs a code); null when none. */
  pairingMethod?: "push" | "authenticator" | null;
}

export interface TrConnectInput {
  phone: string;
  pin: string;
  portfolioId: string;
  /** Break-glass: a manually pasted aws-waf-token instead of the solver. */
  wafToken?: string;
}

export interface TrSyncResult {
  status: TrStatus;
  importId?: string;
  drafts?: number;
  errors?: number;
  cancelled?: number;
  reconciliation?: CashReconciliation;
}
