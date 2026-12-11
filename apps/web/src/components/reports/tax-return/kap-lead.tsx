"use client";

import { ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { TaxYearSummaryEntry } from "@portfolio/api-client";
import { ReportDetailLink, ReportDetailOverlay } from "@/components/reports/frame/report-detail";
import { ReportLeadBox } from "@/components/reports/frame/report-slots";
import { KvRows, type KvRow } from "@/components/tax/tax-cards";
import { ownValue } from "@/components/reports/tax/tax-withheld";
import {
  HOW_PARAM,
  KAP_FORM_LABEL,
  KAP_GROUPS,
  formAmount,
  kapLineOf,
  type KapGroup,
  type KapLine,
} from "@/lib/reports/tax-return";
import type { TaxReturnInstrument } from "@/lib/server-api/tax-return";
import { formatMoney } from "@/lib/utils";
import { CopyFigureButton } from "./copy-figure-button";

type Entry = TaxYearSummaryEntry & { regime: "DE" };

/** The meaning of each line, the row's label (a closed map: every key is checked at build). */
function useLineLabels(): Record<KapLine, string> {
  const t = useTranslations("TaxReturn.lines");
  return {
    capitalIncome: t("capitalIncome"),
    stockGains: t("stockGains"),
    lossesExcludingStocks: t("lossesExcludingStocks"),
    stockLosses: t("stockLosses"),
    allowanceUsed: t("allowanceUsed"),
    kapitalertragsteuer: t("kapitalertragsteuer"),
    solidaritaetszuschlag: t("solidaritaetszuschlag"),
    kirchensteuer: t("kirchensteuer"),
    foreignTaxCreditable: t("foreignTaxCreditable"),
  };
}

export { useLineLabels };

const ROW =
  "grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 border-t border-line py-2 tab:grid-cols-[minmax(0,1fr)_auto_auto_auto]";

/**
 * The lead of the tax-return figures: the lines of Anlage KAP for one person and year, grouped
 * as the form asks (income and gains, losses, allowance, tax withheld in Germany, foreign tax).
 * Each row: the meaning, the form's own line label under it, the API's `filing` amount, a copy
 * button and "How this is built", which opens the line's parts in the side overlay
 * (`?how=<holder>~<line>`). The foreign tax the bank already credited is in no source document,
 * so that row says "Not known" and why.
 */
export function KapLead({
  entry,
  name,
  holderKey,
  showName,
  instruments,
}: {
  entry: Entry;
  /** The person's name ("" when the lookup failed). */
  name: string;
  holderKey: string;
  /** Say whose figures these are in the overlay (the page has several people). */
  showName: boolean;
  instruments: Readonly<Record<string, TaxReturnInstrument>>;
}) {
  const t = useTranslations("TaxReturn");
  const td = useTranslations("Tax.drill");
  const locale = useLocale();
  const { summary: s, year, currency } = entry;
  const money = (n: string) => formatMoney(Number(n), currency, locale);
  const labels = useLineLabels();
  const groupLabels: Record<KapGroup, string> = {
    income: t("groups.income"),
    losses: t("groups.losses"),
    allowance: t("groups.allowance"),
    withheld: t("groups.withheld"),
    foreign: t("groups.foreign"),
  };
  const who = name || t("person");
  const findLine = (v: string) => kapLineOf(ownValue(v, holderKey));

  return (
    <ReportLeadBox
      title={t("lead.title", { year })}
      description={t("lead.desc", { name: who, currency })}
    >
      {KAP_GROUPS.map(({ group, lines }) => (
        <section key={group} aria-label={groupLabels[group]} className="grid min-w-0">
          <h3 className="pb-1.5 text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
            {groupLabels[group]}
          </h3>
          {lines.map((line) => (
            <div key={line} className={ROW} data-kap-line={line}>
              <span className="grid min-w-0">
                <span className="font-medium">{labels[line]}</span>
                <span className="text-body-sm text-muted-foreground" lang="de">
                  {KAP_FORM_LABEL[line] === labels[line] ? t("sameOnForm") : KAP_FORM_LABEL[line]}
                </span>
              </span>
              <span className="tabular whitespace-nowrap text-right text-lg font-medium">
                {money(s.filing[line])}
              </span>
              <CopyFigureButton value={formAmount(s.filing[line])} label={labels[line]} />
              <ReportDetailLink
                param={HOW_PARAM}
                value={`${holderKey}~${line}`}
                aria-label={t("howFor", { label: labels[line] })}
                className="col-span-full -mx-1 inline-flex min-h-hit items-center gap-1 justify-self-start rounded-sm px-1 text-body-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring tab:col-span-1 tab:justify-self-end"
              >
                {t("how")}
                <ChevronRight aria-hidden className="size-4" />
              </ReportDetailLink>
            </div>
          ))}
          {group === "foreign" && (
            <div
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-t border-line py-2"
              data-testid="kap-bank-credited"
            >
              <span className="font-medium">{td("bankCredited")}</span>
              <span className="font-medium text-muted-foreground">{td("notKnown")}</span>
              <span className="col-span-full text-body-sm text-muted-foreground">
                {t("bankCreditedWhy")}
              </span>
            </div>
          )}
        </section>
      ))}

      <ReportDetailOverlay
        param={HOW_PARAM}
        title={(v) => {
          const line = findLine(v);
          return line ? labels[line] : "";
        }}
        description={(v) => {
          const line = findLine(v);
          if (!line) return null;
          const parts = [String(year), KAP_FORM_LABEL[line]];
          return (showName ? [who, ...parts] : parts).join(" · ");
        }}
      >
        {(v) => {
          const line = findLine(v);
          if (!line) return null;
          return (
            <HowBuilt
              line={line}
              label={labels[line]}
              entry={entry}
              money={money}
              instruments={instruments}
            />
          );
        }}
      </ReportDetailOverlay>
    </ReportLeadBox>
  );
}

/**
 * The parts of one line, each the summary's own figure (docs/tax.md "Year summary"): what the
 * line is built from, before and after Teilfreistellung where that applies, and the
 * Teilfreistellung per instrument for capital income. Nothing is subtracted here: a figure the
 * API does not give is not shown.
 */
export function HowBuilt({
  line,
  label,
  entry,
  money,
  instruments,
}: {
  line: KapLine;
  /** The line's meaning, for the copy button's name. */
  label: string;
  entry: Entry;
  money: (n: string) => string;
  instruments: Readonly<Record<string, TaxReturnInstrument>>;
}) {
  const t = useTranslations("TaxReturn.howParts");
  const locale = useLocale();
  const { summary: s, allowanceUsage: a } = entry;
  const W = s.withheld;
  const total = W.transactions.itemised + W.transactions.notItemised;
  const coverage =
    W.transactions.notItemised > 0
      ? t("coverageSome", { itemised: W.transactions.itemised, total })
      : t("coverageAll");
  const carried = (n: string) => (Number(n) > 0 ? t("carried", { amount: money(n) }) : undefined);

  let rows: KvRow[] = [];
  let note: string | null = null;
  switch (line) {
    case "capitalIncome":
      rows = [
        { label: t("stockGains"), value: money(s.disposals.stock.afterPartialExemption.gains) },
        {
          label: t("generalGains"),
          value: money(s.disposals.general.afterPartialExemption.gains),
          sub: t("beforePe", { amount: money(s.disposals.general.gross.gains) }),
        },
        { label: t("dividends"), value: money(s.income.dividends) },
        { label: t("distributions"), value: money(s.income.distributions) },
        { label: t("interest"), value: money(s.income.interest) },
        { label: t("coupons"), value: money(s.income.coupons) },
        {
          label: t("incomeAfterPe"),
          value: money(s.income.totalAfterPartialExemption),
          sub: t("grossAmount", { amount: money(s.income.totalGross) }),
        },
        { label: t("vorabBooked"), value: money(s.vorabpauschale.booked) },
        {
          label: t("vorabEstimated"),
          value: money(s.vorabpauschale.estimated),
          sub: Number(s.vorabpauschale.estimated) > 0 ? t("vorabEstimatedSub") : undefined,
        },
        {
          label: t("vorabAfterPe"),
          value: money(s.vorabpauschale.netAfterPartialExemption),
          sub: t("beforePe", { amount: money(s.vorabpauschale.net) }),
        },
      ];
      note = t("notes.capitalIncome");
      break;
    case "stockGains":
      rows = [
        {
          label: t("stockGains"),
          value: money(s.disposals.stock.afterPartialExemption.gains),
          sub: t("noPe"),
        },
      ];
      note = t("notes.stockGains");
      break;
    case "lossesExcludingStocks":
      rows = [
        { label: t("generalLosses"), value: money(s.disposals.general.gross.losses) },
        {
          label: t("afterPe"),
          value: money(s.disposals.general.afterPartialExemption.losses),
        },
      ];
      note = t("notes.lossesExcludingStocks");
      break;
    case "stockLosses":
      rows = [
        { label: t("stockLosses"), value: money(s.disposals.stock.afterPartialExemption.losses) },
      ];
      note = t("notes.stockLosses");
      break;
    case "allowanceUsed":
      rows = [
        {
          label: t("potStockUsed"),
          value: money(s.pots.stock.used),
          sub: carried(s.pots.stock.carryForwardApplied),
        },
        {
          label: t("potGeneralUsed"),
          value: money(s.pots.general.used),
          sub: carried(s.pots.general.carryForwardApplied),
        },
        {
          label: t("allowance"),
          value: money(a.allowanceAnnual),
          sub: t("allowanceLeft", { amount: money(a.remaining) }),
        },
      ];
      note = t("notes.allowanceUsed");
      break;
    case "kapitalertragsteuer":
    case "solidaritaetszuschlag":
    case "kirchensteuer":
      rows = [
        { label: t("withheldItemised"), value: money(W[line]) },
        {
          label: t("withheldNotItemised"),
          value: money(W.notItemised),
          sub: t("withheldNotItemisedSub"),
        },
      ];
      note = t("notes.withheld", { coverage });
      break;
    case "foreignTaxCreditable":
      rows = [
        { label: t("foreignWithheld"), value: money(s.foreignTax.withheld) },
        {
          label: t("foreignCreditable"),
          value: money(s.foreignTax.creditableBeforeCap),
          sub: t("foreignCreditableSub"),
        },
        {
          label: t("foreignCredited"),
          value: money(s.foreignTax.credited),
          sub: Number(s.foreignTax.credited) > 0 ? undefined : t("foreignCreditedNone"),
        },
      ];
      note = t("notes.foreign");
      break;
  }

  // The API orders these by instrument id, which means nothing to the reader and differs per
  // database: list them by the symbol shown, unresolved ones last, the id only as a tie-break.
  const symbolOf = (id: string) => instruments[id]?.symbol;
  const pe =
    line === "capitalIncome"
      ? [...s.partialExemption.byInstrument].sort((a, b) => {
          const sa = symbolOf(a.instrumentId);
          const sb = symbolOf(b.instrumentId);
          if (sa !== sb) {
            if (sa === undefined) return 1;
            if (sb === undefined) return -1;
            const bySymbol = sa.localeCompare(sb, locale);
            if (bySymbol !== 0) return bySymbol;
          }
          return a.instrumentId < b.instrumentId ? -1 : a.instrumentId > b.instrumentId ? 1 : 0;
        })
      : [];
  const pct = (rate: string) =>
    (Number(rate) * 100).toLocaleString(locale, { maximumFractionDigits: 2 });

  return (
    <>
      <div className="flex items-end justify-between gap-3">
        <div className="grid gap-0.5">
          <span className="text-body-sm text-muted-foreground">{t("onForm")}</span>
          <span className="tabular text-display font-light">{money(s.filing[line])}</span>
        </div>
        {/* Copy from here too: and the scrolling body always holds something focusable. */}
        <CopyFigureButton value={formAmount(s.filing[line])} label={label} />
      </div>
      <KvRows rows={rows} />
      {pe.length > 0 && (
        <section aria-label={t("peTitle")} className="grid">
          <h3 className="pb-1.5 text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
            {t("peTitle")}
          </h3>
          <KvRows
            rows={pe.map((p) => {
              const ins = instruments[p.instrumentId];
              const parts = [
                Number(p.disposals) > 0 && t("peSales", { amount: money(p.disposals) }),
                Number(p.income) > 0 && t("peIncome", { amount: money(p.income) }),
                Number(p.vorabpauschale) > 0 && t("peVorab", { amount: money(p.vorabpauschale) }),
              ].filter(Boolean);
              return {
                label: `${ins ? ins.symbol : t("unknownInstrument")} · ${pct(p.rate)}%`,
                value: money(p.total),
                sub: parts.join(" · ") || undefined,
              };
            })}
          />
          <p className="pt-2 text-body-sm text-muted-foreground">
            {t("peTotal", { amount: money(s.partialExemption.total) })}
          </p>
        </section>
      )}
      {note && <p className="text-body-sm text-muted-foreground">{note}</p>}
    </>
  );
}
