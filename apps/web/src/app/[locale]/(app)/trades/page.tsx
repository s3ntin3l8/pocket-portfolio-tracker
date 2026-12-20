import type { Trade } from "@portfolio/api-client";
import { DataState } from "@/components/data-state";
import { retryAfterOf } from "@/lib/data-status";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ScrollText } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import {
  ReportBreakdown,
  ReportBreakdowns,
  ReportLeadBox,
  ReportLedger,
  ReportStrip,
} from "@/components/reports/frame/report-slots";
import {
  RealizedIncomeChart,
  RealizedIncomeLegend,
} from "@/components/reports/trades/realized-income-chart";
import {
  RealizedByDepot,
  type RealizedDepotMeta,
} from "@/components/reports/trades/realized-by-depot";
import { depotCodesById } from "@/lib/holdings-map/depot-code";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { BentoBox } from "@/components/holdings/bento-box";
import { KvRows } from "@/components/insights/kv-rows";
import { ExportCsvButton } from "@/components/export-csv-button";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { TradesTable } from "@/components/trades-table";
import { TradeMethodToggle } from "@/components/trade-method-toggle";
import { TradesPageCommands } from "@/components/trades-page-commands";
import { loadTrades, loadPreferences, loadPortfolioList } from "@/lib/server-api";
import { gainLossBarClass, gainLossTextClass } from "@/lib/reports/report-colour";
import { formatMoney, formatPercentUnsigned, formatSignedMoney, cn } from "@/lib/utils";

type Method = "average" | "fifo";

const TIMING = typeof process !== "undefined" && process.env?.TIMING_ENABLED === "true";

/**
 * Reports › Realized P&L (`/trades`, STRUCTURE-reports "Realized P&L"): the headline strip,
 * realized and income per year as the lead box, wins and losses as a breakdown, the cost
 * method and caveats in the side column, and the trades ledger last. A trade's details open in
 * the shared report details overlay (`?trade=`).
 *
 * Every figure is the trade log's own (`/networth/trades` or the portfolio's): the strip and
 * the ledger's totals are `totalReturn` / `totalRealized` / `totalDividends` / `winRate`, the
 * chart is `realizedByYear` beside `dividendsByYear`. Only the wins/losses split and the best
 * and worst trade are read off the closed rows, which the API gives no total for.
 */
export default async function TradesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ method?: string }>;
}) {
  // eslint-disable-next-line react-hooks/purity
  const t0 = TIMING ? performance.now() : 0;
  const { locale } = await params;
  const { method: methodParam } = await searchParams;
  const method: Method = methodParam === "fifo" ? "fifo" : "average";
  setRequestLocale(locale);
  const t = await getTranslations("Trades");
  const te = await getTranslations("Empty");

  // Cost basis is a single global preference (Settings › Investing). loadTrades needs it, so
  // the preferences fetch starts first.
  const prefs = await loadPreferences();
  const costBasis = prefs?.costBasisMode ?? "purchase_price";
  const [result, portfolios] = await Promise.all([
    loadTrades(method, costBasis),
    loadPortfolioList(),
  ]);

  if (TIMING) {
    // eslint-disable-next-line react-hooks/purity
    const durationMs = performance.now() - t0;
    console.log(
      JSON.stringify({
        level: "info",
        msg: `[timing] TradesPage data fetch`,
        durationMs: Math.round(durationMs * 100) / 100,
      }),
    );
  }

  const log = result.status === "ok" ? result.data : null;
  const currency = log?.displayCurrency ?? "IDR";
  const money = (n: string | number) => formatMoney(Number(n), currency, locale);
  const signed = (n: string | number) => formatSignedMoney(Number(n), currency, locale);
  const methodLabel = method === "fifo" ? t("methodFifo") : t("methodAverage");

  const frame = (children: React.ReactNode, actions?: React.ReactNode) => (
    <ReportFrame
      title={t("title")}
      subtitle={t("subtitle")}
      controls={
        log ? (
          <TradeMethodToggle
            current={method}
            labelAverage={t("methodAverage")}
            labelFifo={t("methodFifo")}
            aria-label={t("methodGroup")}
          />
        ) : undefined
      }
      actions={actions}
    >
      {children}
    </ReportFrame>
  );

  if (result.status !== "ok" && result.status !== "empty") {
    return frame(<DataState status={result.status} retryAfter={retryAfterOf(result)} />);
  }

  const excluded = log?.excludedForFx ?? [];

  if (!log || (log.trades.length === 0 && excluded.length === 0)) {
    return frame(
      <EmptyState
        headingLevel={2}
        icon={ScrollText}
        title={result.status === "empty" ? te("noPortfolioTitle") : t("emptyTitle")}
        description={result.status === "empty" ? te("noPortfolioBody") : t("emptyBody")}
      />,
    );
  }

  const thisYear = new Date().getFullYear();
  const realizedThisYear = log.realizedByYear.find((r) => r.year === thisYear)?.amount ?? null;

  const byDepot = log.realizedByPortfolio ?? [];
  const depotCodes = depotCodesById(portfolios);
  const depots: Record<string, RealizedDepotMeta> = Object.fromEntries(
    portfolios.map((p) => [p.id, { name: p.name, code: depotCodes.get(p.id) }]),
  );
  const includedPortfolioIds = [...new Set(log.trades.map((tr) => tr.portfolioId))];

  // Win/loss split: closed trades only (an open position has no final outcome), by total
  // return, the same rule as the API's `winRate`.
  const closed = log.trades.filter((tr) => tr.status === "closed");
  const open = log.trades.length - closed.length;
  const winners = closed.filter((tr) => Number(tr.totalReturn) > 0);
  const losers = closed.filter((tr) => Number(tr.totalReturn) < 0);
  const winsTotal = winners.reduce((s, tr) => s + Number(tr.totalReturn), 0);
  const lossesTotal = losers.reduce((s, tr) => s + Number(tr.totalReturn), 0);
  const byReturn = [...closed].sort((a, b) => Number(b.totalReturn) - Number(a.totalReturn));
  const best = byReturn.length > 0 && Number(byReturn[0]!.totalReturn) > 0 ? byReturn[0]! : null;
  const worstRow = byReturn.at(-1);
  const worst = worstRow && Number(worstRow.totalReturn) < 0 ? worstRow : null;

  // One row per year that has a realized amount or income, oldest first.
  const years = [
    ...new Set([
      ...log.realizedByYear.map((r) => r.year),
      ...log.dividendsByYear.map((d) => d.year),
    ]),
  ].sort((a, b) => a - b);
  const chartRows = years.map((year) => {
    const r = log.realizedByYear.find((x) => x.year === year);
    const d = log.dividendsByYear.find((x) => x.year === year);
    return {
      year,
      realized: r && Number(r.amount) !== 0 ? Number(r.amount) : null,
      income: d && Number(d.amount) !== 0 ? Number(d.amount) : null,
    };
  });

  const heldLabel = (days: number) =>
    days >= 365 ? `${(days / 365).toFixed(1)}${t("yearsAbbr")}` : `${days}${t("daysAbbr")}`;
  const symbolOf = (tr: Trade) => tr.instrument?.symbol ?? tr.instrumentId.slice(0, 8);

  const csv = {
    filename: `trades-${method}.csv`,
    label: t("exportCsv"),
    headers: [
      t("instrument"),
      t("csv.status"),
      t("csv.entryDate"),
      t("csv.exitDate"),
      t("csv.holdingDays"),
      t("invested"),
      t("realized"),
      t("dividends"),
      t("totalReturn"),
      t("csv.currency"),
    ],
    rows: log.trades
      .map((tr) => [
        symbolOf(tr),
        tr.status,
        tr.entryDate,
        tr.exitDate ?? "",
        tr.holdingDays,
        tr.invested,
        tr.realizedPnL,
        tr.dividends,
        tr.totalReturn,
        currency,
      ])
      .concat(
        // Excluded for a missing FX rate: native amounts in their own currency, no total return.
        excluded.map((tr) => [
          tr.instrument?.symbol ?? tr.instrumentId.slice(0, 8),
          tr.status,
          tr.entryDate,
          tr.exitDate ?? "",
          "",
          tr.invested,
          tr.realizedPnL,
          tr.dividends,
          "",
          tr.currency,
        ]),
      ),
  };
  const exportCsv = (
    <>
      <TradesPageCommands current={method} />
      {/* Phones: Export as an icon beside the cost-method picker; from 760px the labelled button. */}
      <ExportCsvButton iconOnly className="tab:hidden" {...csv} />
      <ExportCsvButton className="hidden tab:inline-flex" {...csv} />
    </>
  );

  return frame(
    <>
      <FxMissingBanner currencies={log.fxMissingCurrencies} excluded={excluded} />

      <ReportStrip
        label={t("strip.label")}
        lead={{
          key: "total",
          label: t("strip.totalReturn"),
          value: (
            <span className={gainLossTextClass(Number(log.totalReturn))}>
              {signed(log.totalReturn)}
            </span>
          ),
          sub: t("strip.totalReturnSub", { method: methodLabel }),
        }}
        figures={[
          {
            key: "realized",
            label: t("totalRealized"),
            value: (
              <span className={gainLossTextClass(Number(log.totalRealized))}>
                {signed(log.totalRealized)}
              </span>
            ),
            sub: t("strip.allTime"),
          },
          {
            key: "income",
            label: t("totalDividends"),
            value: money(log.totalDividends),
            sub: t("strip.allTime"),
          },
          {
            key: "this-year",
            label: t("strip.realizedThisYear"),
            value:
              realizedThisYear === null ? (
                "—"
              ) : (
                <span className={gainLossTextClass(Number(realizedThisYear))}>
                  {signed(realizedThisYear)}
                </span>
              ),
            sub: String(thisYear),
          },
          {
            key: "winloss",
            label: t("winLossTitle"),
            value: log.winRate === null ? "—" : formatPercentUnsigned(log.winRate, locale),
            sub: t("winLossSubtitle", { winners: winners.length, total: closed.length }),
          },
        ]}
      />

      <SettingsColumns
        sideTwoUp
        main={
          <>
            <ReportLeadBox
              id="per-year"
              title={t("chart.title")}
              description={t("chart.description")}
              aside={
                <RealizedIncomeLegend
                  gain={t("chart.gain")}
                  loss={t("chart.loss")}
                  income={t("chart.income")}
                />
              }
            >
              {chartRows.length === 0 ? (
                <p className="text-body-sm text-muted-foreground">{t("noRealized")}</p>
              ) : (
                <RealizedIncomeChart
                  rows={chartRows}
                  formatSigned={(n) => signed(n)}
                  formatMoney={(n) => money(n)}
                  yearLabel={(y) => String(y)}
                />
              )}
              {log.bonusesByYear.length > 0 ? (
                <div className="grid gap-1 border-t border-line pt-3" data-testid="bonuses">
                  <p className="text-body-sm text-muted-foreground">{t("bonusesNote")}</p>
                  <KvRows
                    rows={log.bonusesByYear.map((b) => ({
                      key: String(b.year),
                      label: b.year,
                      value: money(b.amount),
                    }))}
                  />
                </div>
              ) : (
                <p className="text-body-sm text-muted-foreground">{t("noBonuses")}</p>
              )}
            </ReportLeadBox>

            {(closed.length > 0 || byDepot.length > 0) && (
              <ReportBreakdowns>
                {closed.length > 0 && (
                  <ReportBreakdown
                    title={t("wins.title")}
                    className={byDepot.length === 0 ? "tab:col-span-2" : undefined}
                  >
                    <p className="-mt-2 text-body-sm text-muted-foreground">
                      {t("wins.description", { count: closed.length })}
                    </p>
                    {winsTotal - lossesTotal > 0 && (
                      <div
                        aria-hidden
                        data-testid="win-loss-bar"
                        className="flex h-2 gap-0.5 overflow-hidden rounded-pill"
                      >
                        {winsTotal > 0 && (
                          <i
                            className={cn("block", gainLossBarClass(1))}
                            style={{ flex: winsTotal }}
                          />
                        )}
                        {lossesTotal < 0 && (
                          <i
                            className={cn("block", gainLossBarClass(-1))}
                            style={{ flex: -lossesTotal }}
                          />
                        )}
                      </div>
                    )}
                    <KvRows
                      rows={[
                        {
                          key: "wins",
                          label: t("wins.wins", { count: winners.length }),
                          value: (
                            <span className={gainLossTextClass(winsTotal)}>
                              {signed(winsTotal)}
                            </span>
                          ),
                        },
                        {
                          key: "losses",
                          label: t("wins.losses", { count: losers.length }),
                          value: (
                            <span className={gainLossTextClass(lossesTotal)}>
                              {signed(lossesTotal)}
                            </span>
                          ),
                        },
                        ...(best
                          ? [
                              {
                                key: "best",
                                label: t("wins.best"),
                                value: (
                                  <span className={gainLossTextClass(Number(best.totalReturn))}>
                                    {signed(best.totalReturn)}
                                  </span>
                                ),
                                sub: t("wins.tradeSub", {
                                  symbol: symbolOf(best),
                                  period: heldLabel(best.holdingDays),
                                }),
                              },
                            ]
                          : []),
                        ...(worst
                          ? [
                              {
                                key: "worst",
                                label: t("wins.worst"),
                                value: (
                                  <span className={gainLossTextClass(Number(worst.totalReturn))}>
                                    {signed(worst.totalReturn)}
                                  </span>
                                ),
                                sub: t("wins.tradeSub", {
                                  symbol: symbolOf(worst),
                                  period: heldLabel(worst.holdingDays),
                                }),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </ReportBreakdown>
                )}
                <RealizedByDepot
                  rows={byDepot}
                  depots={depots}
                  includedPortfolioIds={includedPortfolioIds}
                  currency={currency}
                  className={closed.length === 0 ? "tab:col-span-2" : undefined}
                />
              </ReportBreakdowns>
            )}
          </>
        }
        side={
          <>
            <BentoBox title={t("side.methodTitle")} tone="side" wrapTitle>
              <p className="text-body-sm text-muted-foreground">{t("side.methodBody")}</p>
              <p className="text-body-sm text-muted-foreground">
                {t("side.methodNote", { method: methodLabel })}
              </p>
            </BentoBox>
            <BentoBox title={t("side.aboutTitle")} tone="side" wrapTitle>
              <p className="text-body-sm text-muted-foreground">{t("taxDisclaimer")}</p>
              <p className="text-body-sm text-muted-foreground">{t("side.aboutAnnualized")}</p>
            </BentoBox>
          </>
        }
      />

      <ReportLedger
        id="trades"
        title={t("ledger.title")}
        aside={
          <span className="text-body-sm text-muted-foreground">
            {t("ledger.count", { closed: closed.length, open })}
            {excluded.length > 0 && ` · ${t("byDepot.excludedSuffix", { count: excluded.length })}`}
          </span>
        }
      >
        <TradesTable
          trades={log.trades}
          currency={currency}
          totals={{
            realized: log.totalRealized,
            income: log.totalDividends,
            totalReturn: log.totalReturn,
          }}
          depots={depots}
          excluded={excluded}
        />
      </ReportLedger>
    </>,
    exportCsv,
  );
}
