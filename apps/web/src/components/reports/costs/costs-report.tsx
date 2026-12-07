"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { FeesReport, Transaction } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { DepotName, depotCodesById } from "@/components/transactions-table/row-parts";
import { ReportDetailLink, ReportDetailOverlay } from "@/components/reports/frame/report-detail";
import {
  ReportBreakdown,
  ReportBreakdowns,
  ReportLeadBox,
  ReportLedger,
  ReportStrip,
} from "@/components/reports/frame/report-slots";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import {
  FEE_KINDS,
  amount,
  firstCostYear,
  largestKind,
  sortedInstruments,
  yearRow,
} from "@/lib/reports/costs";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { cn, formatMoney, formatPercentUnsigned } from "@/lib/utils";
import { CostsPerYearChart } from "./costs-per-year-chart";
import { CostTransactionOverlay, CostsLedgerRows, type LedgerDepot } from "./costs-ledger";
import { useCostsLabels } from "./use-costs-labels";
import { KindBar, KindLegend, KindSwatch } from "./kind-bar";

/** Instruments listed in the box before "Show all". */
export const TOP_INSTRUMENTS = 10;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** A depot as the Costs report names it (codes are assigned over the full list). */
export interface CostsDepot {
  id: string;
  name: string;
  accountHolderId: string | null;
  country: string | null;
}

/**
 * The Costs report (`/reports/costs`, STRUCTURE-reports round 7 §2): what investing cost.
 *
 * - Strip: this year's costs stacked by kind, lifetime, the trading cost share, the largest kind
 *   and the amount traded this year.
 * - Lead: costs per year stacked by kind, with each year's cost share.
 * - Breakdowns for the chosen year (`?year=`, lifetime with "All years"): by depot, by currency
 *   (unconverted) and by instrument (top 10, the rest in the `?all=instruments` overlay).
 * - Side: what is not included and what each kind is.
 * - Ledger: the chosen year's transactions that carried a cost, each opening `?tx=`.
 *
 * Every figure is the fees report's (`GET …/fees`); costs are neutral steps, never red.
 */
export function CostsReport({
  report,
  rows,
  rowsTotal,
  scopeDepots,
  depots: depotList,
  withCodes = true,
  instruments,
  year,
  currentYear,
}: {
  report: FeesReport;
  /** The chosen year's cost rows, newest first; null when the list could not be read. */
  rows: Transaction[] | null;
  rowsTotal: number;
  /** The scope's depots (the by-depot box lists `byPortfolio`, named from here). */
  scopeDepots: CostsDepot[];
  /** Every depot, so a depot's code is the same as on every other page. */
  depots: CostsDepot[];
  withCodes?: boolean;
  instruments: Record<string, { symbol: string; name: string }>;
  /** The breakdowns' and ledger's year; null = lifetime. */
  year: number | null;
  currentYear: number;
}) {
  const t = useTranslations("CostsReport");
  const labels = useCostsLabels();
  const locale = useLocale();
  const cur = report.currency;
  const m = (n: number, currency = cur) => formatMoney(n, currency, locale);
  const pct = (s: string | number) => formatPercentUnsigned(Number(s), locale);

  const depots = useMemo(() => {
    const codes = withCodes ? depotCodesById(depotList) : new Map<string, DepotCodeValue>();
    return new Map<string, LedgerDepot>(
      depotList.map((d) => [d.id, { name: d.name, code: codes.get(d.id) }]),
    );
  }, [depotList, withCodes]);
  const scopeNames = new Map(scopeDepots.map((d) => [d.id, d.name]));

  const fxMissing = useMemo(
    () =>
      new Set([
        ...report.fxMissingCurrencies,
        ...report.byCurrency.filter((c) => c.fxMissing).map((c) => c.currency),
      ]),
    [report],
  );
  const period = year == null ? t("periodLifetime") : String(year);

  // --- Strip: this year, lifetime, share, largest kind, traded.
  const thisYear = yearRow(report, currentYear);
  const since = firstCostYear(report);
  const largest = largestKind(report.total);
  const lifetimeShare = report.tradingCostShare == null ? "—" : pct(report.tradingCostShare);
  const thisYearTotals = thisYear ?? {
    order: "0",
    savingsPlan: "0",
    account: "0",
    financing: "0",
    other: "0",
    total: "0",
  };

  // --- Breakdowns.
  const depotRows = [...report.byPortfolio].sort((a, b) => amount(b.total) - amount(a.total));
  const maxDepot = Math.max(0, ...depotRows.map((d) => amount(d.total)));
  const instrumentRows = sortedInstruments(report.byInstrument);
  const named = instrumentRows.filter((r) => r.instrumentId !== null);
  const needsOverlay = named.length > TOP_INSTRUMENTS;
  // The no-instrument row (account fees) stays last in the box too; the counts are of
  // instruments only, so "top 10 of 12" and "Show all 12" agree.
  const noInstrument = instrumentRows.filter((r) => r.instrumentId === null);
  const boxInstruments = needsOverlay
    ? [...named.slice(0, TOP_INSTRUMENTS), ...noInstrument]
    : instrumentRows;
  const maxInstrument = Math.max(0, ...instrumentRows.map((r) => amount(r.total)));
  const missingInCurrency = report.byCurrency.filter((c) => c.fxMissing).map((c) => c.currency);

  const instrumentRow = (r: FeesReport["byInstrument"][number]) => {
    const meta = r.instrumentId ? instruments[r.instrumentId] : null;
    return (
      <li
        key={r.instrumentId ?? "none"}
        className="grid gap-1.5 border-t border-line py-2 first:border-t-0"
      >
        <span className="flex min-w-0 items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 font-medium">
              {r.instrumentId === null ? t("noInstrument") : (meta?.symbol ?? "—")}
            </span>
            <span className="truncate text-body-sm text-muted-foreground">
              {r.instrumentId === null
                ? t("noInstrumentSub")
                : (meta?.name ?? t("unknownInstrument"))}
            </span>
          </span>
          <span className="tabular shrink-0">{m(amount(r.total))}</span>
        </span>
        <KindBar totals={r} scale={maxInstrument > 0 ? amount(r.total) / maxInstrument : 0} />
      </li>
    );
  };

  const breakdownEmpty = (
    <p className="text-body-sm text-muted-foreground">
      {t("breakdownEmpty", { year: year == null ? "all" : String(year) })}
    </p>
  );

  return (
    <>
      <FxMissingBanner currencies={[...fxMissing]} />

      <ReportStrip
        label={t("stripLabel")}
        lead={{
          key: "this-year",
          label: t("figThisYear"),
          value: m(amount(thisYearTotals.total)),
          sub: (
            <span className="grid gap-2 pt-1">
              <KindBar totals={thisYearTotals} className="max-w-xs" />
              <span>
                {t("thisYearSub", {
                  trading: m(amount(thisYearTotals.order) + amount(thisYearTotals.savingsPlan)),
                  financing: m(amount(thisYearTotals.financing)),
                  account: m(amount(thisYearTotals.account) + amount(thisYearTotals.other)),
                })}
              </span>
            </span>
          ),
        }}
        figures={[
          {
            key: "lifetime",
            label: t("figLifetime"),
            value: m(amount(report.total.total)),
            sub: since == null ? t("lifetimeNone") : t("lifetimeSince", { year: since }),
          },
          {
            key: "share",
            label: t("figShare"),
            value: thisYear?.tradingCostShare == null ? "—" : pct(thisYear.tradingCostShare),
            sub:
              thisYear?.tradingCostShare == null
                ? t("shareNoneSub", { share: lifetimeShare })
                : t("shareSub", { traded: m(amount(thisYear.traded.total)), share: lifetimeShare }),
          },
          {
            key: "largest",
            label: t("figLargest"),
            value: largest ? labels.kind[largest.kind] : "—",
            sub: largest
              ? t("largestSub", {
                  amount: m(largest.amount),
                  share: largest.share == null ? "—" : pct(largest.share),
                })
              : t("largestNone"),
          },
          {
            key: "traded",
            label: t("figTraded"),
            value: m(amount(thisYear?.traded.total ?? "0")),
            sub: t("tradedSub", {
              buys: m(amount(thisYear?.traded.buys ?? "0")),
              sells: m(amount(thisYear?.traded.sells ?? "0")),
            }),
          },
        ]}
      />

      <SettingsColumns
        sideTwoUp
        main={
          <>
            <ReportLeadBox title={t("perYearTitle")} description={t("perYearDesc")}>
              <KindLegend
                label={t("perYearLegend")}
                kinds={FEE_KINDS.map((kind, index) => ({ kind, index, name: labels.kind[kind] }))}
              />
              <CostsPerYearChart report={report} currentYear={currentYear} />
              <p className="text-body-sm text-muted-foreground">{t("perYearNote")}</p>
            </ReportLeadBox>

            <ReportBreakdowns>
              <ReportBreakdown title={t("byDepotTitle")}>
                <p className="-mt-2 text-body-sm text-muted-foreground">
                  {t("depotDesc", { period })}
                </p>
                <ul className="grid" data-testid="costs-by-depot">
                  {depotRows.map((d) => {
                    const total = amount(d.total);
                    const depot = depots.get(d.portfolioId);
                    const name = depot?.name ?? scopeNames.get(d.portfolioId) ?? "—";
                    return (
                      <li
                        key={d.portfolioId}
                        className="grid gap-1.5 border-t border-line py-2 first:border-t-0"
                      >
                        <span className="flex min-w-0 items-center justify-between gap-3">
                          <DepotName name={name} code={depot?.code} className="text-body" />
                          <span
                            className={cn(
                              "tabular shrink-0",
                              total === 0 && "text-body-sm text-muted-foreground",
                            )}
                          >
                            {total === 0 ? t("nothingPaid") : m(total)}
                          </span>
                        </span>
                        {total !== 0 && (
                          <KindBar totals={d} scale={maxDepot > 0 ? total / maxDepot : 0} />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </ReportBreakdown>

              <ReportBreakdown title={t("byCurrencyTitle")}>
                <p className="-mt-2 text-body-sm text-muted-foreground">
                  {t("currencyDesc", { period })}
                </p>
                {report.byCurrency.length === 0 ? (
                  breakdownEmpty
                ) : (
                  <ul className="grid" data-testid="costs-by-currency">
                    {report.byCurrency.map((c) => (
                      <li
                        key={c.currency}
                        className="flex min-h-hit items-center justify-between gap-3 border-t border-line first:border-t-0"
                      >
                        <span className="flex items-center gap-2">
                          <span className="font-medium">{c.currency}</span>
                          {c.fxMissing && (
                            <span className="rounded-pill px-2 text-body-sm text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
                              {t("noRate")}
                            </span>
                          )}
                        </span>
                        <span className="tabular">{m(amount(c.total), c.currency)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {missingInCurrency.length > 0 && (
                  <p className="text-body-sm text-muted-foreground">
                    {t("currencyNotInTotals", { currencies: missingInCurrency.join(", ") })}
                  </p>
                )}
              </ReportBreakdown>

              <ReportBreakdown
                title={t("byInstrumentTitle")}
                className="tab:col-span-2"
                aside={
                  needsOverlay ? (
                    <ReportDetailLink
                      param="all"
                      value="instruments"
                      className={cn(
                        "inline-flex min-h-hit items-center rounded-sm text-body-sm font-semibold uppercase tracking-label hover:underline",
                        FOCUS,
                      )}
                    >
                      {t("showAll", { count: named.length })}
                    </ReportDetailLink>
                  ) : undefined
                }
              >
                <p className="-mt-2 text-body-sm text-muted-foreground">
                  {needsOverlay
                    ? t("instrumentDescTop", {
                        period,
                        shown: TOP_INSTRUMENTS,
                        count: named.length,
                      })
                    : t("instrumentDesc", { period })}
                </p>
                {instrumentRows.length === 0 ? (
                  breakdownEmpty
                ) : (
                  <ul className="grid" data-testid="costs-by-instrument">
                    {boxInstruments.map(instrumentRow)}
                  </ul>
                )}
              </ReportBreakdown>
            </ReportBreakdowns>
          </>
        }
        side={
          <>
            <BentoBox title={t("notIncludedTitle")} tone="side" wrapTitle>
              <p className="text-body-sm text-muted-foreground">{t("notIncludedIntro")}</p>
              <ul className="grid list-disc gap-1 pl-5 text-body-sm">
                {report.notIncluded.map((k) => (
                  <li key={k}>{labels.notIncluded[k] ?? k}</li>
                ))}
              </ul>
            </BentoBox>
            <BentoBox title={t("kindsTitle")} tone="side" wrapTitle>
              <dl className="grid gap-2">
                {FEE_KINDS.map((kind, index) => (
                  <div key={kind} className="grid gap-0.5">
                    <dt className="flex items-center gap-2 font-medium">
                      <KindSwatch index={index} />
                      {labels.kind[kind]}
                    </dt>
                    <dd className="pl-4.5 text-body-sm text-muted-foreground">
                      {labels.kindDef[kind]}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-body-sm text-muted-foreground">{t("taxNote")}</p>
            </BentoBox>
          </>
        }
      />

      <ReportLedger id="costs-ledger" title={t("ledgerTitle")}>
        {rows === null ? (
          <p className="text-body-sm text-muted-foreground">{t("ledgerUnavailable")}</p>
        ) : rows.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">
            {t("ledgerEmpty", { year: year == null ? "all" : String(year) })}
          </p>
        ) : (
          <>
            <CostsLedgerRows
              period={period}
              total={rowsTotal}
              rows={rows}
              depots={depots}
              withYear={year == null}
            />
            {rows.length < rowsTotal && (
              <p className="text-body-sm text-muted-foreground">
                {t("ledgerCapped", { loaded: rows.length })}
              </p>
            )}
            <p className="text-body-sm text-muted-foreground">{t("ledgerNote")}</p>
          </>
        )}
      </ReportLedger>

      {rows && <CostTransactionOverlay rows={rows} depots={depots} />}
      <ReportDetailOverlay
        param="all"
        title={() => t("allInstrumentsTitle")}
        description={() =>
          t("allInstrumentsDesc", {
            period,
            count: named.length,
            fees: noInstrument.length > 0 ? "yes" : "no",
          })
        }
      >
        {(v) =>
          v === "instruments" && instrumentRows.length > 0 ? (
            <ul className="grid" data-testid="costs-all-instruments">
              {instrumentRows.map(instrumentRow)}
            </ul>
          ) : null
        }
      </ReportDetailOverlay>
    </>
  );
}
