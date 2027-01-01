"use client";

import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Decimal from "decimal.js";
import { ErrorBanner } from "@/components/ui/error-banner";
import { DatePicker } from "@/components/ui/date-picker";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useFieldErrorCount } from "@/components/ui/form-field";
import { useSheetFooter, useSheetFooterChrome } from "@/components/ui/sheet";
import { TransactionSourcesSection } from "@/components/transaction-sources-section";
import {
  AddFooter,
  AddHeaderLine,
  AddSideColumn,
  useAddShell,
  useAddWide,
} from "@/components/add-flow/slots";
import { useFocusScroll } from "@/lib/use-focus-scroll";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn, formatDate } from "@/lib/utils";
import { localToday } from "@/lib/date";
import { formatDepotLabel } from "@/components/assistant/use-depot-directory";
import { TypeRow } from "./add-transaction-form/type-row";
import { DepotField, type DepotOption } from "./add-transaction-form/depot-field";
import { InstrumentField } from "./add-transaction-form/instrument-field";
import { AmountFields } from "./add-transaction-form/amount-fields";
import { AdvancedFields } from "./add-transaction-form/advanced-fields";
import { AddField, FIELD_INPUT } from "./add-transaction-form/add-field";
import {
  Receipt,
  ReceiptLines,
  ReceiptPhone,
  type ReceiptModel,
} from "./add-transaction-form/receipt";
import { receiptFigures, toDecimal } from "./add-transaction-form/totals";
import { useFormContext } from "./add-transaction-form/use-form-context";
import {
  useTransactionForm,
  type SubmitOutcome,
} from "./add-transaction-form/use-transaction-form";
import type {
  AddTransactionClient,
  AddTransactionInitial,
} from "./add-transaction-form/use-transaction-form";

export type { AddTransactionClient, AddTransactionInitial, SubmitOutcome, DepotOption };

/** Types that add shares to the depot, and types that take them out (the receipt's
 *  "You will hold …" / "Leaves …"). */
const ADDS_SHARES = new Set(["buy", "savings_plan", "transfer_in"]);
const TAKES_SHARES = new Set(["sell", "transfer_out"]);

/**
 * Add by hand (STRUCTURE-add §B), and the same form for an edit: one type row, the depot, the
 * instrument, quantity × price = total, fees, date, note and tags, then "Sub-type and exchange
 * rate". A receipt follows what is typed: full in the side column from 1400px, two lines above
 * the footer from 760px, one line above the buttons on a phone, and two lines under the form
 * outside the add dialog (edit sheet, onboarding).
 */
export function AddTransactionForm({
  client,
  portfolioId,
  portfolios,
  onPortfolioChange,
  depotNote,
  notice,
  initial,
  initialQuery,
  transactionId,
  onSuccess,
  stickyFooter = false,
  onAssistantHandOff,
}: {
  client: AddTransactionClient;
  portfolioId: string;
  /** The depots to choose from (Add only: an edit never moves a transaction, that is the
   *  detail sheet's "Reassign…"). The depot row shows when there is at least one. */
  portfolios?: DepotOption[];
  onPortfolioChange?: (id: string) => void;
  /** The quiet line under the depot ("From the scope you are looking at"). */
  depotNote?: string | null;
  /** A quiet note above the form (the assistant's draft). */
  notice?: React.ReactNode;
  initial?: AddTransactionInitial;
  /** Start the instrument search with this (a draft whose instrument is not saved yet). */
  initialQuery?: string;
  transactionId?: string;
  onSuccess?: (outcome: SubmitOutcome) => void | Promise<void>;
  stickyFooter?: boolean;
  /** "Rather paste a confirmation? Describe it to the assistant" (Add only). */
  onAssistantHandOff?: (portfolio: { id: string; name: string }) => void;
}) {
  const t = useTranslations("ByHand");
  const tm = useTranslations("Manage.tx");
  const locale = useLocale();
  const shell = useAddShell();
  const wide = useAddWide();
  const tablet = useMediaQuery("(min-width: 47.5rem)");
  const [added, setAdded] = useState(0);

  const form = useTransactionForm({
    client,
    portfolioId,
    initial,
    initialQuery,
    transactionId,
    onSuccess: async (outcome) => {
      await onSuccess?.(outcome);
      if (outcome.another) setAdded((n) => n + 1);
    },
  });

  const formRef = useRef<HTMLFormElement>(null);
  useFocusScroll(formRef);
  const formId = useId();
  const footerEl = useSheetFooter();
  const footerChrome = useSheetFooterChrome();
  const invalidCount = useFieldErrorCount();

  const depot = portfolios?.find((p) => p.id === portfolioId) ?? null;
  const ctx = useFormContext({
    client,
    portfolioId,
    // What the depot holds and the last price are context for adding; an edit's holdings
    // already include the row, so it asks for neither.
    selected: form.hasInstrument && !transactionId ? form.selected : null,
    currency: form.currency,
    date: form.date,
    wantFx: Boolean(toDecimal(form.price)),
    wantHeld: form.query.trim() !== "",
  });

  const qty = (v: string | Decimal) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(
      typeof v === "string" ? Number(v) : v.toNumber(),
    );

  // "You hold 46.2673 in this depot · last price €128.44 on Dec 9"
  const contextLine = form.selected
    ? [
        ctx.held === null
          ? null
          : Number(ctx.held) > 0
            ? t("holdContext", { quantity: qty(ctx.held) })
            : t("holdNone"),
        ctx.lastPrice
          ? ctx.lastPrice.asOf
            ? t("lastPrice", {
                price: money(ctx.lastPrice.price, ctx.lastPrice.currency, locale),
                date: formatDate(ctx.lastPrice.asOf.slice(0, 10), locale),
              })
            : t("lastPriceUndated", {
                price: money(ctx.lastPrice.price, ctx.lastPrice.currency, locale),
              })
          : null,
      ]
        .filter(Boolean)
        .join(" · ") || null
    : null;

  const figures = receiptFigures(form.type, form.quantity, form.price, form.fees, form.tax);
  const heldNow = ctx.held !== null ? toDecimal(ctx.held) : null;
  // Not on an edit: the holdings already include the row being edited.
  const after =
    heldNow && figures.quantity && form.selected && !transactionId
      ? ADDS_SHARES.has(form.type)
        ? t("receipt.after.hold", { quantity: qty(heldNow.plus(figures.quantity)) })
        : TAKES_SHARES.has(form.type)
          ? t("receipt.after.leaves", { quantity: qty(heldNow.minus(figures.quantity)) })
          : null
      : null;
  const rate = ctx.fxRate ? toDecimal(ctx.fxRate) : null;
  const receipt: ReceiptModel = {
    type: form.type,
    figures,
    currency: form.currency,
    symbol: form.hasInstrument ? (form.selected?.symbol ?? (form.symbol || null)) : null,
    depot,
    date: form.date,
    after,
    converted:
      rate && figures.total && ctx.displayCurrency
        ? { amount: figures.total.times(rate), currency: ctx.displayCurrency, rate: ctx.fxRate! }
        : null,
  };

  const today = localToday();
  const dateDisplay =
    form.date === today ? t("today", { date: formatDate(today, locale) }) : undefined;

  // Where the receipt goes (exactly one copy, one live region).
  let receiptEl: React.ReactNode;
  if (!shell)
    receiptEl = <ReceiptLines model={receipt} live className="border-t border-line pt-3" />;
  else if (wide)
    receiptEl = (
      <AddSideColumn>
        <Receipt model={receipt} live />
      </AddSideColumn>
    );
  else
    receiptEl = (
      <AddFooter>
        {/* A band across the footer's full width: the negative margins undo its padding, and
            the basis adds them back (a plain basis-full would leave the band short, and the
            footer's justify-end would push it right). */}
        <div className="-mx-3.5 -mt-2.5 mb-0.5 shrink-0 basis-[calc(100%+1.75rem)] border-b border-line bg-muted px-3.5 py-2.5 tab:-mx-6 tab:-mt-3 tab:basis-[calc(100%+3rem)] tab:px-6">
          {tablet ? <ReceiptLines model={receipt} live /> : <ReceiptPhone model={receipt} />}
        </div>
      </AddFooter>
    );

  const invalidNote =
    invalidCount > 0 ? (
      <p
        role="status"
        // A row of its own above the buttons: beside three of them it pushed the last one onto a
        // line alone in the 720px overlay.
        className="flex basis-full items-center gap-1.5 text-body-sm font-medium text-foreground"
      >
        <TriangleAlert aria-hidden className="size-4 shrink-0" />
        {t("needsLook", { count: invalidCount })}
      </p>
    ) : null;

  const offerAnother = !form.isEdit && Boolean(shell);
  const buttons = (
    <>
      {offerAnother && (
        <Button
          type="submit"
          form={formId}
          variant="outline"
          disabled={form.busy}
          data-another="true"
          // Phones stack the two (their labels do not fit side by side at 360px).
          className="max-tab:basis-full"
        >
          {t("another")}
        </Button>
      )}
      <Button
        type="submit"
        form={formId}
        disabled={form.busy}
        className={cn("max-tab:basis-full max-tab:w-full", !shell && !footerChrome && "w-full")}
      >
        {form.busy && <Spinner size="sm" />}
        {form.busy ? tm("submitting") : form.isEdit ? tm("save") : t("submit")}
      </Button>
    </>
  );

  let footer: React.ReactNode;
  if (stickyFooter && footerEl) {
    footer = footerChrome
      ? createPortal(buttons, footerEl)
      : createPortal(
          <div className="flex flex-wrap gap-2.5 border-t border-border bg-background px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {!shell && invalidNote}
            {buttons}
          </div>,
          footerEl,
        );
  } else {
    footer = (
      <div
        className={cn(
          "flex flex-wrap items-center gap-2.5",
          stickyFooter &&
            "sticky bottom-0 -mx-5 border-t border-border bg-background px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] scroll-mb-24",
        )}
      >
        {!shell && invalidNote}
        {buttons}
      </div>
    );
  }

  return (
    <>
      {shell && !form.isEdit && depot && (
        <AddHeaderLine>
          {formatDepotLabel({ name: depot.name, owner: depot.accountHolder })}
        </AddHeaderLine>
      )}
      {shell && invalidNote && <AddFooter>{invalidNote}</AddFooter>}

      <form
        ref={formRef}
        id={formId}
        onSubmit={form.submit}
        noValidate
        className="flex min-w-0 max-w-2xl flex-col gap-5"
      >
        {form.error && <ErrorBanner>{form.error}</ErrorBanner>}
        {notice}
        {added > 0 && (
          <p role="status" className="text-body-sm text-muted-foreground">
            {t("added", { count: added })}
          </p>
        )}

        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
          <TypeRow
            type={form.type}
            onSelect={form.setType}
            loanRepaymentAvailable={form.loanRepaymentAvailable}
            onRecordEvent={shell ? () => shell.switchFlow("event") : undefined}
          />
          {!form.isEdit && onAssistantHandOff && depot && (
            <p className="text-body-sm text-muted-foreground">
              {t("assistantQuestion")}{" "}
              <button
                type="button"
                onClick={() => onAssistantHandOff(depot)}
                className="min-h-hit text-foreground underline underline-offset-4"
              >
                {t("assistantLink")}
              </button>
            </p>
          )}
        </div>

        {!form.isEdit && portfolios && portfolios.length > 0 && onPortfolioChange && (
          <DepotField
            portfolios={portfolios}
            value={portfolioId}
            onChange={onPortfolioChange}
            note={depotNote}
          />
        )}

        <InstrumentField
          heldIn={ctx.heldIn}
          portfolioId={portfolioId}
          depots={portfolios}
          contextLine={contextLine}
          hasInstrument={form.hasInstrument}
          selected={form.selected}
          setSelected={form.setSelected}
          assetClass={form.assetClass}
          setAssetClass={(v) =>
            form.setAssetClass(v as "equity" | "gold" | "bond" | "mutual_fund" | "etf" | "crypto")
          }
          unit={form.unit}
          setUnit={(v) => form.setUnit(v as "shares" | "grams" | "units")}
          query={form.query}
          runSearch={form.runSearch}
          results={form.results}
          discovered={form.discovered}
          onSelectSaved={form.handleSelectSaved}
          prefillFrom={form.prefillFrom}
          symbol={form.symbol}
          setSymbol={form.setSymbol}
          name={form.name}
          setName={form.setName}
          setIsin={form.setIsin}
          setDiscoveredMarket={form.setDiscoveredMarket}
          goldSourceList={form.goldSourceList}
          goldMarket={form.goldMarket}
          setGoldMarket={form.setGoldMarket}
          faceValue={form.faceValue}
          setFaceValue={form.setFaceValue}
          couponRatePercent={form.couponRatePercent}
          setCouponRatePercent={form.setCouponRatePercent}
          couponSchedule={form.couponSchedule}
          setCouponSchedule={form.setCouponSchedule}
          maturityDate={form.maturityDate}
          setMaturityDate={form.setMaturityDate}
          floatingRate={form.floatingRate}
          setFloatingRate={form.setFloatingRate}
          rateSchedule={form.rateSchedule}
          setRateSchedule={form.setRateSchedule}
          customOpen={form.customOpen}
          onToggleCustom={() => form.setCustomOpen((o) => !o)}
          t={form.t}
          tc={form.tc}
          tb={form.tb}
        />

        <AmountFields form={form} />

        <AddField id="tx-date" label={tm("date")}>
          <DatePicker
            id="tx-date"
            label={tm("date")}
            display={dateDisplay}
            value={form.date}
            onChange={(e) => form.setDate(e.target.value)}
            className="rounded-strip bg-muted shadow-[inset_0_0_0_1px_var(--line)] aria-invalid:shadow-[inset_0_0_0_2px_var(--foreground)]"
            required
          />
        </AddField>

        <div className="grid grid-cols-2 items-start gap-3.5 max-tab:grid-cols-1">
          <AddField id="tx-notes" label={t("note")} optional={t("optional")}>
            <input
              id="tx-notes"
              value={form.description}
              onChange={(e) => form.setDescription(e.target.value)}
              placeholder={tm("notesPlaceholder")}
              className={cn(FIELD_INPUT, "min-h-hit w-full text-base sm:text-body")}
            />
          </AddField>
          <AddField id="tx-tags" label={tm("tags")} optional={t("optional")}>
            <input
              id="tx-tags"
              value={form.tags}
              onChange={(e) => form.setTags(e.target.value)}
              placeholder={tm("tagsPlaceholder")}
              className={cn(FIELD_INPUT, "min-h-hit w-full text-base sm:text-body")}
            />
          </AddField>
        </div>

        <AdvancedFields
          label={t("advanced")}
          type={form.type}
          fxRate={form.fxRate}
          setFxRate={form.setFxRate}
          kind={form.kind}
          setKind={form.setKind}
          shares={form.shares}
          setShares={form.setShares}
          perShare={form.perShare}
          setPerShare={form.setPerShare}
          nativeCurrency={form.nativeCurrency}
          setNativeCurrency={form.setNativeCurrency}
          grossNative={form.grossNative}
          setGrossNative={form.setGrossNative}
          open={form.advancedOpen}
          onToggle={() => form.setAdvancedOpen((o) => !o)}
          t={form.t}
        />

        {form.isEdit && (initial?.sources?.length ?? 0) > 0 && (
          <TransactionSourcesSection
            portfolioId={portfolioId}
            txId={transactionId!}
            sources={initial?.sources ?? []}
            hasFullTaxDetail={initial?.hasFullTaxDetail ?? false}
          />
        )}
        {form.isEdit && !(initial?.hasFullTaxDetail ?? false) && (
          <p className="text-body-sm text-muted-foreground">{form.t("enrichHint")}</p>
        )}

        {!shell && receiptEl}
      </form>

      {shell && receiptEl}
      {footer}
    </>
  );
}

function money(amount: string, currency: string, locale: string): string {
  const n = Number(amount);
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: currency === "IDR" ? 0 : 2,
    }).format(n);
  } catch {
    return new Intl.NumberFormat(locale).format(n);
  }
}
