"use client";

import { useLocale, useTranslations } from "next-intl";
import type { GoldReport } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { ExportCsvButton } from "@/components/export-csv-button";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { GainFigure } from "@/components/gain-figure";
import {
  ReportLeadBox,
  ReportStrip,
  type ReportFigure,
} from "@/components/reports/frame/report-slots";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { collectFxMissing } from "@/lib/fx-missing";
import { nextInstallment, sharedBuybackPrice, sortPlans } from "@/lib/reports/gold";
import { toneOf } from "@/lib/tone";
import { formatMoney, formatPercent, formatQuantity, formatSignedMoney } from "@/lib/utils";
import { GoldHoldingsTable } from "./gold-holdings-table";
import { GoldPaidOffRow, GoldPlanCard, formatPlanDate } from "./gold-plan-card";
import { GoldPayoffOverlay, GoldPlanOverlay, GoldUndoOverlay } from "./gold-plan-overlays";

/** Export CSV (STRUCTURE-reports round 7 "Exports"): one line per holding and per plan, built
 *  in the browser from the loaded report. */
export function useGoldCsv(data: GoldReport) {
  const t = useTranslations("GoldReport");
  const locale = useLocale();
  const currency = data.displayCurrency;
  return {
    filename: "gold.csv",
    label: t("exportCsv"),
    headers: [
      t("csv.kind"),
      t("csv.name"),
      t("csv.dealer"),
      t("csv.grams"),
      t("csv.cost"),
      t("csv.value"),
      t("csv.valueCurrency"),
      t("csv.stillOwed"),
      t("csv.installmentsPaid"),
      t("csv.installmentsLeft"),
      t("csv.margin"),
      t("csv.contractCurrency"),
    ],
    rows: [
      ...data.holdings.map((h) => [
        t("csv.holding"),
        h.name,
        h.market,
        h.grams,
        h.cost ?? "",
        h.fxMissing ? "" : (h.value ?? ""),
        currency,
        "",
        "",
        "",
        "",
        "",
      ]),
      ...data.plans.map((p) => [
        t("csv.plan"),
        t("planTitle", { grams: formatQuantity(Number(p.grams), "grams", locale) }),
        p.provider ?? "",
        p.grams,
        "",
        p.fxMissing ? "" : (p.value ?? ""),
        currency,
        p.outstandingTotal,
        p.paidCount,
        p.remainingCount,
        p.marginTotal,
        p.currency,
      ]),
    ],
  };
}

/** The header's Export CSV: an icon on phones, the labelled button from 760px. */
export function GoldExportAction({ data }: { data: GoldReport }) {
  const csv = useGoldCsv(data);
  return (
    <>
      <ExportCsvButton iconOnly className="tab:hidden" {...csv} />
      <ExportCsvButton className="hidden tab:inline-flex" {...csv} />
    </>
  );
}

/**
 * The Gold report (`/reports/gold`, STRUCTURE-reports round 6 "Gold: one list of plans"): the
 * strip with the buyback value as lead, the holdings table with its total row as the lead box,
 * then the purchase plans as one column of identical cards (open first; finished plans fold to
 * one row each), and beside them how gold is valued and what the plan actions do. A plan's
 * schedule, pay off early and undo payoff open in the report overlay (`?plan=`, `?payoff=`,
 * `?undo=`).
 */
export function GoldReportView({ data }: { data: GoldReport }) {
  const t = useTranslations("GoldReport");
  const locale = useLocale();
  const currency = data.displayCurrency;
  const m = (n: number | string) => formatMoney(Number(n), currency, locale);
  const unrealized = Number(data.totals.unrealized);
  const measuredCost = Number(data.totals.measuredCost);
  const { open, finished } = sortPlans(data.plans);
  const price = sharedBuybackPrice(data.holdings);
  const next = nextInstallment(open);
  const owedEntries = Object.entries(data.totals.outstandingTotalByCurrency ?? {}).filter(
    ([, v]) => Number(v) !== 0,
  );
  const outstanding = owedEntries.map(([c, v]) => formatMoney(Number(v), c, locale)).join(" · ");
  const sameCurrency = owedEntries.length > 0 && owedEntries.every(([c]) => c === currency);
  const priceTime =
    price?.asOf && Number.isFinite(Date.parse(price.asOf))
      ? new Intl.DateTimeFormat(locale, {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "UTC",
        }).format(new Date(price.asOf))
      : null;
  const latestPayoff = finished
    .map((p) => p.closedAt)
    .filter((d): d is string => d !== null)
    .sort()
    .pop();

  // Without a plan the plan figures would all read 0: the strip then carries weight and price.
  const gramsFigure: ReportFigure = {
    key: "grams",
    label: t("statGrams"),
    value: formatQuantity(Number(data.totals.grams), "grams", locale),
    sub: t("holdingsCount", { count: data.holdings.length }),
  };
  const priceFigure: ReportFigure = {
    key: "price",
    label: t("statPrice"),
    value: price ? formatMoney(Number(price.price), price.currency, locale) : "—",
    sub: price ? t("statPriceSub") : t("statPriceVaries"),
  };
  const owedFigure: ReportFigure = {
    key: "owed",
    label: t("statOutstanding"),
    value: outstanding || "—",
    sub: !outstanding
      ? t("statOutstandingNone")
      : !sameCurrency && data.totals.outstandingDisplay != null
        ? t("statOutstandingAbout", { amount: m(data.totals.outstandingDisplay) })
        : undefined,
  };
  const openFigure: ReportFigure = {
    key: "open",
    label: t("statOpenPlans"),
    value: open.length,
    sub: next ? t("statNext", { date: formatPlanDate(next, locale) }) : undefined,
  };
  const finishedFigure: ReportFigure = {
    key: "finished",
    label: t("statPaidOff"),
    value: finished.length,
    sub: latestPayoff
      ? t("statPaidOffLatest", { date: formatPlanDate(latestPayoff, locale) })
      : undefined,
  };

  return (
    <>
      <FxMissingBanner currencies={collectFxMissing(data)} />

      <ReportStrip
        label={t("stripLabel")}
        lead={{
          key: "value",
          label: t("statValue"),
          value: m(data.totals.value),
          sub:
            measuredCost > 0 ? (
              <GainFigure
                layout="inline"
                amount={formatSignedMoney(unrealized, currency, locale)}
                pct={formatPercent(unrealized / measuredCost, locale)}
                tone={toneOf(unrealized)}
                basis="cost"
                amountClassName="font-medium"
                pctClassName="font-medium"
              />
            ) : data.holdings.length > 0 && data.holdings.every((h) => h.fxMissing) ? (
              t("noMeasuredGainFx")
            ) : (
              t("noMeasuredGain")
            ),
        }}
        figures={
          data.plans.length === 0
            ? [gramsFigure, priceFigure]
            : [gramsFigure, priceFigure, owedFigure, openFigure, finishedFigure]
        }
      />

      <SettingsColumns
        sideTwoUp
        main={
          <>
            {data.holdings.length > 0 && (
              <ReportLeadBox
                id="holdings"
                title={t("holdingsTitle")}
                description={t("holdingsSubtitle")}
              >
                <GoldHoldingsTable
                  holdings={data.holdings}
                  plans={data.plans}
                  totals={data.totals}
                  displayCurrency={currency}
                  locale={locale}
                />
              </ReportLeadBox>
            )}

            {data.plans.length > 0 && (
              <section className="grid min-w-0 gap-3" aria-labelledby="gold-plans">
                <div className="flex flex-wrap items-baseline gap-x-3 px-1 pt-2">
                  <h2 id="gold-plans" className="text-heading font-medium">
                    {t("plansTitle")}
                  </h2>
                  <p className="text-body-sm text-muted-foreground">
                    {t("plansSummary", { open: open.length, finished: finished.length })}
                  </p>
                </div>
                {open.map((p) => (
                  <GoldPlanCard
                    key={p.loanId}
                    plan={p}
                    displayCurrency={currency}
                    locale={locale}
                  />
                ))}
                {finished.map((p) => (
                  <GoldPaidOffRow key={p.loanId} plan={p} locale={locale} />
                ))}
              </section>
            )}
          </>
        }
        side={
          <>
            <BentoBox title={t("valuedTitle")} tone="side" wrapTitle>
              <p className="text-body-sm text-muted-foreground">
                {price
                  ? priceTime
                    ? t("valuedBodyPriceAt", {
                        price: formatMoney(Number(price.price), price.currency, locale),
                        time: priceTime,
                      })
                    : t("valuedBodyPrice", {
                        price: formatMoney(Number(price.price), price.currency, locale),
                      })
                  : t("valuedBody")}
              </p>
              {data.plans.length > 0 && (
                <p className="text-body-sm text-muted-foreground">{t("valuedPlansBody")}</p>
              )}
            </BentoBox>
            {data.plans.length > 0 && (
              <BentoBox title={t("plansSideTitle")} tone="side" wrapTitle>
                <p className="text-body-sm text-muted-foreground">{t("plansSideBody")}</p>
              </BentoBox>
            )}
          </>
        }
      />

      <GoldPlanOverlay plans={data.plans} displayCurrency={currency} />
      <GoldPayoffOverlay plans={data.plans} />
      <GoldUndoOverlay plans={data.plans} />
    </>
  );
}
