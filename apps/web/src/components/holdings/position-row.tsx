"use client";

import { useLocale, useTranslations } from "next-intl";
import { DepotCode } from "@/components/depot-code";
import { PositionLogo } from "@/components/position-logo";
import { ScopeLink } from "@/components/scope-link";
import { InfoTip } from "@/components/ui/tooltip";
import { DepotOwnerLine, depotAnchor } from "@/components/holdings/ranked-depots-box";
import type { DepotGroup, PositionRowData } from "@/lib/holdings-bento";
import { costGainPct, shadeFor, SHADE_CLASS } from "@/lib/holdings-map/shade";
import { noDisplayFigures } from "@/lib/fx-missing";
import { signToneClass } from "@/lib/tone";
import {
  cn,
  formatMoney,
  formatPercent,
  formatPercentPoints,
  formatQuantity,
  formatSignedMoney,
} from "@/lib/utils";

/**
 * The positions list's columns (DESIGN.md "Position row"): logo, position, quantity × price,
 * value, gain, share. The full column layout applies when the Positions box itself is at least
 * 60rem wide (a container query: the bento has two columns from 760px, but the six columns' labels
 * only fit from about 960px of box width, which also covers a docked assistant). Narrower boxes
 * (phones, tablets) use two-line rows: name and value on the first line, quantity × price and gain
 * on the second; share is visually left out there (the depot header shows it) but still read out.
 *
 * The list is an ARIA table (`PositionsList`): rows are `row`, the name is the `rowheader`, the
 * figures are `cell`s under the `columnheader`s below, so a screen reader names every figure's
 * column at every width. The logo is decorative and hidden from the table.
 */
export const POSITION_GRID =
  "grid grid-cols-[2.375rem_minmax(0,1fr)_auto] gap-x-3 @min-[60rem]:grid-cols-[2.375rem_minmax(0,2.4fr)_minmax(0,1.8fr)_minmax(7.5rem,1fr)_minmax(9rem,0.8fr)_3.5rem] @min-[60rem]:gap-x-4";

const TAG =
  "mr-1 inline-block rounded-pill px-1.5 align-middle text-xs font-medium normal-case text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)]";

/** The currency's own sign ("€", "Rp"), for a cash row's badge. */
function currencySign(currency: string, locale: string): string {
  try {
    return (
      new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        currencyDisplay: "narrowSymbol",
      })
        .formatToParts(0)
        .find((p) => p.type === "currency")?.value ?? currency
    );
  } catch {
    return currency;
  }
}

/**
 * The column headings. Visible with the full column layout (a Positions box of 60rem or more, see
 * {@link POSITION_GRID}); below that they are visually hidden but stay in the table for screen
 * readers, and the box prints the gain's basis above the list instead.
 */
export function PositionsHeader() {
  const t = useTranslations("HoldingsBento");
  const cell = "whitespace-nowrap";
  return (
    <div
      role="row"
      className={cn(
        POSITION_GRID,
        "min-h-9 items-center px-3 text-body-sm font-semibold uppercase tracking-label text-muted-foreground @max-[60rem]:sr-only",
      )}
    >
      <span aria-hidden />
      <span role="columnheader" className={cell}>
        {t("colPosition")}
      </span>
      <span role="columnheader" className={cell}>
        {t("colQuantityPrice")}
      </span>
      <span role="columnheader" className={cn(cell, "text-right")}>
        {t("colValue")}
      </span>
      <span role="columnheader" className={cn(cell, "text-right")}>
        {t("colGain")}
      </span>
      <span role="columnheader" className={cn(cell, "text-right")}>
        {t("colShare")}
      </span>
    </div>
  );
}

/** A depot's header row in the positions list: code, name, owner and country, value, share. */
export function DepotHeaderRow({
  depot,
  currency,
  needsRenew,
}: {
  depot: DepotGroup;
  currency: string;
  needsRenew?: boolean;
}) {
  const t = useTranslations("HoldingsBento");
  const locale = useLocale();
  return (
    <div
      role="row"
      id={depotAnchor(depot.portfolioId)}
      className={cn(
        POSITION_GRID,
        "mt-2 min-h-hit scroll-mt-24 items-center rounded-strip bg-card-2 px-3 py-2 first:mt-0",
      )}
    >
      <span
        role="rowheader"
        aria-colspan={2}
        className="col-span-2 grid min-w-0 gap-y-0.5 @min-[60rem]:col-span-3 @min-[60rem]:flex @min-[60rem]:items-center @min-[60rem]:gap-x-2.5"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          {depot.code && <DepotCode code={depot.code} />}
          <h3 className="truncate font-semibold">{depot.name ?? t("allDepots")}</h3>
        </span>
        {depot.portfolioId !== null && (
          <span className="min-w-0 text-body-sm text-muted-foreground @min-[60rem]:truncate">
            <DepotOwnerLine depot={depot} />
            {needsRenew && <> · {t("loginExpiredShort")}</>}
          </span>
        )}
      </span>
      <span
        role="cell"
        aria-colspan={2}
        className="tabular grid text-right @min-[60rem]:col-span-2 @min-[60rem]:block"
      >
        <span className="whitespace-nowrap font-semibold">
          {depot.value === null ? "—" : formatMoney(Number(depot.value), currency, locale)}
        </span>
        <span
          aria-hidden
          className="whitespace-nowrap text-body-sm text-muted-foreground @min-[60rem]:hidden"
        >
          {depot.share === null ? "" : formatPercentPoints(depot.share, locale, 1)}
        </span>
      </span>
      <span
        role="cell"
        className="tabular whitespace-nowrap text-right text-muted-foreground @max-[60rem]:sr-only"
      >
        {depot.share === null ? "—" : formatPercentPoints(depot.share, locale, 1)}
      </span>
    </div>
  );
}

/**
 * One position (or one cash balance) of a depot. The logo is greyscale with the gain shade as a
 * tab on its left edge (`shadeFor`, vs cost); the printed gain is `costGainPct` of the same row,
 * so tab and figure cannot disagree. A row valued at cost or without an FX rate has no measured
 * gain: it prints "—" (neutral, with the reason for screen readers) and an "at cost" or "no FX
 * rate" tag, never a green zero.
 */
export function PositionRow({
  row,
  currency,
  transitionName,
}: {
  row: PositionRowData;
  currency: string;
  /** The holdings-row → instrument-header morph name; unique per page (first row only). */
  transitionName?: string;
}) {
  const t = useTranslations("Holdings");
  const tb = useTranslations("HoldingsBento");
  const locale = useLocale();
  const base = cn(
    POSITION_GRID,
    "min-h-16 items-center gap-y-0.5 border-t border-line px-3 py-2 @min-[60rem]:min-h-hit",
  );
  const shareCell = (
    <span
      role="cell"
      className="tabular whitespace-nowrap text-right text-muted-foreground @max-[60rem]:sr-only"
    >
      {row.share === null ? "—" : formatPercentPoints(row.share, locale, 1)}
    </span>
  );

  if (row.kind === "cash") {
    return (
      <div role="row" className={base} data-testid="position-row">
        <span
          aria-hidden
          className="relative row-span-2 inline-flex size-[38px] items-center justify-center overflow-hidden rounded-sm bg-muted font-medium @min-[60rem]:row-span-1"
        >
          <span>{currencySign(row.currency, locale)}</span>
          <span className={cn("absolute inset-y-0 left-0 w-1", SHADE_CLASS.cash)} />
        </span>
        <span role="rowheader" className="min-w-0 truncate">
          <span className="font-semibold">{t("cash")}</span>{" "}
          <span className="text-muted-foreground">{row.currency}</span>
        </span>
        <span
          role="cell"
          className="col-start-2 row-start-2 text-body-sm text-muted-foreground @min-[60rem]:col-start-auto @min-[60rem]:truncate @min-[60rem]:row-start-auto"
        >
          {tb("cashBalance")}
        </span>
        <span
          role="cell"
          className="tabular col-start-3 row-start-1 whitespace-nowrap text-right font-medium @min-[60rem]:col-start-auto @min-[60rem]:row-start-auto"
        >
          {formatMoney(Number(row.value), currency, locale)}
        </span>
        <span
          role="cell"
          className="col-start-3 row-start-2 text-right text-muted-foreground @min-[60rem]:col-start-auto @min-[60rem]:row-start-auto"
        >
          —
        </span>
        {shareCell}
      </div>
    );
  }

  const h = row.holding;
  const unmeasured = Boolean(h.valuedAtCost || noDisplayFigures(h));
  const pct = unmeasured ? null : costGainPct(h);
  const pnl = unmeasured || h.unrealizedPnLDisplay === null ? null : Number(h.unrealizedPnLDisplay);
  const symbol = h.instrument?.symbol ?? null;
  const name = h.instrument?.displayName ?? h.instrument?.name ?? h.instrumentId;
  const qty = formatQuantity(Number(h.quantity), h.instrument?.unit, locale);
  const nativeCcy = h.currency ?? currency;
  const qtyPrice =
    h.price !== null ? `${qty} × ${formatMoney(Number(h.price), nativeCcy, locale)}` : qty;
  // A row merged across depots with different cost currencies has no one avg cost (#1302).
  const avgCost = h.costCurrencyMixed
    ? "—"
    : formatMoney(Number(h.avgCost), h.costCurrency ?? nativeCcy, locale);

  return (
    <div role="row" className={base} data-testid="position-row">
      <PositionLogo
        label={symbol ?? h.instrumentId}
        symbol={symbol}
        market={h.instrument?.market}
        assetClass={h.instrument?.assetClass}
        shade={shadeFor(h, "cost")}
        transitionName={transitionName}
        className="row-span-2 [&>span:first-child]:grayscale @min-[60rem]:row-span-1"
      />
      <span role="rowheader" className="min-w-0 truncate" title={name}>
        <ScopeLink
          href={`/instruments/${h.instrumentId}`}
          className="font-semibold hover:underline"
        >
          {symbol ?? "—"}
        </ScopeLink>{" "}
        <span className="text-muted-foreground">{name}</span>
      </span>
      <span
        role="cell"
        className="col-start-2 row-start-2 grid min-w-0 text-body-sm text-muted-foreground @min-[60rem]:col-start-auto @min-[60rem]:row-start-auto"
      >
        <span className="tabular break-words @min-[60rem]:truncate">{qtyPrice}</span>
        <span className="tabular hidden truncate @min-[60rem]:block">
          {tb("avgCost", { cost: avgCost })}
        </span>
      </span>
      <span
        role="cell"
        className="tabular col-start-3 row-start-1 whitespace-nowrap text-right font-medium @min-[60rem]:col-start-auto @min-[60rem]:row-start-auto"
      >
        {h.marketValueDisplay !== null
          ? formatMoney(Number(h.marketValueDisplay), currency, locale)
          : "—"}
      </span>
      <span
        role="cell"
        className={cn(
          "tabular col-start-3 row-start-2 grid whitespace-nowrap text-right @min-[60rem]:col-start-auto @min-[60rem]:row-start-auto",
          pct === null ? "text-muted-foreground" : signToneClass(pct.toNumber()),
        )}
      >
        {pct === null ? (
          <span className="whitespace-nowrap">
            {h.valuedAtCost && (
              <InfoTip label={t("valuedAtCostTooltip")} focusable>
                <span className={TAG}>{t("valuedAtCostBadge")}</span>
              </InfoTip>
            )}
            {h.fxMissing && (
              <InfoTip label={t("fxMissingTooltip")} focusable>
                <span className={TAG}>{t("fxMissingBadge")}</span>
              </InfoTip>
            )}{" "}
            <span aria-hidden>—</span>
            {unmeasured && (
              <span className="sr-only">
                {noDisplayFigures(h) ? t("fxMissingTooltip") : t("valuedAtCostTooltip")}
              </span>
            )}
          </span>
        ) : (
          <>
            <span className="text-body-sm font-medium @min-[60rem]:text-body">
              {formatPercent(pct.toNumber() / 100, locale)}
            </span>
            {pnl !== null && (
              <span className="hidden text-body-sm @min-[60rem]:block">
                {formatSignedMoney(pnl, currency, locale)}
              </span>
            )}
          </>
        )}
      </span>
      {shareCell}
    </div>
  );
}
