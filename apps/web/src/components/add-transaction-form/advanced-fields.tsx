"use client";

import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { CurrencyOptions } from "@/components/ui/currency-options";
import { Collapsible } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { FormField } from "@/components/ui/form-field";

// Form-specific: narrower than isIncomeType (excludes interest/bonus_cash shown as Cash)
const INCOME_TYPES = ["dividend", "coupon"] as const;

interface AdvancedFieldsProps {
  type: string;
  fxRate: string;
  setFxRate: (v: string) => void;
  kind: string;
  setKind: (v: string) => void;
  shares: string;
  setShares: (v: string) => void;
  perShare: string;
  setPerShare: (v: string) => void;
  nativeCurrency: string;
  setNativeCurrency: (v: string) => void;
  grossNative: string;
  setGrossNative: (v: string) => void;
  open: boolean;
  onToggle: () => void;
  t: (key: string) => string;
  /** The toggle's words (By hand: "Sub-type and exchange rate"); defaults to "Advanced". */
  label?: string;
}

/** The v2 design's "Advanced" collapsible — FX rate + sub-type for every type, plus
 *  (income only) the four native-currency/gross-up fields: Shares paid on, Per share,
 *  Native currency, Gross (native). Controlled (not a native `<details>`) so the chevron
 *  can share the same open/close affordance the rest of the form's collapsibles use. */
export function AdvancedFields({
  type,
  fxRate,
  setFxRate,
  kind,
  setKind,
  shares,
  setShares,
  perShare,
  setPerShare,
  nativeCurrency,
  setNativeCurrency,
  grossNative,
  setGrossNative,
  open,
  onToggle,
  t,
  label,
}: AdvancedFieldsProps) {
  const isIncome = (INCOME_TYPES as readonly string[]).includes(type);

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-hit cursor-pointer items-center gap-1.5 text-body-sm text-muted-foreground"
      >
        <ChevronDown
          aria-hidden
          className={cn("size-3.5 transition-transform", open && "rotate-180")}
          strokeWidth={2.2}
        />
        {label ?? t("advanced")}
      </button>
      <Collapsible open={open}>
        <div className="grid gap-3 grid-cols-2 pt-[13px]">
          <FormField label={t("fxRate")} id="tx-fx-rate">
            <Input
              id="tx-fx-rate"
              inputMode="decimal"
              value={fxRate}
              onChange={(e) => setFxRate(e.target.value)}
              placeholder={t("fxRatePlaceholder")}
            />
          </FormField>
          <FormField label={t("subType")} id="tx-sub-type">
            <Select id="tx-sub-type" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">{t("subTypeNone")}</option>
              <option value="saveback">{t("subTypeSaveback")}</option>
              <option value="roundup">{t("subTypeRoundup")}</option>
              <option value="merger">{t("subTypeMerger")}</option>
            </Select>
          </FormField>
          {isIncome && (
            <FormField label={t("shares")} id="tx-shares">
              <Input
                id="tx-shares"
                inputMode="decimal"
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                placeholder={t("sharesPlaceholder")}
              />
            </FormField>
          )}
          {isIncome && (
            <FormField label={t("perShare")} id="tx-per-share">
              <Input
                id="tx-per-share"
                inputMode="decimal"
                value={perShare}
                onChange={(e) => setPerShare(e.target.value)}
                placeholder={t("perSharePlaceholder")}
              />
            </FormField>
          )}
          {isIncome && (
            <FormField label={t("nativeCurrency")} id="tx-native-currency">
              <Select
                id="tx-native-currency"
                value={nativeCurrency}
                onChange={(e) => setNativeCurrency(e.target.value)}
              >
                <option value="">{t("subTypeNone")}</option>
                <CurrencyOptions current={nativeCurrency} />
              </Select>
            </FormField>
          )}
          {isIncome && (
            <FormField label={t("grossNative")} id="tx-gross-native">
              <Input
                id="tx-gross-native"
                inputMode="decimal"
                value={grossNative}
                onChange={(e) => setGrossNative(e.target.value)}
                placeholder={t("grossNativePlaceholder")}
              />
            </FormField>
          )}
        </div>
      </Collapsible>
    </div>
  );
}
