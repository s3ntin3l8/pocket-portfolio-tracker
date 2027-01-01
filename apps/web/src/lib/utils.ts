import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import type { Anomaly, PortfolioAnomalyRef } from "@portfolio/api-client";

/**
 * Named type/radius steps from `globals.css` `@theme` — twMerge must know them, otherwise
 * `text-micro` is parsed as a colour and silently de-duplicates against `text-text-2` etc.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["micro", "body-sm", "body", "heading", "display", "hero"],
      radius: ["xs", "cell", "tile", "strip", "box", "pill"],
      tracking: ["label"],
      spacing: ["hit"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Locale-aware money formatting (tabular figures: Jost with tabular numerals). */
export function formatMoney(
  amount: number | string,
  currency = "IDR",
  locale = "en",
  opts: Intl.NumberFormatOptions = {},
) {
  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "IDR" ? 0 : 2,
    ...opts,
  });
  // Intl accepts decimal strings directly, preserving precision before currency rounding.
  const format = formatter.format as (value: number | string) => string;
  return format(amount);
}

/**
 * {@link formatMoney}, but a whole amount drops its ".00" ("€1,000", while "€13.33" keeps its
 * cents). For screens built from mostly-round figures (the tax page's allowance cap, FSA slices)
 * where a trailing ".00" only costs width — on a phone three tiles share one row. Use it for the
 * summary figures (tiles, sentences) on such a screen so one amount never shows at two
 * precisions there; keep {@link formatMoney} inside numeric table columns, where mixed
 * precision would break the column's alignment. "Whole" is judged at cent precision, so a
 * float like 199.99999999999997 (a Decimal→Number round trip) still counts as €200.
 */
export function formatMoneyWhole(amount: number, currency = "IDR", locale = "en") {
  return formatMoney(
    amount,
    currency,
    locale,
    Number.isInteger(Math.round(amount * 100) / 100)
      ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
      : {},
  );
}

/**
 * The ONE formatter for a scope's headline net-worth figure (hero, Holdings rail, sidebar).
 * Takes the API's Decimal string and always renders full precision for the currency, so no
 * surface can round differently from another ("€39,045.00" vs "€39,044.83", audit G2).
 */
export function formatNetWorth(netWorth: string | number, currency = "IDR", locale = "en") {
  return formatMoney(Number(netWorth), currency, locale);
}

/**
 * Money formatter that abbreviates large values with locale-aware compact notation
 * ("€1.25M", "Rp 1,25 jt") so they fit tight spots like the forecast scenario chips,
 * while values below `threshold` stay fully precise. Default threshold: 1,000,000.
 */
export function formatMoneyCompact(
  amount: number,
  currency = "IDR",
  locale = "en",
  threshold = 1_000_000,
) {
  if (Math.abs(amount) >= threshold) {
    return formatMoney(amount, currency, locale, {
      notation: "compact",
      maximumFractionDigits: 2,
    });
  }
  return formatMoney(amount, currency, locale);
}

/** A loosely-typed next-intl translator scoped to the `Anomalies` namespace. The dynamic
 *  `codes.<code>` key can't be statically verified, so callers pass `ta` cast to this shape. */
const RECONCILIATION_CODES = new Set([
  "reconciliation_gap",
  "reconciliation_drift",
  "reconciliation_gap_drift",
  "position_gap",
]);

/**
 * Display values for the broker-reconciliation messages. The API hands these over as raw
 * decimal strings (a derived cash figure can carry a dozen digits), so cash amounts render
 * as money in their currency and position quantities as plain numbers (up to 6 dp, trailing
 * zeros trimmed). A position gap names the instrument when the API resolved it, else the ISIN.
 */
function reconciliationValues(
  code: string,
  meta: Record<string, unknown>,
  locale: string,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(meta)) values[key] = String(value);
  const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
  if (code === "position_gap") {
    const qty = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
    for (const key of ["reported", "derived", "diff"]) {
      const n = num(meta[key]);
      if (n != null) values[key] = qty.format(n);
    }
    const isin = String(meta.isin ?? "");
    values.instrument = meta.symbol ? `${String(meta.symbol)} · ${isin}` : isin || "—";
    return values;
  }
  const currency = String(meta.currency ?? "");
  // The messages state the difference, so derive it when a stored meta lacks it.
  const reported = num(meta.reported);
  const derived = num(meta.derived);
  const fields: Record<string, unknown> = {
    ...meta,
    diff: meta.diff ?? (reported != null && derived != null ? reported - derived : undefined),
  };
  for (const key of ["reported", "derived", "diff", "driftSincePrev"]) {
    const n = num(fields[key]);
    if (n == null) continue;
    try {
      // The messages say "off" / "new", so the difference is shown as a size, not signed.
      values[key] = formatMoney(
        key === "diff" || key === "driftSincePrev" ? Math.abs(n) : n,
        currency,
        locale,
      );
    } catch {
      // Intl throws on an empty/invalid currency code: keep the raw string rather than
      // breaking the label (and with it every banner on the surface).
    }
  }
  return values;
}

/**
 * The `Anomalies` translator, narrowed to what `anomalyLabel` needs. `has` is next-intl's
 * "does this key exist" check — optional, so a plain function (a test double, a caller
 * outside the web tier) still satisfies the type.
 */
export type AnomalyTranslator = ((key: string, values?: Record<string, string>) => string) & {
  has?: (key: string) => boolean;
};

/**
 * The localized message for an anomaly code. The code is dynamic, so next-intl can't verify
 * it at build time — and an unknown code (the API can grow one) would render the key path.
 * A code that isn't in the catalogue falls back to `codes.unknown`.
 */
function anomalyCodeLabel(
  ta: AnomalyTranslator,
  code: string,
  values?: Record<string, string>,
): string {
  const key = `codes.${code}`;
  if (ta.has && !ta.has(key)) return ta("codes.unknown");
  return ta(key, values);
}

/**
 * Localized label/tooltip for a transaction-scoped anomaly. For `negative_cash` it folds the
 * formatted cash balance (and its currency) into the message; `reconciliation_gap`,
 * `reconciliation_drift` and `position_gap` interpolate their raw `meta` fields (currency/isin,
 * reported, derived, …) as-is — every other code uses the bare localized string. Shared by the
 * transactions table tooltip and the detail sheet.
 */
export function anomalyLabel(
  anomaly: { code: string; meta?: Record<string, unknown> | null },
  ta: AnomalyTranslator,
  locale: string,
): string {
  if (anomaly.code === "negative_cash" && anomaly.meta) {
    const currency = String(anomaly.meta.currency ?? "");
    return anomalyCodeLabel(ta, anomaly.code, {
      currency,
      balance: formatMoney(Number(anomaly.meta.balance), currency, locale),
    });
  }
  if (anomaly.meta && RECONCILIATION_CODES.has(anomaly.code)) {
    return anomalyCodeLabel(
      ta,
      anomaly.code,
      reconciliationValues(anomaly.code, anomaly.meta, locale),
    );
  }
  if (anomaly.meta) {
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries(anomaly.meta)) {
      values[key] = String(value);
    }
    return anomalyCodeLabel(ta, anomaly.code, values);
  }
  return anomalyCodeLabel(ta, anomaly.code);
}

/**
 * Whether an anomaly attaches to a visible transaction row. This is the ONE partition that
 * must agree everywhere an anomaly count or filter is shown: a `transactionId`-bearing
 * anomaly (missing_transfer_basis, oversell, negative_cash, …) can become a flagged row and
 * be found via "Show flagged only"; a portfolio-scoped one (reconciliation_gap,
 * reconciliation_drift, position_gap) never can — it has nowhere to attach — and must be
 * rendered as its own standalone banner instead. Deliberately keyed on `transactionId`
 * rather than a hardcoded code list: a `negative_cash` whose transactionId happens to be
 * undefined (no matching cash-flow row that day) is just as unfindable as a row and must
 * fall into the same "banner" bucket, or it's counted nowhere and shown nowhere.
 */
export function isRowAnomaly(a: { transactionId?: string }): boolean {
  return Boolean(a.transactionId);
}

/**
 * The headline "N data warnings/errors found" count — and ONLY this count, everywhere it's
 * shown — so it always equals what "Show flagged only" can actually surface. Dedupes to one
 * anomaly per transaction (worst severity wins), matching the row-lookup map every caller
 * already builds for its own flagged-row filter.
 */
export function rowAnomalyCounts(anomalies: Anomaly[]): { errors: number; warnings: number } {
  const byTxId = new Map<string, Anomaly>();
  for (const a of anomalies) {
    if (!isRowAnomaly(a)) continue;
    const id = a.transactionId as string;
    const existing = byTxId.get(id);
    if (!existing || (existing.severity === "warning" && a.severity === "error")) {
      byTxId.set(id, a);
    }
  }
  let errors = 0;
  let warnings = 0;
  for (const a of byTxId.values()) {
    if (a.severity === "error") errors++;
    else warnings++;
  }
  return { errors, warnings };
}

/** Broker reconciliation gaps — the only anomalies a bundled banner titles as "reconciliation". */
export function isReconciliationAnomaly(code: string): boolean {
  return RECONCILIATION_CODES.has(code);
}

/**
 * Anomalies with nowhere to attach as a row — always render these as their own standalone
 * banner (e.g. ReconciliationBanner), never fold them into the row-count headline.
 */
export function bannerAnomalies<T extends { transactionId?: string; code?: string }>(
  anomalies: T[],
): T[] {
  // Unmapped broker events are a data-mapping problem the user cannot act on: they belong
  // to the admin (Jobs page + badge), never to a user-facing banner.
  return anomalies.filter((a) => !isRowAnomaly(a) && a.code !== "unmapped_broker_events");
}

/**
 * Money with an explicit leading "+" for non-negatives (negatives already carry "−"),
 * mirroring the signed style of formatPercent. Zero is rendered as "+0".
 */
export function formatSignedMoney(
  amount: number,
  currency = "IDR",
  locale = "en",
  opts: Intl.NumberFormatOptions = {},
) {
  return `${amount >= 0 ? "+" : ""}${formatMoney(amount, currency, locale, opts)}`;
}

/**
 * Locale-formatted quantity. Reference (`Pocket Prototype.dc.html`) renders bare numbers
 * for "shares"/"units" with no suffix, and only "grams" gets a short unit ("8 g") — not
 * the generic "shares"/"units" schema word appended to every row.
 */
export function formatQuantity(quantity: number, unit: string | null | undefined, locale = "en") {
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(quantity);
  return unit === "grams" ? `${n} g` : n;
}

export function formatPercent(value: number, locale = "en") {
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: "exceptZero",
  }).format(value);
}

/**
 * Locale-formatted percentage of a magnitude that has no direction — a rate, a share or a
 * dispersion (win rate, tracking error). Unlike {@link formatPercent} it never prints a
 * "+": a standard deviation of +11.28% reads as a gain.
 */
export function formatPercentUnsigned(value: number, locale = "en") {
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * Locale-formatted percentage from a value already expressed in percent points
 * (`12.5` -> "12.5%" / "12,5 %"). Use instead of `x.toFixed(1) + "%"`, which hard-codes
 * the decimal separator and the sign/space convention.
 *
 * `unit` overrides the percent sign for a magnitude measured in another unit: a drift is
 * measured in percentage POINTS ("pp"), not in percent of a whole, so it renders as
 * "+1.5 pp" through the SAME helper instead of a second, hand-rolled formatter.
 */
export function formatPercentPoints(pct: number, locale = "en", digits = 1, unit = "%") {
  if (unit !== "%") {
    return `${new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      signDisplay: "exceptZero",
    }).format(pct)} ${unit}`;
  }
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(pct / 100);
}

/**
 * Locale-formatted calendar date from a date-only string ("2024-03-01" -> "1 Mar 2024").
 * Pinned to UTC so a date-only value never shifts a day in a negative-offset timezone.
 * An unparseable value is returned unchanged rather than crashing the surface.
 */
export function formatDate(date: string, locale = "en"): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(d);
}

/**
 * Locale-formatted month from a "YYYY-MM" string ("2024-03" -> "Mar 2024"). Pinned to UTC
 * like {@link formatDate}.
 */
export function formatMonth(month: string, locale = "en"): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return month;
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

/**
 * Locale-formatted date of an ISO instant ("2024-03-01T10:00:00Z"). An instant, so it
 * renders in the reader's own timezone — unlike the calendar dates above.
 */
export function formatDateTime(instant: string, locale = "en", timeZone?: string): string {
  const d = new Date(instant);
  if (Number.isNaN(d.getTime())) return instant;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(d);
}

/** Locale-formatted plain number with a fixed number of decimals (percentage-point gaps, …). */
export function formatFixed(value: number, locale = "en", digits = 1) {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/**
 * Human-readable byte size with a locale-formatted number ("1.5 KB" / "1,5 KB"). The
 * unit symbols (B/KB/MB/GB) are language-neutral, so only the number needs the locale.
 */
export function formatBytes(bytes: number, locale = "en"): string {
  const fmt = (n: number, digits: number) =>
    new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
  if (bytes < 1024) return `${fmt(bytes, 0)} B`;
  if (bytes < 1024 * 1024) return `${fmt(bytes / 1024, 1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${fmt(bytes / (1024 * 1024), 1)} MB`;
  return `${fmt(bytes / (1024 * 1024 * 1024), 2)} GB`;
}

/** Locale-formatted plain ratio (PE, beta, …) — unsigned, 1-2 decimals. */
export function formatRatio(value: number, locale = "en") {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(value);
}

export interface ReconciliationItem {
  key: string;
  code: string;
  title: string;
  detail: string;
  tag: string;
  dismissLabel: string;
  /** What a dismissal of this row records: the gap, plus a drift folded into it. */
  refs: (PortfolioAnomalyRef & { portfolioId: string })[];
  /** The user dismissed this figure earlier. */
  dismissed: boolean;
  /** Where to go to look at / fix the gap — omitted when the target isn't known. */
  action?: { href: string; label: string };
}

/**
 * One standalone broker-reconciliation banner (cash or position gap), fully resolved so it
 * can be rendered from a server or client component. A position gap says so (not "Cash
 * doesn't reconcile") and links to the instrument when the API resolved it; a cash gap links
 * to the portfolio's settings, where the broker connection lives. `fallbackPortfolioId`
 * covers single-portfolio callers for anomalies without a `portfolioId` in their meta.
 */
export function reconciliationItem(
  a: BannerAnomaly,
  ta: AnomalyTranslator,
  locale: string,
  fallbackPortfolioId?: string,
  /** The same subject's `reconciliation_drift`, folded into this gap's row. */
  drift?: BannerAnomaly,
): ReconciliationItem {
  const merged = a.code === "reconciliation_gap" && drift != null;
  const item = buildReconciliationItem(
    merged
      ? {
          code: "reconciliation_gap_drift",
          meta: { ...(a.meta ?? {}), driftSincePrev: drift?.meta?.driftSincePrev },
        }
      : a,
    ta,
    locale,
    fallbackPortfolioId,
  );
  const refs = (merged ? [a, drift] : [a]).flatMap((x) => {
    const portfolioId =
      typeof x.meta?.portfolioId === "string" ? x.meta.portfolioId : fallbackPortfolioId;
    return x.fingerprint && portfolioId
      ? [{ portfolioId, code: x.code as Anomaly["code"], fingerprint: x.fingerprint }]
      : [];
  });
  return { ...item, refs, dismissed: a.dismissed === true };
}

/** The parts of an anomaly a banner row is built from. */
export interface BannerAnomaly {
  code: string;
  meta?: Record<string, unknown> | null;
  fingerprint?: string;
  dismissed?: boolean;
}

/**
 * The standalone reconciliation rows for a list of banner anomalies, one per (portfolio, broker,
 * currency) for cash: a `reconciliation_gap` and a `reconciliation_drift` of the same subject
 * are two facts about one balance and read as one warning. A drift without a gap, or a gap
 * without a drift, keeps its own wording. A dismissed and a shown anomaly are never folded
 * together. The anomalies themselves are untouched.
 */
export function reconciliationItems(
  anomalies: BannerAnomaly[],
  ta: AnomalyTranslator,
  locale: string,
  fallbackPortfolioId?: string,
): ReconciliationItem[] {
  const subject = (a: BannerAnomaly) => {
    const m = a.meta ?? {};
    return [
      typeof m.portfolioId === "string" ? m.portfolioId : (fallbackPortfolioId ?? ""),
      typeof m.broker === "string" ? m.broker : "",
      String(m.currency ?? ""),
      a.dismissed ? "dismissed" : "",
    ].join(":");
  };
  const gapSubjects = new Set(
    anomalies.filter((a) => a.code === "reconciliation_gap").map(subject),
  );
  const driftBySubject = new Map<string, BannerAnomaly>();
  for (const a of anomalies) {
    if (a.code === "reconciliation_drift" && gapSubjects.has(subject(a))) {
      driftBySubject.set(subject(a), a);
    }
  }
  const out: ReconciliationItem[] = [];
  for (const a of anomalies) {
    if (a.code === "reconciliation_drift" && driftBySubject.has(subject(a))) continue;
    out.push(
      reconciliationItem(a, ta, locale, fallbackPortfolioId, driftBySubject.get(subject(a))),
    );
  }
  return out;
}

function buildReconciliationItem(
  a: { code: string; meta?: Record<string, unknown> | null },
  ta: AnomalyTranslator,
  locale: string,
  fallbackPortfolioId?: string,
): Omit<ReconciliationItem, "refs" | "dismissed"> {
  const meta = a.meta ?? {};
  const isPosition = a.code === "position_gap";
  const portfolioId = typeof meta.portfolioId === "string" ? meta.portfolioId : fallbackPortfolioId;
  // Same code+subject can occur once per portfolio (aggregate view) and once per broker.
  const key = [
    a.code,
    meta.currency ?? meta.isin ?? meta.eventType ?? "",
    portfolioId ?? "",
    ...(typeof meta.broker === "string" ? [meta.broker] : []),
  ].join(":");
  let action: ReconciliationItem["action"];
  if (isPosition && typeof meta.instrumentId === "string") {
    action = { href: `/instruments/${meta.instrumentId}`, label: ta("viewHolding") };
  } else if (!isPosition && portfolioId) {
    action = { href: `/accounts/depot/${portfolioId}#connection`, label: ta("openConnection") };
  }
  return {
    key,
    code: a.code,
    title: ta(isPosition ? "reconciliationPositionTitle" : "reconciliationTitle"),
    detail: anomalyLabel(a, ta, locale),
    tag: ta("portfolioTag"),
    // The dismissal is stored against the figure, so the row returns when the gap changes.
    dismissLabel: ta("dismissUntilChange"),
    action,
  };
}
