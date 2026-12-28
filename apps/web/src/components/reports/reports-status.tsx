import { DataState } from "@/components/data-state";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { collectFxMissing } from "@/lib/fx-missing";
import { retryAfterOf } from "@/lib/data-status";
import {
  incomeReport,
  tradesReport,
  contributionsReport,
  goldReport,
  taxReport,
  taxIdDetailReport,
  yearsReport,
  feesReport,
} from "@/components/reports/reports-data";

/**
 * The Reports overview's cross-box notices: the first failed loader (so a failure never
 * masquerades as "no data" nor leaves a silently partial page) and the FX-missing banner
 * (audit B2: currencies with no rate are left out of the totals, never converted 1:1).
 *
 * Streamed behind its own `<Suspense>`: it needs every box's payload, but the boxes do not wait
 * for each other or for this. The loaders are request-cached, so awaiting them here shares the
 * boxes' in-flight calls. The FX list is read from the response BODIES (`fxMissingCurrencies`).
 */
export async function ReportsStatus() {
  const [years, fees, income, trades, contributions, taxResult, gold, taxIdDetail] =
    await Promise.all([
      yearsReport(),
      feesReport(),
      incomeReport(),
      tradesReport(),
      contributionsReport(),
      taxReport(),
      goldReport(),
      taxIdDetailReport(),
    ]);

  const failure =
    [years, fees, income, trades, contributions, taxResult].find(
      (r) =>
        r.status === "unauthorized" || r.status === "rate_limited" || r.status === "unavailable",
    ) ?? taxIdDetail?.failed.values().next().value;

  // Currencies with no FX rate in any of the report sources.
  const fxMissing = collectFxMissing(
    years.status === "ok" ? years.data : null,
    fees.status === "ok" ? fees.data : null,
    income.status === "ok" ? income.data : null,
    trades.status === "ok" ? trades.data : null,
    contributions.status === "ok" ? contributions.data : null,
    gold.status === "ok" ? gold.data : null,
    // The tax payload is one entry per holder (e.g. "EUR" when the allowance had no rate).
    ...(taxResult.status === "ok" ? taxResult.holders : []),
  );

  return (
    <>
      <FxMissingBanner currencies={fxMissing} />
      {failure && (
        <DataState
          status={failure.status as "unauthorized" | "rate_limited" | "unavailable"}
          retryAfter={retryAfterOf(failure)}
        />
      )}
    </>
  );
}
