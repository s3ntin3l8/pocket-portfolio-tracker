import { useTranslations } from "next-intl";
import { marketLabel } from "@/lib/market-label";
import type { GoldHoldingRow, GoldPlan, GoldReport } from "@portfolio/api-client";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  TABLE_LABEL,
  TABLE_SUBLABEL,
  TABLE_VALUE,
  TABLE_VALUE_STRONG,
} from "@/components/ui/table";
import { gainLossTextClass } from "@/lib/reports/report-colour";
import { isPlanFinished, planForHolding } from "@/lib/reports/gold";
import { cn, formatMoney, formatQuantity, formatSignedMoney } from "@/lib/utils";

/** Column headings in the label style (uppercase, letter-spaced), as the rebuilt tables. */
const HEAD = "text-body-sm font-semibold uppercase tracking-label";
/** Inside a box the box already pads the edges: the first and last columns sit flush with it. */
const IN_BOX =
  "[&_td:first-child]:pl-0 [&_th:first-child]:pl-0 [&_td:last-child]:pr-0 [&_th:last-child]:pr-0";

function monthYear(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * Every gold holding valued at its buyback rate, with a total row (the page's lead table). A row
 * valued at cost (no usable price) or without an FX rate has no measured gain, so its gain cell
 * is "—" rather than a green "+0.00"; an FX-less row also shows no display-currency value. The
 * sub-line names the dealer and, for gold on a plan, how many installments are left.
 */
export function GoldHoldingsTable({
  holdings,
  plans = [],
  totals,
  displayCurrency,
  locale,
}: {
  holdings: GoldHoldingRow[];
  plans?: GoldPlan[];
  /** The API's totals (the total row); omitted: no total row. */
  totals?: GoldReport["totals"];
  displayCurrency: string;
  locale: string;
}) {
  const t = useTranslations("GoldReport");
  const tMarket = useTranslations("Market");
  const planNote = (h: GoldHoldingRow) => {
    const plan = planForHolding(h, plans);
    if (!plan) return null;
    if (plan.closedAt) return t("holdingPlanPaidOff", { date: monthYear(plan.closedAt, locale) });
    if (isPlanFinished(plan)) return t("holdingPlanCompleted");
    return t("holdingPlanLeft", { count: plan.remainingCount });
  };
  const totalGain = totals && Number(totals.measuredCost) > 0 ? Number(totals.unrealized) : null;

  return (
    <div className="overflow-x-auto">
      <Table caption={t("holdingsTitle")} className={IN_BOX}>
        <TableHeader>
          <TableRow>
            <TableHead className={HEAD}>{t("colGold")}</TableHead>
            <TableHead className={cn(HEAD, "text-right")}>{t("colGrams")}</TableHead>
            {/* The per-gram rate is the first thing to go on a phone, so Value and Gain stay in view. */}
            <TableHead className={cn(HEAD, "hidden text-right sm:table-cell")}>
              {t("colPricePerGram")}
            </TableHead>
            <TableHead className={cn(HEAD, "text-right")}>{t("colValue")}</TableHead>
            <TableHead className={cn(HEAD, "hidden text-right sm:table-cell")}>
              {t("colGain")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {holdings.map((h) => {
            const measured = !h.valuedAtCost && !h.fxMissing && h.unrealized !== null;
            const gain = measured ? Number(h.unrealized) : null;
            const note = planNote(h);
            return (
              <TableRow key={`${h.portfolioId}:${h.instrumentId}`}>
                <TableCell>
                  <div className={TABLE_LABEL}>{h.name}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className={TABLE_SUBLABEL}>
                      {[marketLabel(tMarket, h.market), note].filter(Boolean).join(" · ")}
                    </span>
                    {h.valuedAtCost && <Badge variant="warning">{t("atCost")}</Badge>}
                    {h.fxMissing && <Badge variant="warning">{t("noFx")}</Badge>}
                  </div>
                </TableCell>
                <TableCell className={TABLE_VALUE}>
                  {formatQuantity(Number(h.grams), "grams", locale)}
                </TableCell>
                <TableCell className={`${TABLE_VALUE} hidden sm:table-cell`}>
                  {h.pricePerGram !== null && h.currency
                    ? formatMoney(Number(h.pricePerGram), h.currency, locale)
                    : "—"}
                </TableCell>
                <TableCell className={TABLE_VALUE_STRONG}>
                  {h.value !== null && !h.fxMissing
                    ? formatMoney(Number(h.value), displayCurrency, locale)
                    : "—"}
                  {/* Phones: the gain under the value, so the table never scrolls sideways. */}
                  <span
                    className={cn(
                      "block text-body-sm font-normal sm:hidden",
                      gainLossTextClass(gain),
                    )}
                  >
                    {gain !== null ? formatSignedMoney(gain, displayCurrency, locale) : "—"}
                  </span>
                </TableCell>
                <TableCell
                  className={cn(TABLE_VALUE, "hidden sm:table-cell", gainLossTextClass(gain))}
                >
                  {gain !== null ? formatSignedMoney(gain, displayCurrency, locale) : "—"}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
        {totals && holdings.length > 1 && (
          <TableFooter>
            <TableRow>
              <TableCell className="font-medium">{t("total")}</TableCell>
              <TableCell className={TABLE_VALUE_STRONG}>
                {formatQuantity(Number(totals.grams), "grams", locale)}
              </TableCell>
              <TableCell className="hidden sm:table-cell" />
              <TableCell className={TABLE_VALUE_STRONG}>
                {formatMoney(Number(totals.value), displayCurrency, locale)}
                <span
                  className={cn(
                    "block text-body-sm font-normal sm:hidden",
                    gainLossTextClass(totalGain),
                  )}
                >
                  {totalGain !== null ? formatSignedMoney(totalGain, displayCurrency, locale) : "—"}
                </span>
              </TableCell>
              <TableCell
                className={cn(
                  TABLE_VALUE_STRONG,
                  "hidden sm:table-cell",
                  gainLossTextClass(totalGain),
                )}
              >
                {totalGain !== null ? formatSignedMoney(totalGain, displayCurrency, locale) : "—"}
              </TableCell>
            </TableRow>
          </TableFooter>
        )}
      </Table>
    </div>
  );
}
