"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { NumberField } from "@/components/ui/number-field";
import { AddField, FIELD_SURFACE, FIELD_WORKED_OUT } from "./add-field";
import { LoanLinkFields } from "./loan-link-fields";
import { toDecimal, toRaw } from "./totals";
import type { useTransactionForm } from "./use-transaction-form";

type Form = ReturnType<typeof useTransactionForm>;

export const CURRENCIES = ["IDR", "USD", "EUR", "SGD"];

/** A number field on the form's surface with its currency (or unit) as a suffix. The outer
 *  span is the surface; `aria-invalid`/`aria-describedby` from `AddField` reach the input. */
function SuffixNumber({
  id,
  value,
  onValueChange,
  suffix,
  workedOut = false,
  placeholder,
  ...aria
}: {
  id: string;
  value: string;
  onValueChange: (raw: string) => void;
  suffix?: React.ReactNode;
  workedOut?: boolean;
  placeholder?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  return (
    <span
      className={cn(
        FIELD_SURFACE,
        "flex min-h-hit min-w-0 items-center gap-2 pl-3.5 pr-3 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring",
        workedOut && FIELD_WORKED_OUT,
        aria["aria-invalid"] && "shadow-[inset_0_0_0_2px_var(--foreground)]",
      )}
    >
      <NumberField
        id={id}
        value={value}
        onValueChange={onValueChange}
        placeholder={placeholder}
        {...aria}
        className="min-h-hit min-w-0 flex-1 rounded-none bg-transparent px-0 shadow-none focus-visible:outline-none aria-invalid:shadow-none"
      />
      {suffix}
    </span>
  );
}

const suffixText = "shrink-0 text-xs leading-5 text-muted-foreground";

/** The currency as the amount field's suffix: a real select (`tx-currency`), drawn as text. */
function CurrencySuffix({ form }: { form: Form }) {
  const t = useTranslations("Manage.tx");
  const options = CURRENCIES.includes(form.currency)
    ? CURRENCIES
    : [form.currency, ...CURRENCIES].filter(Boolean);
  return (
    <select
      id="tx-currency"
      aria-label={t("currency")}
      value={form.currency}
      onChange={(e) => form.setCurrency(e.target.value)}
      className="min-h-hit shrink-0 cursor-pointer appearance-none bg-transparent pl-1 text-right text-xs leading-5 text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring [&>option]:bg-popover [&>option]:text-popover-foreground"
    >
      {options.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

/**
 * The amount part of the By hand form, per type (STRUCTURE-add §B6, §B7 and the "Fields per
 * type" table): quantity × price = total with the one not typed worked out, then fees (and tax
 * for a sale) inline; the net payment and tax for an income; loan, installment, principal and
 * margin for a loan repayment; one amount for cash.
 */
export function AmountFields({ form }: { form: Form }) {
  const t = useTranslations("Manage.tx");
  const tb = useTranslations("ByHand");
  const cur = <span className={suffixText}>{form.currency}</span>;
  const priceLabel = form.isLoanRepaymentType ? tb("principal") : t(form.priceLabel);

  const taxField = (
    <AddField
      id="tx-tax"
      label={t("tax")}
      optional={tb("optional")}
      hint={
        form.isIncome && form.price && form.tax
          ? tb("grossHint", { amount: grossOf(form.price, form.tax) })
          : undefined
      }
    >
      <SuffixNumber
        id="tx-tax"
        value={form.tax}
        onValueChange={form.setTax}
        suffix={cur}
        placeholder="0"
      />
    </AddField>
  );

  if (form.showQuantity) {
    const totalLabel = form.isTransfer
      ? tb("costCarried")
      : form.type === "sell"
        ? tb("proceeds")
        : tb("total");
    return (
      <div className="grid gap-4">
        <div className="grid grid-cols-[minmax(0,0.8fr)_auto_minmax(0,1fr)_auto_minmax(0,1.1fr)] items-start gap-2 max-tab:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <AddField id="tx-qty" label={form.isGold ? t("grams") : t("quantity")}>
            <SuffixNumber id="tx-qty" value={form.quantity} onValueChange={form.setQuantity} />
          </AddField>
          <span aria-hidden className="mt-[25px] text-muted-foreground leading-11">
            ×
          </span>
          <AddField
            id="tx-price"
            label={priceLabel}
            workedOut={form.priceWorkedOut ? tb("workedOut") : undefined}
          >
            <SuffixNumber
              id="tx-price"
              value={form.price}
              onValueChange={form.setPrice}
              workedOut={form.priceWorkedOut}
              suffix={<CurrencySuffix form={form} />}
            />
          </AddField>
          <span aria-hidden className="mt-[25px] text-muted-foreground leading-11 max-tab:hidden">
            =
          </span>
          <AddField
            id="tx-total"
            label={totalLabel}
            workedOut={form.totalWorkedOut ? tb("workedOut") : undefined}
            className="max-tab:col-span-full"
          >
            <SuffixNumber
              id="tx-total"
              value={form.total}
              onValueChange={form.setTotal}
              workedOut={form.totalWorkedOut}
              suffix={cur}
            />
          </AddField>
        </div>
        {form.isTransfer ? (
          <p className="text-xs leading-5 text-muted-foreground">{t("transferBasisHint")}</p>
        ) : (
          form.showFees && (
            <div className="grid grid-cols-2 items-start gap-3.5">
              <AddField
                id="tx-fees"
                label={t("fees")}
                optional={tb("optional")}
                hint={!form.showTax && !form.isEdit ? tb("buyNoTax") : undefined}
              >
                <SuffixNumber
                  id="tx-fees"
                  value={form.fees}
                  onValueChange={form.setFees}
                  suffix={cur}
                  placeholder="0"
                />
              </AddField>
              {form.showTax && taxField}
            </div>
          )
        )}
      </div>
    );
  }

  if (form.isIncome) {
    return (
      <div className="grid gap-3">
        <div className="grid grid-cols-2 items-start gap-3.5">
          <AddField id="tx-price" label={priceLabel} hint={tb("netHint")}>
            <SuffixNumber
              id="tx-price"
              value={form.price}
              onValueChange={form.setPrice}
              suffix={<CurrencySuffix form={form} />}
            />
          </AddField>
          {taxField}
        </div>
        {form.type === "dividend" && (
          <div className="grid gap-1">
            <div className="flex min-h-hit items-start gap-3 py-2">
              <Checkbox
                id="tx-reinvested"
                checked={form.idReinvested}
                onCheckedChange={(v) => form.setIdReinvested(v === true)}
              />
              <label htmlFor="tx-reinvested" className="text-body-sm">
                {t("idReinvested")}
              </label>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">{t("idReinvestedHint")}</p>
          </div>
        )}
      </div>
    );
  }

  if (form.isLoanRepaymentType) {
    return (
      <div className="grid gap-4">
        <LoanLinkFields
          loans={form.loans}
          selectedLoan={form.selectedLoan}
          loanId={form.loanId}
          onLoanChange={form.setLoanId}
          installmentN={form.installmentN}
          onInstallmentChange={form.selectInstallment}
          locked={form.linkLocked}
          t={form.t}
        />
        <div className="grid grid-cols-2 items-start gap-3.5">
          <AddField
            id="tx-price"
            label={priceLabel}
            hint={form.installmentN != null ? tb("fromSchedule") : undefined}
          >
            <SuffixNumber
              id="tx-price"
              value={form.price}
              onValueChange={form.setPrice}
              suffix={<CurrencySuffix form={form} />}
            />
          </AddField>
          <AddField id="tx-fees" label={t("loanMargin")}>
            <SuffixNumber
              id="tx-fees"
              value={form.fees}
              onValueChange={form.setFees}
              suffix={cur}
              placeholder="0"
            />
          </AddField>
        </div>
      </div>
    );
  }

  return (
    <AddField
      id="tx-price"
      label={priceLabel}
      hint={form.priceHint ? t(form.priceHint) : undefined}
    >
      <SuffixNumber
        id="tx-price"
        value={form.price}
        onValueChange={form.setPrice}
        suffix={<CurrencySuffix form={form} />}
      />
    </AddField>
  );
}

/** Net + tax withheld, as typed (display only). */
function grossOf(net: string, tax: string): string {
  const n = toDecimal(net);
  const x = toDecimal(tax);
  if (!n || !x) return "";
  // Grouped like the fields, from the decimal string: no float on the way.
  const [whole, frac] = toRaw(n.plus(x)).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${grouped}.${frac}` : grouped;
}
