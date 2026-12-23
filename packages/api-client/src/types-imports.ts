import type {
  ParsedTransaction,
  ParsedGoldContract,
  ImportIssue,
  DocumentCategory,
  DocumentKind,
} from "@portfolio/schema";

/** A draft transaction matched a transaction already committed to the candidate portfolio
 * — likely a cross-format re-import (#196). The review screen pre-deselects these. */
export interface LikelyDuplicate {
  /**
   * "enrichment": different source and the import carries a document or taxComponents.
   *   → blue info badge; auto-applied at confirm time (no blocking 409).
   * "duplicate": same source or no new value.
   *   → amber warning badge; excluded from default "Confirm all", blocks with 409.
   */
  kind: "enrichment" | "duplicate";
  /** The match is the very same broker record: Confirm never writes it again (#1388). */
  sameRecord?: boolean;
  /** Source of the already-committed transaction (e.g. "csv", "screenshot"). */
  source: string | null;
  /** When the already-committed transaction executed (ISO date). */
  executedAt: string;
  /** Id of the matched committed transaction (for the Enrich existing action). */
  matchedTransactionId?: string;
}

/** A draft enriched with a cross-source duplicate hint (otherwise a plain ParsedTransaction). */
export type DraftTransaction = ParsedTransaction & { likelyDuplicate?: LikelyDuplicate };

/** Per-draft annotation returned by the preview duplicate-check endpoint (#259). */
export interface DuplicateAnnotation {
  /** Index into the import's stored draft list (parsedJson.drafts). */
  draftIndex: number;
  kind: "enrichment" | "duplicate";
  /** See {@link LikelyDuplicate.sameRecord}. */
  sameRecord?: boolean;
  matchedTransactionId: string;
  matchedSource: string | null;
  matchedExecutedAt: string;
  name: string | null;
  action: string;
  quantity: string;
  executedAt: string;
}

/** Verdict that a file's account number conflicts with the chosen portfolio (#197). */
export interface AccountMismatch {
  /** `other_portfolio`: the file matches a *different* portfolio (named below).
   *  `no_match`: no portfolio matches, but the selected one has a differing account number. */
  kind: "other_portfolio" | "no_match";
  /** The likely-owner portfolio (only for `other_portfolio`). */
  matchedPortfolioId?: string;
  matchedName?: string;
  /** The account number detected on the file. */
  detected: string;
}

/** The earlier import a duplicate upload matched. */
export interface ImportDuplicateRef {
  id: string;
  status: "draft" | "confirmed" | "discarded";
  createdAt: string;
}

export interface CsvImportResult {
  importId: string;
  drafts: DraftTransaction[];
  contracts: ParsedGoldContract[];
  errors: ImportIssue[];
  /** Parser tag stored on the import (the `parser` `GET /imports` lists): `dkb`, `tr-csv`,
   *  `csv`, `dkb-pdf`, `tr-pdf`, or the vision provider's name. Absent on a report PDF. */
  parser?: string;
  /** Display name of a broker-specific parser (`"DKB"`, `"Trade Republic"`, …); null for
   *  generic CSV and vision. */
  detectedBroker?: string | null;
  /** On a duplicate (`alreadyExists` / `alreadyConfirmed`): the import it matched. */
  existingImport?: ImportDuplicateRef;
  /** True when the exact file was already uploaded and the existing draft was returned. */
  alreadyExists?: boolean;
  /** True when the exact file was already uploaded and fully confirmed. */
  alreadyConfirmed?: boolean;
  /** Portfolio whose accountNumber matched the file's detected account, if any. */
  matchedPortfolioId?: string | null;
  /** Portfolio to pre-select in the upload "confirm portfolio" step: the account match,
   *  else the user's sole portfolio. Null when neither applies (user must pick). */
  suggestedPortfolioId?: string | null;
  /** Set when the file's account looks like it belongs to a different portfolio. */
  accountMismatch?: AccountMismatch | null;
  /** A deterministic import whose account matched a portfolio was written straight
   *  into the transactions table as draft rows (no review step). `drafts` is then absent. */
  materialized?: boolean;
  /** The depot stored on the import: the parser's own match, else the requested one. For a
   *  materialized import, its target portfolio. */
  portfolioId?: string | null;
  /** Number of draft transactions materialized. */
  materializedCount?: number;
}

export interface ScreenshotImportResult {
  importId: string;
  drafts: DraftTransaction[];
  /** Financed gold-purchase contracts (Pegadaian/Galeri 24 cicilan). */
  contracts: ParsedGoldContract[];
  errors: ImportIssue[];
  /** Parser tag stored on the import (the `parser` `GET /imports` lists): `dkb`, `tr-csv`,
   *  `csv`, `dkb-pdf`, `tr-pdf`, or the vision provider's name. Absent on a report PDF. */
  parser?: string;
  /** Display name of a broker-specific parser (`"DKB"`, `"Trade Republic"`, …); null for
   *  generic CSV and vision. */
  detectedBroker?: string | null;
  /** On a duplicate (`alreadyExists` / `alreadyConfirmed`): the import it matched. */
  existingImport?: ImportDuplicateRef;
  /** True when the exact image was already uploaded and the existing draft was returned. */
  alreadyExists?: boolean;
  /** True when the exact image was already uploaded and fully confirmed. */
  alreadyConfirmed?: boolean;
  /** Portfolio whose accountNumber matched the document's detected account, if any. */
  matchedPortfolioId?: string | null;
  /** Portfolio to pre-select in the upload "confirm portfolio" step: the account match,
   *  else the user's sole portfolio. Null when neither applies (user must pick). */
  suggestedPortfolioId?: string | null;
  /** Set when the file's account looks like it belongs to a different portfolio. */
  accountMismatch?: AccountMismatch | null;
  /** A deterministic PDF whose account matched a portfolio was written straight
   *  into the transactions table as draft rows (no review step). `drafts` is then absent. */
  materialized?: boolean;
  /** The depot stored on the import: the parser's own match, else the requested one. For a
   *  materialized import, its target portfolio. */
  portfolioId?: string | null;
  /** Number of draft transactions materialized. */
  materializedCount?: number;
  /** Set when the uploaded PDF was recognized as an account-level report (e.g. the annual
   *  TR tax report) rather than a transaction statement — detected before the vision-LLM
   *  fallback ever runs, so no import row is created and no bytes are persisted. `drafts`/
   *  `contracts`/`errors`/`importId` are absent/meaningless on this branch; the caller
   *  should re-upload the same file to `uploadDocument()` (with a chosen portfolioId) to
   *  actually save it into the tax-reports inbox. */
  isReport?: boolean;
  reportCategory?: DocumentCategory;
  reportTaxYear?: number | null;
  reportTitle?: string;
}

/** Brief summary of a retained source document, embedded on ImportRecord (#231). */
export interface ImportDocumentSummary {
  id: string;
  originalFilename: string | null;
  mimeType: string;
  sizeBytes: number | null;
  storedAt: string;
}

/** A past import in the user's history (draft, confirmed, or discarded). */
export interface ImportRecord {
  id: string;
  portfolioId: string | null;
  parser: string;
  status: "draft" | "confirmed" | "discarded";
  confidence: string | null;
  count: number;
  /** Correlation id shared by all imports created in one upload step (null for legacy/
   *  single-file rows). Lets the import history group a same-step batch as one unit. */
  batchId: string | null;
  createdAt: string;
  /** Retained source document, if one exists and the portfolio has retention enabled. */
  document: ImportDocumentSummary | null;
  /**
   * The uploaded file's original name, for display — available even before confirm/retention
   * (a "staged" document still carries it), unlike {@link document} which is retained-only.
   * Never implies a downloadable file exists; use `document` for that.
   */
  originalFilename: string | null;
}

/** Signed-URL response for a retained source document. */
export interface DocumentUrlResponse {
  url: string;
  filename: string | null;
  mimeType: string;
}

/** An account-level document in the tax-reports inbox (TR postbox fetch or user upload). */
export interface InboxDocument {
  id: string;
  category: string;
  /** What a tax report is; null on receipts. */
  kind: DocumentKind | null;
  taxYear: number | null;
  /** "pytr" for a TR postbox fetch, "upload" for a user upload. */
  source: string | null;
  originalFilename: string | null;
  mimeType: string;
  sizeBytes: number | null;
  portfolioId: string | null;
  /** Display name of the linked portfolio/connection, when known — null for uploads with
   *  no portfolio selected. */
  portfolioLabel: string | null;
  storedAt: string;
}

/** One user's unmapped broker events, as seen by an admin (`GET /admin/imports/unmapped-types`). */
export interface AdminUnmappedEventTypes {
  userId: string;
  email: string;
  types: UnmappedEventType[];
}

/**
 * An event type that reached the importer but had no mapping (the safety net). A non-empty
 * list means a sync source (Trade Republic) emitted a type we don't yet classify — it is
 * excluded from balances until mapped.
 */
export interface UnmappedEventType {
  /** TR event type, or null for the schema-unparseable (e.g. null-eventType) case. */
  eventType: string | null;
  code: "unmapped_event_type" | "unparseable_event";
  message: string;
  count: number;
  lastSeen: string;
  /** Raw source-event fields for debugging / seeding a mapping. */
  sample: {
    isin?: string | null;
    name?: string | null;
    currency?: string | null;
    executedAt?: string | null;
    amount?: number | null;
    shares?: number | null;
  } | null;
}

/** `POST /imports/:importId/resolve-manual`: the draft is closed as added. */
export interface ResolveImportManuallyResult {
  importId: string;
  status: "confirmed";
  transactionId: string;
  /** The depot of the linked transaction (now also the import's). */
  portfolioId: string;
}

/** A single import with its parsed drafts — used to review a staged draft. */
export interface ImportDetail {
  id: string;
  portfolioId: string | null;
  parser: string;
  status: "draft" | "confirmed" | "discarded";
  /** A draft still waits: read from the ledger rows once written there (the record then says `confirmed`). */
  hasDraft: boolean;
  /** A row of it counts in the ledger; with no draft row either, a `confirmed` record was discarded. */
  hasBooked?: boolean;
  drafts: DraftTransaction[];
  contracts: ParsedGoldContract[];
  errors: ImportIssue[];
}

/** One selected draft that economically matches an already-committed transaction (#217, #230). */
/**
 * The user's per-row decision for a duplicate the server reported:
 * - `skip`   — don't write it and don't enrich anything with it
 * - `import` — write it as its own transaction even though it duplicates an existing one
 * - `enrich` — fold it into the matched transaction (link the document, merge tax/fees)
 */
export type DuplicateResolutionAction = "skip" | "import" | "enrich";

export interface DuplicateResolution {
  /** Index of the draft in the submitted confirm-subset. */
  draftIndex: number;
  action: DuplicateResolutionAction;
}

export interface DuplicateMatch {
  /** Instrument name/ISIN/ticker of the duplicated draft (best-effort, may be null). */
  name: string | null;
  action: string;
  quantity: string;
  /** The draft's own execution day (YYYY-MM-DD). */
  executedAt: string;
  /** Source of the already-committed transaction it matched (`csv` / `screenshot` / `pytr`). */
  matchedSource: string | null;
  /** Execution day of the committed match (YYYY-MM-DD). */
  matchedExecutedAt: string;
  /** Index of this draft in the submitted confirm-subset (for dropping it after enrich). */
  draftIndex: number;
  /**
   * The draft's stable identity (`externalId`). Preferred over `draftIndex` for resolving a
   * conflict: the index only lines up with the array the client submitted, the id is stable
   * across parse and confirm.
   */
  externalId?: string;
  /**
   * The match is an **unconfirmed** (pending) transaction row rather than a committed one.
   * A pending row is invisible to every derivation, so it needs an explicit decision — the
   * blanket "import anyway" does not clear it.
   */
  pending?: boolean;
  /** Id of the already-committed transaction — used to target the enrich route. */
  matchedTransactionId: string;
}

/** Verdict that a confirm contains cross-source economic duplicates (#217). */
export interface DuplicateConflict {
  count: number;
  duplicates: DuplicateMatch[];
}
