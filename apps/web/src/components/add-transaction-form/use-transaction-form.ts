"use client";

import { haptics } from "@/lib/haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type {
  ApiClient,
  GoldSource,
  LoanOption,
  Instrument,
  InstrumentSearchResult,
  BondCouponRateSchedule,
  TxSource,
} from "@portfolio/api-client";
import { apiErrorCode, apiErrorIssues } from "@portfolio/api-client";
import { isTradeType, isShareReceiptType, isTransferType } from "@portfolio/core";
import { nonNegativeDecimal } from "@portfolio/schema";
import { clearFieldError, clearFieldErrors, publishFieldErrors } from "@/components/ui/form-field";
import { localToday } from "@/lib/date";
import { stripTrailingDot } from "@/lib/number-format";
import {
  INCOME_TYPES,
  CASH_TYPES,
  ASSET_CLASSES,
  type SelectableType,
  type TxType,
  marketForAssetClass,
  clampAssetClass,
  unitForClass,
  goldSymbolFromLabel,
  couponRatePercentToFraction,
} from "./constants";
import {
  EMPTY_RATE_SCHEDULE_DRAFT,
  checkRateScheduleDraft,
  type RateScheduleDraft,
} from "@/lib/bond-rate";
import { toDecimal, workedOutPrice, workedOutTotal } from "./totals";

export type { SelectableType, TxType };

export type AddTransactionClient = Pick<
  ApiClient,
  | "searchInstruments"
  | "lookupInstruments"
  | "createInstrument"
  | "createTransaction"
  | "updateTransaction"
  | "getGoldSources"
  | "listLoans"
> &
  // The context around the form (what the depot holds, the last price, the rate into the
  // display currency, what every depot holds for the search). Optional: without them the form
  // still works, the context just stays quiet.
  Partial<Pick<ApiClient, "getSummary" | "getQuote" | "getFxRate" | "getHoldingsIndex">>;

/** What a successful submit asked for: close, or keep the form open for the next one. */
/** `transactionId`: the transaction just written (or, when editing, the one updated). */
export type SubmitOutcome = { another: boolean; transactionId?: string };

export interface AddTransactionInitial {
  type: string;
  instrumentId: string | null;
  instrument: {
    symbol: string;
    name: string;
    assetClass: string;
    unit: string;
  } | null;
  quantity: string;
  price: string;
  fees: string;
  tax?: string | null;
  fxRate?: string | null;
  perShare?: string | null;
  shares?: string | null;
  nativeCurrency?: string | null;
  grossNative?: string | null;
  description?: string | null;
  tags?: string[] | null;
  currency: string;
  executedAt: string;
  sources?: import("@portfolio/api-client").SourceSummary[];
  hasFullTaxDetail?: boolean;
  kind?: string | null;
  source?: TxSource | null;
  externalId?: string | null;
  /** The cicilan loan / schedule installment a `loan_repayment` is linked to. */
  loanId?: string | null;
  installmentN?: number | null;
  /** Attested reinvestment of a dividend. Absent is not attested. */
  idReinvested?: boolean;
}

/** An installment/payoff booked by the schedule itself — its link to the loan is fixed. */
const AUTO_BOOKED_LEG = /^loan:[^:]+:(inst:\d+|payoff)$/;

/** Read-time estimates and legacy metadata can fall outside today's write bounds. */
function incomeFieldForWrite(value: string, original?: string | null): string | null | undefined {
  if (!value) return null;
  if (value === original && !nonNegativeDecimal.safeParse(value).success) return undefined;
  return value;
}

/**
 * The `executedAt` to send for the chosen `date` (`YYYY-MM-DD` from the date field).
 *
 * Editing keeps the stored instant's UTC time of day: the date field only carries the day,
 * so sending `new Date(date)` would flatten a broker-synced row's real time to midnight UTC,
 * changing its order against same-day events in the holdings fold and the trade log. An
 * unchanged day sends the original instant itself; a moved day keeps the original UTC clock
 * time (not the local one, so no day shift for users east or west of UTC). A new transaction
 * still sends midnight UTC of the chosen day.
 */
function submittedExecutedAt(date: string, isEdit: boolean, original?: string): Date {
  if (!isEdit || !original) return new Date(date);
  if (date === original.slice(0, 10)) return new Date(original);
  const instant = new Date(date);
  const previous = new Date(original);
  instant.setUTCHours(
    previous.getUTCHours(),
    previous.getUTCMinutes(),
    previous.getUTCSeconds(),
    previous.getUTCMilliseconds(),
  );
  return instant;
}

/**
 * The form's fields: the API's input field name, the ids of the controls that carry the
 * value, and which of them is on screen right now.
 *
 * ONE table for both consumers — the setter that drops a published message and the
 * mapping that publishes it. They drifted apart once: the tax rate is rendered twice
 * (inline for an income, in the extras panel for a sale), and a message published onto
 * the copy that was not on screen reached nobody at all.
 */
type FieldControls = {
  /** The API's input field name (see `transactionInputSchema`). */
  api: string;
  /** Every control id of the field — the setter drops the message on all of them. */
  ids: readonly string[];
  /**
   * The control a message for this field belongs to: the one that is on screen.
   * `null` when the form has no visible control for the field — the message then falls
   * back to the generic banner instead of disappearing.
   */
  visible: (shown: ShownControls) => string | null;
};

/** The controls the form shows right now — what a field's visibility depends on. */
type ShownControls = {
  instrument: boolean;
  quantity: boolean;
  fees: boolean;
  tax: boolean;
  inlineTax: boolean;
};

const FIELD_CONTROLS: Record<string, FieldControls> = {
  instrument: {
    api: "instrumentId",
    ids: ["tx-instrument"],
    visible: (shown) => (shown.instrument ? "tx-instrument" : null),
  },
  kind: { api: "kind", ids: ["tx-sub-type"], visible: () => "tx-sub-type" },
  currency: { api: "currency", ids: ["tx-currency"], visible: () => "tx-currency" },
  date: { api: "executedAt", ids: ["tx-date"], visible: () => "tx-date" },
  quantity: {
    api: "quantity",
    ids: ["tx-qty"],
    visible: (shown) => (shown.quantity ? "tx-qty" : null),
  },
  price: { api: "price", ids: ["tx-price"], visible: () => "tx-price" },
  fees: { api: "fees", ids: ["tx-fees"], visible: (shown) => (shown.fees ? "tx-fees" : null) },
  tax: {
    api: "tax",
    ids: ["tx-tax"],
    // A type that withholds no tax (a deposit) has no tax field — and a message for a control
    // that does not exist would reach nobody while the banner is suppressed.
    visible: (shown) => (shown.inlineTax || shown.tax ? "tx-tax" : null),
  },
  fxRate: { api: "fxRate", ids: ["tx-fx-rate"], visible: () => "tx-fx-rate" },
  shares: { api: "shares", ids: ["tx-shares"], visible: () => "tx-shares" },
  perShare: { api: "perShare", ids: ["tx-per-share"], visible: () => "tx-per-share" },
  nativeCurrency: {
    api: "nativeCurrency",
    ids: ["tx-native-currency"],
    visible: () => "tx-native-currency",
  },
  grossNative: {
    api: "grossNative",
    ids: ["tx-gross-native"],
    visible: () => "tx-gross-native",
  },
  description: { api: "description", ids: ["tx-notes"], visible: () => "tx-notes" },
  tags: { api: "tags", ids: ["tx-tags"], visible: () => "tx-tags" },
  loanId: { api: "loanId", ids: ["tx-loan"], visible: () => "tx-loan" },
  installmentN: { api: "installmentN", ids: ["tx-installment"], visible: () => "tx-installment" },
};

/** The API's input field name → the field's control mapping. */
const CONTROL_BY_API_FIELD = new Map(
  Object.entries(FIELD_CONTROLS).map(([, field]) => [field.api, field]),
);

export function useTransactionForm({
  client,
  portfolioId,
  initial,
  initialQuery,
  transactionId,
  onSuccess,
}: {
  client: AddTransactionClient;
  portfolioId: string;
  initial?: AddTransactionInitial;
  /** Prefill the instrument search (a draft whose instrument is not a saved one yet). */
  initialQuery?: string;
  transactionId?: string;
  onSuccess?: (outcome: SubmitOutcome) => void | Promise<void>;
}) {
  const t = useTranslations("Manage.tx");
  const tt = useTranslations("TxType");
  const tc = useTranslations("AssetClass");
  // The floating-rate schedule strings live in their own namespace so the create form
  // and the admin instrument-edit dialog share one set of labels.
  const tb = useTranslations("BondTerms");
  const tv = useTranslations("ByHand.invalid");

  const isEdit = Boolean(transactionId);
  // A legacy share-receipt type (bonus/split/rights, no longer creatable here, see
  // `SHARE_RECEIPT_TYPES`) can still be edited: the type row then shows it as the selected
  // "More" pill, and the amount fields render for it (`showQuantity` etc.).
  const [type, setTypeState] = useState<TxType>(() => (initial?.type as TxType) ?? "buy");
  const [kind, setKind] = useState(() => initial?.kind ?? "");
  // Linking a manual loan repayment to a cicilan loan (and optionally one installment). The
  // list belongs to the depot it was loaded for: switching the depot in the form loads its own.
  const [loanState, setLoanState] = useState<{ portfolioId: string; loans: LoanOption[] } | null>(
    null,
  );
  const loans = loanState?.portfolioId === portfolioId ? loanState.loans : null;
  const [loanId, setLoanIdState] = useState(() => initial?.loanId ?? "");
  const [installmentN, setInstallmentN] = useState<number | null>(
    () => initial?.installmentN ?? null,
  );
  const [currency, setCurrency] = useState(() => initial?.currency ?? "IDR");
  // A new transaction starts on today; an edit or a prefill keeps its own date.
  const [date, setDate] = useState(() => initial?.executedAt?.slice(0, 10) || localToday());
  // Quantity × price = total: the one the user did not type is worked out. `total` only holds
  // what was typed into the total field; while the price is the typed one (`source: "price"`),
  // the total shown is quantity × price. One state, so each setter works from the latest
  // values with a stable identity.
  const [amounts, setAmounts] = useState(() => ({
    quantity: initial?.quantity ?? "",
    price: initial?.price ?? "",
    total: "",
    source: "price" as "price" | "total",
  }));
  const { quantity, price, total, source: priceSource } = amounts;
  const [fees, setFees] = useState(() => initial?.fees ?? "");
  const [tax, setTax] = useState(() => initial?.tax ?? "");
  const [fxRate, setFxRate] = useState(() => initial?.fxRate ?? "");
  const [shares, setShares] = useState(() => initial?.shares ?? "");
  const [perShare, setPerShare] = useState(() => initial?.perShare ?? "");
  const [nativeCurrency, setNativeCurrency] = useState(() => initial?.nativeCurrency ?? "");
  const [grossNative, setGrossNative] = useState(() => initial?.grossNative ?? "");
  const [description, setDescription] = useState(() => initial?.description ?? "");
  const [tags, setTags] = useState(() => initial?.tags?.join(", ") ?? "");
  const [idReinvested, setIdReinvested] = useState(() => initial?.idReinvested ?? false);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Instrument[]>([]);
  const [discovered, setDiscovered] = useState<InstrumentSearchResult[]>([]);
  const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Clear the pending lookup when the form goes away: a debounce that outlives the
  // component fires into a torn-down environment and updates state on a component that
  // is gone (see `useTimeout` for the same guard in hook form).
  //
  // The flag covers the other half: a lookup that is already in flight resolves after
  // the form is gone, and its continuation would update state on a component that is
  // no longer there.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (lookupTimer.current) clearTimeout(lookupTimer.current);
      lookupTimer.current = null;
    };
  }, []);
  const [selected, setSelected] = useState<Instrument | null>(() =>
    initial?.instrument && initial.instrumentId
      ? {
          id: initial.instrumentId,
          isin: null,
          wkn: null,
          symbol: initial.instrument.symbol,
          market: marketForAssetClass(initial.instrument.assetClass),
          assetClass: initial.instrument.assetClass,
          unit: initial.instrument.unit,
          currency: initial.currency,
          name: initial.instrument.name,
        }
      : null,
  );
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [assetClass, setAssetClass] = useState<(typeof ASSET_CLASSES)[number]>("equity");
  const [unit, setUnit] = useState<"shares" | "grams" | "units">("shares");
  const [isin, setIsin] = useState<string | null>(null);
  const [wkn, setWkn] = useState<string | null>(null);
  const [discoveredMarket, setDiscoveredMarket] = useState<string | null>(null);

  const [goldSourceList, setGoldSourceList] = useState<GoldSource[]>([]);
  const [goldMarket, setGoldMarket] = useState("");

  // Bond terms, custom-instrument path only. `couponRatePercent` is percent-in
  // ("6.35") — resolveInstrumentId divides by 100 before sending `couponRate` (a
  // fraction, matching the stored/rendered convention elsewhere in the app).
  const [faceValue, setFaceValue] = useState("");
  const [couponRatePercent, setCouponRatePercent] = useState("");
  const [couponSchedule, setCouponSchedule] = useState("monthly");
  const [maturityDate, setMaturityDate] = useState("");
  // Floating-rate bonds (Indonesian retail SBR/ST): the coupon rate RESETS every few
  // months while the payments stay monthly. The rate schedule is a separate axis from
  // `couponSchedule` and replaces the flat `couponRate` when it is filled in.
  const [floatingRate, setFloatingRate] = useState(false);
  const [rateSchedule, setRateSchedule] = useState<RateScheduleDraft>({
    ...EMPTY_RATE_SCHEDULE_DRAFT,
    periods: [],
  });

  // "Can't find it? Add a custom instrument" collapsible (instrument-field.tsx) — closed
  // by default, per the v2 design; opened automatically when editing an existing
  // transaction whose instrument was never resolved to a saved/discovered match.
  // A draft whose instrument is unknown searches for it instead (`initialQuery`).
  const [customOpen, setCustomOpen] = useState(() =>
    Boolean(!initial?.instrumentId && initial && !initialQuery),
  );
  const [advancedOpen, setAdvancedOpen] = useState(
    () =>
      Boolean(initial?.fxRate) ||
      Boolean(initial?.kind) ||
      Boolean(initial?.shares) ||
      Boolean(initial?.perShare) ||
      Boolean(initial?.nativeCurrency) ||
      Boolean(initial?.grossNative),
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The published field messages belong to this form instance — drop them when it goes.
  useEffect(() => () => clearFieldErrors(), []);

  /**
   * The field setters the form exposes. Each one also drops the validation message
   * published for that field: the user is on it, and a stale "invalid" message under a
   * corrected value is worse than no message at all.
   *
   * They are built ONCE: the raw `useState` setters are stable and the id lists are
   * module constants, so the wrappers keep their identity between renders — a child
   * effect keyed on one of them does not re-run on every render.
   */
  const fieldSetters = useMemo(() => {
    const wrap = (ids: readonly string[], set: (value: string) => void) => (value: string) => {
      set(value);
      for (const id of ids) clearFieldError(id);
    };
    return {
      setKind: wrap(FIELD_CONTROLS.kind.ids, setKind),
      setCurrency: wrap(FIELD_CONTROLS.currency.ids, setCurrency),
      setDate: wrap(FIELD_CONTROLS.date.ids, setDate),
      setFees: wrap(FIELD_CONTROLS.fees.ids, setFees),
      setTax: wrap(FIELD_CONTROLS.tax.ids, setTax),
      setFxRate: wrap(FIELD_CONTROLS.fxRate.ids, setFxRate),
      setShares: wrap(FIELD_CONTROLS.shares.ids, setShares),
      setPerShare: wrap(FIELD_CONTROLS.perShare.ids, setPerShare),
      setNativeCurrency: wrap(FIELD_CONTROLS.nativeCurrency.ids, setNativeCurrency),
      setGrossNative: wrap(FIELD_CONTROLS.grossNative.ids, setGrossNative),
      setDescription: wrap(FIELD_CONTROLS.description.ids, setDescription),
      setTags: wrap(FIELD_CONTROLS.tags.ids, setTags),
    };
  }, [
    setKind,
    setCurrency,
    setDate,
    setFees,
    setTax,
    setFxRate,
    setShares,
    setPerShare,
    setNativeCurrency,
    setGrossNative,
    setDescription,
    setTags,
  ]);

  const isTrade = isTradeType(type);
  const isShareReceipt = isShareReceiptType(type);
  const isTransfer = isTransferType(type);
  const isIncome = (INCOME_TYPES as readonly string[]).includes(type);
  const isCash =
    (CASH_TYPES as readonly string[]).includes(type) ||
    type === "loan_drawdown" ||
    type === "loan_repayment";

  const hasInstrument = !isCash;
  const showQuantity = isTrade || isShareReceipt || isTransfer;
  // A loan repayment carries its financing margin (sewa modal) in `fees`.
  const isLoanRepayment = type === "loan_repayment";
  const showFees = isTrade || isLoanRepayment;
  // Add: only a sale or an income event ever withholds tax — a buy never does (v2 design,
  // Add Transaction v2.dc.html: `showTax = type === "sell" || isIncome`). Edit differs —
  // its mock (Edit Transaction v2.dc.html) uses `showTax = isAcq || isIncome`, i.e. a buy
  // being *edited* can also carry a tax value (e.g. correcting an import), so the field
  // shows for any trade, not just a sale.
  const showTax = isEdit ? isTrade || isIncome : type === "sell" || isIncome;
  const isGold = hasInstrument && (selected ? selected.assetClass : assetClass) === "gold";

  // Income tax sits beside the net payment; a trade's fees (and a sale's tax) sit in their own
  // row under quantity × price.
  const showInlineTax = isIncome;
  const feesLabelKey = isLoanRepayment ? "loanMargin" : "fees";

  const openLoans = (loans ?? []).filter((l) => !l.closedAt);
  // "Loan repayment" is offered only when there is a loan to link it to (or the row being
  // edited already is one).
  const loanRepaymentAvailable = openLoans.length > 0 || type === "loan_repayment";
  const isLoanRepaymentType = type === "loan_repayment";
  const linkLocked = isEdit && AUTO_BOOKED_LEG.test(initial?.externalId ?? "");
  // The loans list decides whether the type tray offers "Loan repayment", so it loads with the
  // form, and again for every depot the form is switched to.
  useEffect(() => {
    if (loans !== null) return;
    let live = true;
    const pid = portfolioId;
    // (A thrown call counts as "no loans", like a failed one: the type row just offers none.)
    Promise.resolve()
      .then(() => client.listLoans(pid))
      .then((l) => live && setLoanState({ portfolioId: pid, loans: l }))
      .catch(() => live && setLoanState({ portfolioId: pid, loans: [] }));
    return () => {
      live = false;
    };
  }, [loans, client, portfolioId]);
  // A link to another depot's loan means nothing here: drop it when the depot changes.
  // (Adjusted while rendering, React's pattern for state that follows a prop.)
  const [linkedPortfolio, setLinkedPortfolio] = useState(portfolioId);
  if (linkedPortfolio !== portfolioId) {
    setLinkedPortfolio(portfolioId);
    if (!isEdit) {
      setLoanIdState("");
      setInstallmentN(null);
    }
  }
  // A loan-linked row can only belong to one loan, which also fixes its currency.
  const selectedLoan = (loans ?? []).find((l) => l.loanId === loanId) ?? null;
  function setLoanId(id: string) {
    setLoanIdState(id);
    setInstallmentN(null);
    clearFieldError("tx-loan");
    clearFieldError("tx-installment");
    const loan = (loans ?? []).find((l) => l.loanId === id);
    if (loan) setCurrency(loan.currency);
  }
  function selectInstallment(n: number | null) {
    setInstallmentN(n);
    clearFieldError("tx-installment");
    const row = selectedLoan?.installments.find((i) => i.n === n);
    // Prefill what the schedule says is due, but never overwrite what the user typed.
    if (row) {
      setAmounts((a) => (a.price ? a : { ...a, price: row.principal, source: "price" }));
      if (!fees) setFees(row.margin);
    }
  }

  function setType(next: TxType) {
    setTypeState(next);
    // The amount fields change with the type: a message for a field that left is stale.
    clearFieldErrors();
  }

  // Quantity × price = total. The field the user did not type is worked out (exact decimals,
  // see `workedOutPrice`), and the price that is submitted is always the per-unit one.
  const showTotalField = showQuantity;
  const totalShown = priceSource === "total" ? total : workedOutTotal(quantity, price);
  const priceWorkedOut = showTotalField && priceSource === "total" && price !== "";
  const totalWorkedOut = showTotalField && priceSource === "price" && totalShown !== "";
  const setQuantityField = useCallback((v: string) => {
    clearFieldError("tx-qty");
    setAmounts((a) => ({
      ...a,
      quantity: v,
      price: a.source === "total" ? workedOutPrice(a.total, v) : a.price,
    }));
  }, []);
  const setPriceField = useCallback((v: string) => {
    clearFieldError("tx-price");
    setAmounts((a) => ({ ...a, price: v, source: "price" }));
  }, []);
  const setTotalField = useCallback((v: string) => {
    clearFieldError("tx-price");
    setAmounts((a) => ({ ...a, total: v, source: "total", price: workedOutPrice(v, a.quantity) }));
  }, []);

  const priceLabel = isTransfer
    ? "transferBasis"
    : isGold && showQuantity
      ? "pricePerGram"
      : showQuantity
        ? "price"
        : (INCOME_TYPES as readonly string[]).includes(type)
          ? "netAmount"
          : "amount";
  const priceHint = isTransfer
    ? "transferBasisHint"
    : type === "adjustment"
      ? "adjustmentHint"
      : null;
  const priceRequired = !isShareReceipt && !isTransfer;

  // A draft whose instrument is not a saved one yet arrives with its symbol in the search.
  const searchedInitial = useRef(false);
  useEffect(() => {
    if (searchedInitial.current || !initialQuery || selected) return;
    searchedInitial.current = true;
    runSearch(initialQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  useEffect(() => {
    let active = true;
    void client
      .getGoldSources()
      .then((sources) => {
        if (!active) return;
        setGoldSourceList(sources);
        if (sources[0]) setGoldMarket((m) => m || sources[0].market);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [client]);

  function runSearch(q: string) {
    setQuery(q);
    setSelected(null);
    const trimmed = q.trim();
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    if (!trimmed) {
      setResults([]);
      setDiscovered([]);
      return;
    }
    void client
      .searchInstruments(trimmed)
      .then((r) => {
        if (mountedRef.current) setResults(r);
      })
      .catch(() => {
        if (mountedRef.current) setResults([]);
      });
    lookupTimer.current = setTimeout(() => {
      void client
        .lookupInstruments(trimmed)
        .then((r) => {
          if (mountedRef.current) setDiscovered(r);
        })
        .catch(() => {
          if (mountedRef.current) setDiscovered([]);
        });
    }, 300);
  }

  function prefillFrom(match: InstrumentSearchResult) {
    const ac = clampAssetClass(match.assetClass);
    setSymbol(match.symbol.toUpperCase());
    setName(match.name);
    setAssetClass(ac);
    setUnit(unitForClass(ac));
    setCurrency(match.currency);
    setIsin(match.isin ?? null);
    setWkn(match.wkn ?? null);
    setDiscoveredMarket(match.market || null);
    setQuery("");
    setResults([]);
    setDiscovered([]);
    // Deliberate deviation from the v2 design's own demo state machine (which leaves this
    // collapsed): the prefilled symbol/name/currency fields live behind it, so leaving it
    // closed would silently hide what was just auto-filled.
    setCustomOpen(true);
  }

  function handleSelectSaved(instrument: Instrument) {
    setSelected(instrument);
    setQuery("");
    setResults([]);
    setDiscovered([]);
    // The instrument trades in its own currency; the amount fields follow it, but only while
    // no amount is typed. A typed price (or an edit's stored one) keeps its currency, so a
    // pick never relabels 100 EUR as 100 USD.
    if (instrument.currency && !isEdit && !amounts.price && !amounts.total)
      setCurrency(instrument.currency);
    clearFieldError("tx-instrument");
  }

  // A floating-rate schedule is only ever SENT when a NEW instrument is created from the
  // custom panel. A picked, already-saved instrument keeps the schedule it was created
  // with, and a cash transaction carries none — so on those paths the draft is
  // irrelevant and must not block an ordinary trade. The guard below has to ask the
  // same question the payload does.
  const createsBondWithSchedule =
    hasInstrument && !selected && assetClass === "bond" && floatingRate;

  async function resolveInstrumentId(
    bondSchedule?: BondCouponRateSchedule,
  ): Promise<string | null> {
    if (!hasInstrument) return null;
    if (selected) return selected.id;
    if (assetClass === "gold") {
      const label = name.trim();
      const market = goldMarket || goldSourceList[0]?.market || "ANTAM";
      const sourceLabel = goldSourceList.find((s) => s.market === market)?.label;
      const created = await client.createInstrument({
        symbol: goldSymbolFromLabel(label),
        market,
        assetClass: "gold",
        unit: "grams",
        currency,
        name: label || sourceLabel || "Gold",
      });
      return created.id;
    }
    const created = await client.createInstrument({
      symbol: symbol.trim(),
      market: discoveredMarket ?? marketForAssetClass(assetClass),
      assetClass,
      unit,
      currency,
      name: name.trim() || symbol.trim(),
      isin: isin ?? undefined,
      wkn: wkn ?? undefined,
      ...(assetClass === "bond"
        ? {
            faceValue: stripTrailingDot(faceValue.trim()) || undefined,
            // A floating-rate bond carries its rate in the schedule, not in a single
            // `couponRate` — sending both would leave the flat rate as a stale fallback.
            // The same condition the submit-time guard uses decides this branch, so the
            // payload and the guard can never disagree.
            ...(createsBondWithSchedule
              ? { couponRateSchedule: bondSchedule }
              : {
                  couponRate: couponRatePercentToFraction(stripTrailingDot(couponRatePercent)),
                }),
            couponSchedule: couponSchedule as
              "monthly" | "quarterly" | "semiannual" | "annual" | undefined,
            maturityDate: maturityDate || undefined,
          }
        : {}),
    });
    return created.id;
  }

  /**
   * The API's input field names (see `transactionInputSchema`) → the ids of the form's
   * controls. `null` means the form has no visible control for that field, so its message
   * falls back to the generic banner instead of disappearing.
   */
  function fieldIdFor(apiField: string): string | null {
    const field = CONTROL_BY_API_FIELD.get(apiField);
    if (!field) return null;
    return field.visible({
      instrument: hasInstrument,
      quantity: showQuantity,
      fees: showFees,
      tax: showTax,
      inlineTax: showInlineTax,
    });
  }

  /** Open the disclosure that hides an offending field, so its message is visible. */
  function revealField(fieldId: string) {
    if (
      fieldId === "tx-fx-rate" ||
      fieldId === "tx-sub-type" ||
      fieldId === "tx-shares" ||
      fieldId === "tx-per-share" ||
      fieldId === "tx-native-currency" ||
      fieldId === "tx-gross-native"
    ) {
      setAdvancedOpen(true);
    }
  }

  /**
   * What the form can tell before asking the API: a message per field, in the order the fields
   * are on screen (the first one takes the focus). Published through the same channel as the
   * API's own field messages, so "N fields need a look" counts both.
   */
  function validate(): Record<string, string> {
    const messages: Record<string, string> = {};
    if (hasInstrument && !selected && assetClass !== "gold" && !symbol.trim())
      messages["tx-instrument"] = customOpen ? t("symbolRequired") : tv("instrument");
    if (isLoanRepaymentType && !isEdit && !loanId) messages["tx-loan"] = t("loanRequired");
    if (!date) messages["tx-date"] = tv("date");
    if (showQuantity) {
      const q = toDecimal(quantity);
      if (!q || q.lte(0)) messages["tx-qty"] = tv("quantity");
    }
    if (priceRequired && !toDecimal(price))
      messages["tx-price"] = showQuantity ? tv("price") : tv("amount");
    return messages;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const submitter = (e.nativeEvent as SubmitEvent | undefined)?.submitter as
      HTMLElement | null | undefined;
    const another = submitter?.dataset.another === "true";
    const invalid = validate();
    if (Object.keys(invalid).length > 0) {
      setError(null);
      publishFieldErrors(invalid);
      return;
    }
    // A floating-rate bond whose schedule is not filled in yet must not be created:
    // it would carry no rate at all and silently drop out of the income/tax forecast.
    // The editor already shows the reason inline; this is the submit-time guard. The
    // checked schedule is handed to `resolveInstrumentId` below, so the payload is
    // exactly the one the check produced.
    let bondSchedule: BondCouponRateSchedule | undefined;
    if (createsBondWithSchedule) {
      const check = checkRateScheduleDraft(rateSchedule);
      if (!check.ok) {
        // The issue code is a closed set, but a code added without a catalogue
        // entry would throw at runtime — so the lookup is guarded (R4-F7).
        setError(tb.has(`issue.${check.issue}`) ? tb(`issue.${check.issue}`) : tb("issue.generic"));
        return;
      }
      bondSchedule = check.schedule;
    }
    setBusy(true);
    setError(null);
    try {
      const instrumentId = await resolveInstrumentId(bondSchedule);
      const parsedTags = tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const payload = {
        type,
        instrumentId,
        quantity: showQuantity ? stripTrailingDot(quantity) || "0" : "0",
        price: stripTrailingDot(price) || "0",
        fees: showFees ? stripTrailingDot(fees) || "0" : "0",
        // NOT gated on `showTax`: hiding the tax field for a buy only removes the UI
        // affordance to *set* it — `tax` state is still whatever was loaded from `initial`
        // (untouched, since there's no control to change it while hidden). Gating this on
        // `showTax` would silently null out a legacy buy's already-stored tax value on any
        // unrelated edit (e.g. just changing the quantity) — a real data-loss bug flagged in
        // review. A brand-new transaction's `tax` state starts at `""` regardless, so this
        // still correctly submits `null` for it.
        tax: stripTrailingDot(tax) || null,
        fxRate: stripTrailingDot(fxRate) || null,
        perShare: isIncome
          ? incomeFieldForWrite(stripTrailingDot(perShare), isEdit ? initial?.perShare : null)
          : null,
        shares: isIncome
          ? incomeFieldForWrite(stripTrailingDot(shares), isEdit ? initial?.shares : null)
          : null,
        nativeCurrency: isIncome && nativeCurrency ? nativeCurrency : null,
        grossNative: isIncome && grossNative ? stripTrailingDot(grossNative) || null : null,
        kind: kind || null,
        description: description.trim() || null,
        tags: parsedTags.length > 0 ? parsedTags : null,
        currency,
        executedAt: submittedExecutedAt(date, isEdit, initial?.executedAt),
        source: isEdit ? (initial?.source ?? "manual") : "manual",
        externalId: isEdit ? (initial?.externalId ?? undefined) : undefined,
        // Only a loan repayment carries a link (the API rejects one on any other type).
        ...(isLoanRepaymentType
          ? { loanId: loanId || null, installmentN: loanId ? installmentN : null }
          : {}),
        // Only a dividend can be the attested reinvestment. Any other type stores false,
        // including a dividend edited into a coupon.
        idReinvested: type === "dividend" && idReinvested,
      };
      let writtenId = transactionId;
      if (transactionId) {
        await client.updateTransaction(portfolioId, transactionId, payload);
      } else {
        writtenId = (await client.createTransaction(portfolioId, payload))?.id;
      }
      clearFieldErrors();
      haptics.success();
      await onSuccess?.({ another, transactionId: writtenId });
      // "Add and enter another": the next one keeps the depot, date and type.
      if (another) resetForNext();
    } catch (err) {
      // The API's loan-link rejections (a race with the installment job) get their own message.
      const code = apiErrorCode(err);
      // A validation failure names the offending field per issue — show the API's own
      // message there instead of one generic banner.
      const messages: Record<string, string> = {};
      let unmapped = 0;
      for (const issue of apiErrorIssues(err)) {
        const fieldId = fieldIdFor(issue.path[0] ?? "");
        if (!fieldId) {
          unmapped++;
          continue;
        }
        if (!(fieldId in messages)) messages[fieldId] = issue.message;
      }
      publishFieldErrors(messages);
      for (const fieldId of Object.keys(messages)) revealField(fieldId);
      const hasFieldError = Object.keys(messages).length > 0;
      // The banner stays for failures that are not field-level (network, 5xx, an unknown
      // code) and for issues the form has no control for.
      setError(
        hasFieldError && unmapped === 0
          ? null
          : code && t.has(`loanErrors.${code}`)
            ? t(`loanErrors.${code}`)
            : t("error"),
      );
    } finally {
      setBusy(false);
    }
  }

  /**
   * "Add and enter another": the next transaction keeps the depot, the date, the type and the
   * currency; everything that described the one just added goes.
   */
  function resetForNext() {
    setSelected(null);
    setQuery("");
    setResults([]);
    setDiscovered([]);
    setSymbol("");
    setName("");
    setIsin(null);
    setWkn(null);
    setDiscoveredMarket(null);
    setCustomOpen(false);
    setAmounts({ quantity: "", price: "", total: "", source: "price" });
    setFees("");
    setTax("");
    setFxRate("");
    setKind("");
    setShares("");
    setPerShare("");
    setNativeCurrency("");
    setGrossNative("");
    setDescription("");
    setTags("");
    setIdReinvested(false);
    setLoanIdState("");
    setInstallmentN(null);
    setAdvancedOpen(false);
    setError(null);
    clearFieldErrors();
  }

  return {
    t,
    tt,
    tc,
    tb,
    isEdit,
    type,
    setType,
    loanRepaymentAvailable,
    isLoanRepaymentType,
    linkLocked,
    loans: openLoans,
    selectedLoan,
    loanId,
    setLoanId,
    installmentN,
    selectInstallment,
    kind,
    setKind: fieldSetters.setKind,
    currency,
    setCurrency: fieldSetters.setCurrency,
    date,
    setDate: fieldSetters.setDate,
    quantity,
    setQuantity: setQuantityField,
    price,
    setPrice: setPriceField,
    total: totalShown,
    setTotal: setTotalField,
    showTotalField,
    priceWorkedOut,
    totalWorkedOut,
    fees,
    setFees: fieldSetters.setFees,
    tax,
    setTax: fieldSetters.setTax,
    fxRate,
    setFxRate: fieldSetters.setFxRate,
    shares,
    setShares: fieldSetters.setShares,
    perShare,
    setPerShare: fieldSetters.setPerShare,
    nativeCurrency,
    setNativeCurrency: fieldSetters.setNativeCurrency,
    grossNative,
    setGrossNative: fieldSetters.setGrossNative,
    description,
    setDescription: fieldSetters.setDescription,
    tags,
    setTags: fieldSetters.setTags,
    idReinvested,
    setIdReinvested,
    query,
    results,
    discovered,
    selected,
    setSelected,
    symbol,
    setSymbol,
    name,
    setName,
    assetClass,
    setAssetClass,
    unit,
    setUnit,
    isin,
    setIsin,
    discoveredMarket,
    setDiscoveredMarket,
    goldSourceList,
    goldMarket,
    setGoldMarket,
    faceValue,
    setFaceValue,
    couponRatePercent,
    setCouponRatePercent,
    couponSchedule,
    setCouponSchedule,
    maturityDate,
    setMaturityDate,
    floatingRate,
    setFloatingRate,
    rateSchedule,
    setRateSchedule,
    busy,
    error,
    isTrade,
    isShareReceipt,
    isTransfer,
    isIncome,
    isCash,
    hasInstrument,
    showQuantity,
    showFees,
    showTax,
    isGold,
    showInlineTax,
    feesLabelKey,
    customOpen,
    setCustomOpen,
    advancedOpen,
    setAdvancedOpen,
    priceLabel,
    priceHint,
    priceRequired,
    runSearch,
    prefillFrom,
    handleSelectSaved,
    submit,
    resetForNext,
  };
}
