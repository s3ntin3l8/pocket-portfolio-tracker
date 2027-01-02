"use client";

import { useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import Decimal from "decimal.js";
import { ApiError, type RebalancingPlan } from "@portfolio/api-client";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Spinner } from "@/components/ui/spinner";
import { useApiClient } from "@/lib/api";
import { stripTrailingDot } from "@/lib/number-format";
import { formatMoney } from "@/lib/utils";

/** The API's `newCash` rule (a plain positive decimal string), checked before calling it. */
function isPositiveAmount(amount: string): boolean {
  return amount.length <= 24 && /^(0|[1-9]\d*)(\.\d+)?$/.test(amount) && /[1-9]/.test(amount);
}

/**
 * The rebalancing card's "I have this much new cash" question: a buy-only split of the amount
 * across the classes under target, from `GET …/rebalancing`. View state only — nothing is saved,
 * and the amount never reaches the URL.
 */
export function NewCashWhatIf({
  portfolioId,
  slices,
  onError,
}: {
  portfolioId?: string;
  slices: { key: string; label: string }[];
  /** Drives the card's error line for a request that failed. */
  onError: (message: string | null) => void;
}) {
  const t = useTranslations("Insights.rebalancingCard");
  const tc = useTranslations("AssetClass");
  const locale = useLocale();
  const api = useApiClient();
  const inputId = useId();
  const errorId = useId();

  const [value, setValue] = useState("");
  const [plan, setPlan] = useState<RebalancingPlan | null>(null);
  const [pending, setPending] = useState(false);
  const [rejected, setRejected] = useState(false);
  // Bumped on every edit and submit, so a late answer for an older amount is dropped.
  const request = useRef(0);

  // "2000." is still being typed: the API wants digits after a decimal point.
  const amount = stripTrailingDot(value);
  const valid = isPositiveAmount(amount);
  const showInvalid = rejected || (amount !== "" && !valid);

  function change(raw: string) {
    request.current += 1;
    setValue(raw);
    setPlan(null);
    setPending(false);
    setRejected(false);
    onError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || pending) return;
    const id = ++request.current;
    setPending(true);
    setPlan(null);
    setRejected(false);
    onError(null);
    try {
      const next = await api.getRebalancingPlan("asset_class", amount, portfolioId);
      if (id === request.current) setPlan(next);
    } catch (err) {
      if (id !== request.current) return;
      if (err instanceof ApiError && err.status === 400) setRejected(true);
      else onError(t("newCashFailed"));
    } finally {
      if (id === request.current) setPending(false);
    }
  }

  // A class with a target but nothing held in it has no slice on the card.
  const labelFor = (key: string) => slices.find((s) => s.key === key)?.label ?? tc(key);
  const money = (amountString: string, currency: string) =>
    formatMoney(Number(amountString), currency, locale);

  return (
    <div className="grid gap-2 border-t border-line pt-3">
      <form onSubmit={submit} className="grid gap-1.5">
        <Label htmlFor={inputId}>{t("newCashLabel")}</Label>
        <div className="flex gap-2">
          <NumberField
            id={inputId}
            className="min-w-0 flex-1 tabular"
            autoComplete="off"
            value={value}
            onValueChange={change}
            aria-invalid={showInvalid || undefined}
            aria-describedby={showInvalid ? errorId : undefined}
          />
          <Button type="submit" variant="outline" size="sm" disabled={!valid || pending}>
            {pending ? <Spinner size="sm" /> : null}
            {t("newCashSubmit")}
          </Button>
        </div>
        {showInvalid && (
          <p id={errorId} role="alert" className="text-body-sm text-destructive">
            {t("newCashInvalid")}
          </p>
        )}
      </form>

      {plan && (
        <div role="status" className="grid gap-2">
          <FxMissingBanner currencies={plan.fxMissingCurrencies} />
          {plan.trades.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">{t("newCashEmpty")}</p>
          ) : (
            <>
              <h3 className="text-body-sm text-muted-foreground">{t("newCashResult")}</h3>
              <dl className="grid">
                {plan.trades.map((trade) => (
                  <div
                    key={trade.key}
                    className="flex justify-between gap-4 border-t border-line py-2 text-body"
                  >
                    <dt className="min-w-0 truncate">{labelFor(trade.key)}</dt>
                    <dd className="tabular whitespace-nowrap">
                      {money(trade.deltaValue, plan.displayCurrency)}
                    </dd>
                  </div>
                ))}
                <div className="flex justify-between gap-4 border-t border-line-strong py-2 text-body font-semibold">
                  <dt>{t("newCashTotal")}</dt>
                  <dd className="tabular whitespace-nowrap">
                    {money(
                      plan.trades
                        .reduce((sum, trade) => sum.plus(trade.deltaValue), new Decimal(0))
                        .toString(),
                      plan.displayCurrency,
                    )}
                  </dd>
                </div>
              </dl>
            </>
          )}
        </div>
      )}
    </div>
  );
}
