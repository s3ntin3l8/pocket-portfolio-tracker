"use client";

import { useLocale, useTranslations } from "next-intl";
import type { Trade } from "@portfolio/api-client";
import type { RealizedDepotMeta } from "@/components/reports/trades/realized-by-depot";
import { ReportDetailOverlay } from "@/components/reports/frame/report-detail";
import { DepotName } from "@/components/transactions-table/row-parts";
import { ScopeLink } from "@/components/scope-link";
import { Button } from "@/components/ui/button";
import { gainLossTextClass } from "@/lib/reports/report-colour";
import {
  formatMoney,
  formatPercent,
  formatSignedMoney,
  formatQuantity,
  formatDate,
  cn,
} from "@/lib/utils";

/** The search param that holds the open trade (`?trade=<instrumentId>:<entryDate>`). */
export const TRADE_PARAM = "trade";

/** A section label (DESIGN.md "Label"): uppercase, letter-spaced, muted. */
const LABEL = "text-body-sm font-semibold uppercase tracking-label text-muted-foreground";

function Row({
  label,
  value,
  bold,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  bold?: boolean;
  /** The signed amount whose sign colours the value (gain green, loss red). */
  tone?: number | null;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-line py-2 first:border-t-0">
      <span
        className={cn(
          "text-body-sm",
          bold ? "font-medium text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          "tabular min-w-0 text-body font-medium",
          tone !== undefined && gainLossTextClass(tone),
        )}
      >
        {value}
      </span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-1">
      <h3 className={LABEL}>{title}</h3>
      <div className="border-t border-line">{children}</div>
    </section>
  );
}

const symbolOf = (trade: Trade) => trade.instrument?.symbol ?? trade.instrumentId.slice(0, 8);
const nameOf = (trade: Trade) => trade.instrument?.displayName ?? trade.instrument?.name ?? "";

/**
 * One trade's details, the body of the report details overlay (`?trade=`). Read-only.
 *
 * Closed trades lead with the realized P&L (final), open trades with the total return
 * (unrealized + realized from partial sells + income). Each signed figure is coloured by its
 * own sign (`lib/reports/report-colour.ts`); income and amounts invested stay ink.
 *
 * The breakdown has no fee row: `Trade`/`TradeLeg` carry no currency-safe fee figure (fees are
 * netted into `TradeLeg.cost` and `.proceeds`), so it shows Proceeds − Cost basis = Realized.
 */
export function TradeDetail({
  trade,
  currency,
  depot,
}: {
  trade: Trade;
  currency: string;
  depot?: RealizedDepotMeta;
}) {
  const t = useTranslations("Trades");
  const locale = useLocale();
  const isOpen = trade.status === "open";
  const atCost = isOpen && Boolean(trade.valuedAtCost);

  const realized = Number(trade.realizedPnL);
  const invested = Number(trade.invested);
  const unrealized = Number(trade.unrealizedPnL);
  const totalReturn = Number(trade.totalReturn);
  const dividends = Number(trade.dividends);
  const hero = isOpen ? totalReturn : realized;
  const heroPct = invested > 0 ? hero / invested : null;

  const proceedsTotal = trade.legs.reduce((s, l) => s + Number(l.proceeds), 0);
  const costTotal = trade.legs.reduce((s, l) => s + Number(l.cost), 0);

  const heldLabel = (days: number) =>
    days >= 365 ? `${(days / 365).toFixed(1)}${t("yearsAbbr")}` : `${days}${t("daysAbbr")}`;
  const money = (n: number) => formatMoney(n, currency, locale);
  const signed = (n: number) => formatSignedMoney(n, currency, locale);
  const pct = (n: number | null) => (n !== null ? formatPercent(n, locale) : "—");

  return (
    <>
      <div className="grid gap-1" data-testid="trade-detail-lead">
        <span className="text-body-sm text-muted-foreground">
          {isOpen ? t("detail.totalReturn") : t("detail.realizedPnl")}
        </span>
        <p
          className={cn(
            "tabular text-hero font-light leading-tight",
            atCost ? "text-muted-foreground" : gainLossTextClass(hero),
          )}
        >
          {atCost ? "—" : signed(hero)}
        </p>
        <p className="tabular text-body-sm text-muted-foreground">
          {atCost ? (
            t("detail.valuedAtCostNote")
          ) : (
            <span className={gainLossTextClass(heroPct)}>{pct(heroPct)}</span>
          )}{" "}
          · {t("detail.heldFor", { period: heldLabel(trade.holdingDays) })}
        </p>
      </div>

      <Section title={t("detail.breakdown")}>
        {isOpen ? (
          <>
            <Row label={t("detail.invested")} value={money(invested)} />
            <Row
              label={t("detail.unrealizedPnl")}
              value={atCost ? "—" : signed(unrealized)}
              tone={atCost ? null : unrealized}
            />
            {realized !== 0 && (
              <Row label={t("detail.realizedPnlRow")} value={signed(realized)} tone={realized} />
            )}
            {dividends > 0 && (
              <Row label={t("detail.dividendsCollected")} value={money(dividends)} />
            )}
            <Row
              label={t("detail.totalReturn")}
              value={atCost ? "—" : signed(totalReturn)}
              bold
              tone={atCost ? null : totalReturn}
            />
          </>
        ) : (
          <>
            <Row label={t("detail.proceeds")} value={money(proceedsTotal)} />
            <Row label={t("detail.costBasis")} value={`− ${money(costTotal)}`} />
            <Row label={t("detail.realizedPnlRow")} value={signed(realized)} bold tone={realized} />
          </>
        )}
      </Section>

      <Section title={t("detail.tradeDetails")}>
        <Row
          label={t("detail.portfolio")}
          value={depot ? <DepotName name={depot.name} code={depot.code} /> : "—"}
        />
        <Row
          label={t("detail.quantity")}
          value={formatQuantity(Number(trade.quantity), trade.instrument?.unit, locale)}
        />
        <Row
          label={t("detail.avgBuyPrice")}
          value={formatMoney(Number(trade.avgEntryPrice), trade.currency, locale)}
        />
        {!isOpen && (
          <Row
            label={t("detail.avgSellPrice")}
            value={
              trade.avgExitPrice !== null
                ? formatMoney(Number(trade.avgExitPrice), trade.currency, locale)
                : "—"
            }
          />
        )}
        {!isOpen && (
          <Row
            label={t("detail.sold")}
            value={trade.exitDate ? formatDate(trade.exitDate, locale) : "—"}
          />
        )}
        <Row label={t("detail.bought")} value={formatDate(trade.entryDate, locale)} />
        <Row label={t("detail.holdingPeriod")} value={heldLabel(trade.holdingDays)} />
        <Row
          label={t("annualized")}
          value={atCost ? "—" : pct(trade.annualizedPct)}
          tone={atCost ? null : (trade.annualizedPct ?? null)}
        />
      </Section>

      {dividends > 0 && !isOpen && (
        <Section title={t("detail.incomeWhileHeld")}>
          <Row label={t("detail.dividendsCollected")} value={money(dividends)} />
          <Row
            label={t("detail.totalReturnIncome")}
            value={`${signed(totalReturn)} · ${pct(trade.totalReturnPct)}`}
            bold
            tone={totalReturn}
          />
        </Section>
      )}
    </>
  );
}

/**
 * The trade details overlay of the Realized P&L page: the shared `ReportDetailOverlay` on
 * `?trade=`. It finds the trade among the rows the page already holds; an unknown id leaves it
 * closed.
 */
export function TradeDetailOverlay({
  trades,
  detailKeys,
  currency,
  depots,
}: {
  trades: Trade[];
  /** Each trade's id in `?trade=` (`tradeDetailKeys`), unique within the log. */
  detailKeys: Map<Trade, string>;
  currency: string;
  depots?: Record<string, RealizedDepotMeta>;
}) {
  const t = useTranslations("Trades");
  const locale = useLocale();
  const byKey = (key: string) => trades.find((tr) => detailKeys.get(tr) === key) ?? null;

  return (
    <ReportDetailOverlay
      param={TRADE_PARAM}
      title={(key) => {
        const trade = byKey(key);
        if (!trade) return "";
        const name = nameOf(trade);
        return name ? `${symbolOf(trade)} · ${name}` : symbolOf(trade);
      }}
      description={(key) => {
        const trade = byKey(key);
        if (!trade) return null;
        return trade.status === "open"
          ? t("detail.openSince", { date: formatDate(trade.entryDate, locale) })
          : t("detail.closed", {
              date: trade.exitDate ? formatDate(trade.exitDate, locale) : "—",
            });
      }}
      footer={(key) => {
        const trade = byKey(key);
        if (!trade) return null;
        return (
          <Button asChild variant="outline">
            <ScopeLink href={`/transactions?q=${encodeURIComponent(symbolOf(trade))}`}>
              {t("viewTransactions")}
            </ScopeLink>
          </Button>
        );
      }}
    >
      {(key) => {
        const trade = byKey(key);
        return trade ? (
          <TradeDetail trade={trade} currency={currency} depot={depots?.[trade.portfolioId]} />
        ) : null;
      }}
    </ReportDetailOverlay>
  );
}
