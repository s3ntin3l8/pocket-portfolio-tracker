import type { Ledger } from "../ledger.js";
import { eurBasic } from "./eur-basic.js";
import { cashInside } from "./cash-inside.js";
import { transfers } from "./transfers.js";
import { split } from "./split.js";
import { usdFx } from "./usd-fx.js";
import { degraded } from "./degraded.js";
import { fxCarry, fxStale } from "./fx-carry.js";
import { multiBase } from "./multi-base.js";
import { metaBase } from "./meta-base.js";
import { anomalies } from "./anomalies.js";
import { deTax } from "./de-tax.js";
import { deTaxPots } from "./de-tax-pots.js";
import { deTaxSlice } from "./de-tax-slice.js";
import { deTaxAllowanceYear } from "./de-tax-allowance-year.js";
import { deTaxDepots } from "./de-tax-depots.js";
import { deTaxDepotAllocationYear } from "./de-tax-depot-allocation-year.js";
import { deTaxChurchCredit, deTaxSummary, deTaxSummaryRates } from "./de-tax-summary.js";
import { taxYearDetailLedger } from "./tax-year-detail.js";
import { merger } from "./merger.js";
import { mergerExit } from "./merger-exit.js";
import { mixedBoundary } from "./mixed-boundary.js";
import { history } from "./history.js";
import { twrFundedBuy } from "./twr-funded-buy.js";
import { twrVPair } from "./twr-v-pair.js";
import { income } from "./income.js";
import { ytd } from "./ytd.js";
import { fees } from "./fees.js";
import { years, yearsFx } from "./years.js";
import { insightsSeries } from "./insights-series.js";
import { financedPurchase } from "./financed-purchase.js";
import { financedSaleLedger } from "./financed-sale.js";

/** Every golden ledger; the invariant suite must hold on all of them. */
export const allLedgers: Ledger[] = [
  eurBasic,
  cashInside,
  transfers,
  split,
  usdFx,
  degraded,
  fxCarry,
  fxStale,
  multiBase,
  metaBase,
  anomalies,
  deTax,
  deTaxPots,
  deTaxSlice,
  deTaxAllowanceYear,
  deTaxDepots,
  deTaxDepotAllocationYear,
  deTaxSummary,
  deTaxSummaryRates,
  deTaxChurchCredit,
  taxYearDetailLedger,
  merger,
  mergerExit,
  mixedBoundary,
  history,
  twrFundedBuy,
  twrVPair,
  income,
  ytd,
  fees,
  years,
  yearsFx,
  insightsSeries,
  financedPurchase,
  financedSaleLedger,
];
