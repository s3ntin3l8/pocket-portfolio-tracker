"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import Decimal from "decimal.js";
import { formatGrouped } from "@/lib/number-format";
import type { Instrument } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import { BentoBox } from "@/components/holdings/bento-box";
import { Spinner } from "@/components/ui/spinner";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { formatMoney } from "@/lib/utils";
import { toast } from "sonner";

function absolutePrice(faceValue: Decimal, percent: Decimal): string {
  // Multiplication can need the significant digits of both operands. Division by 100
  // only shifts the decimal point.
  const ExactDecimal = Decimal.clone({ precision: faceValue.sd() + percent.sd() });
  return new ExactDecimal(faceValue).times(percent).div(100).toFixed();
}

/**
 * Manual-price maintenance for asset classes no live market-data provider serves —
 * today, Indonesian retail bonds/sukuk (no schedulable secondary-market feed exists;
 * see docs/data_providers.md). Read in valuePortfolio() ahead of the bond par
 * fallback (services/api/src/services/valuation.ts). Not admin-gated: maintaining a
 * price for a series you hold is a normal action, not reference-data curation — same
 * rationale as leaving `POST /instruments` open — but `instruments` is shared
 * reference data, so this changes valuation for every user holding the series.
 *
 * The input is percent-of-par (what the Indonesian secondary market actually quotes,
 * e.g. "101.35") when the instrument has a `faceValue`; the computed absolute price is
 * shown live and is what's actually sent to the API.
 */
export function InstrumentManualPriceCard({ instrument }: { instrument: Instrument }) {
  const t = useTranslations("Instrument");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();
  const uid = useId();
  const [busy, setBusy] = useState(false);

  const faceValue = new Decimal(instrument.faceValue ?? "0");
  const storedPrice = instrument.manualPrice;
  const hasFaceValue = faceValue.gt(0);
  const currentPct =
    hasFaceValue && storedPrice != null
      ? new Decimal(storedPrice).times(100).div(faceValue).toFixed()
      : "";
  const [editedPct, setEditedPct] = useState<string | null>(null);
  const pct = editedPct ?? currentPct;
  const parsedPct = pct === "" ? null : new Decimal(pct);
  const previewAbsolute =
    editedPct == null && storedPrice != null
      ? storedPrice
      : hasFaceValue && parsedPct != null
        ? absolutePrice(faceValue, parsedPct)
        : null;

  async function save() {
    if (busy || !hasFaceValue) return;
    if (previewAbsolute == null || parsedPct == null || !parsedPct.gt(0)) {
      toast.error(t("manualPriceInvalid"));
      return;
    }
    setBusy(true);
    try {
      await api.setManualPrice(instrument.id, previewAbsolute);
      router.refresh();
      toast.success(t("manualPriceSaved"));
    } catch {
      toast.error(t("manualPriceError"));
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (busy) return;
    setBusy(true);
    try {
      await api.setManualPrice(instrument.id, null);
      setEditedPct("");
      router.refresh();
      toast.success(t("manualPriceCleared"));
    } catch {
      toast.error(t("manualPriceError"));
    } finally {
      setBusy(false);
    }
  }

  if (!hasFaceValue) return null;

  return (
    <BentoBox title={t("manualPriceTitle")}>
      <p className="text-body-sm text-muted-foreground">{t("manualPriceNote")}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1 space-y-1.5">
          <Label htmlFor={`${uid}-manual-pct`}>{t("manualPricePercentLabel")}</Label>
          <NumberField
            id={`${uid}-manual-pct`}
            value={pct}
            onValueChange={setEditedPct}
            placeholder={formatGrouped("101.35", locale)}
          />
        </div>
        <Button type="button" onClick={save} disabled={busy}>
          {busy && <Spinner size="sm" />}
          {t("save")}
        </Button>
        {instrument.manualPrice != null && (
          <Button type="button" variant="ghost" onClick={clear} disabled={busy}>
            {t("manualPriceClear")}
          </Button>
        )}
      </div>
      {previewAbsolute != null && (
        <p className="text-body-sm text-muted-foreground">
          {t("manualPricePreview", {
            amount: formatMoney(previewAbsolute, instrument.currency, locale),
          })}
        </p>
      )}
      {instrument.manualPrice != null && instrument.manualPriceAt && (
        <p className="text-body-sm text-muted-foreground">
          {t("asOfLabel", {
            date: new Date(instrument.manualPriceAt).toLocaleDateString(locale, {
              year: "numeric",
              month: "short",
              day: "numeric",
            }),
          })}
        </p>
      )}
    </BentoBox>
  );
}
