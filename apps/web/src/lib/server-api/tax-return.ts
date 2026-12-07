import type { TaxYearSummaryEntry } from "@portfolio/api-client";
import { classifyFailure, type DataFailure } from "@/lib/data-status";
import {
  getSelectedPortfolioId,
  getServerApi,
  listAccountHoldersCached,
  listPortfoliosCached,
  resolveHolderScope,
} from "./_shared";

/** Instrument lookups for the Teilfreistellung lines: a person-year holds a handful of funds. */
const MAX_LOOKUPS = 40;

/** One person's German year summary, with the name the summary leaves out. */
export interface TaxReturnPerson {
  entry: TaxYearSummaryEntry & { regime: "DE" };
  /** From `/account-holders`; empty when the lookup failed (the page names them generically). */
  name: string;
}

export interface TaxReturnInstrument {
  symbol: string;
  name: string;
}

export type TaxReturnResult =
  | DataFailure
  | {
      status: "ok";
      people: TaxReturnPerson[];
      /** Finished years with activity, newest first, from the year ledger (empty when it failed). */
      finishedYears: number[];
      /** Instrument id → symbol and name, for the Teilfreistellung lines of "How this is built". */
      instruments: Record<string, TaxReturnInstrument>;
      /** A single depot without a person: the figures are per person, so there are none. */
      depotWithoutHolder: boolean;
    };

/**
 * The figures for the tax return (`GET /networth/tax/summary`, docs/tax.md "Year summary"):
 * one German year summary per person in scope. The summary is per person, so a single depot
 * reads its person's figures (every depot of that person); a holder scope reads that person;
 * All portfolios reads every person with an allowance. Unlike Tax's best-effort boxes this is
 * the page's own data, so a failed summary is the page's failure state.
 */
export async function loadTaxReturn(year: number): Promise<TaxReturnResult> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  let holderId: string | undefined;
  try {
    const portfolios = await listPortfoliosCached();
    const empty = {
      status: "ok" as const,
      people: [],
      finishedYears: [],
      instruments: {},
      depotWithoutHolder: false,
    };
    if (portfolios.length === 0) return empty;
    const wanted = await getSelectedPortfolioId();
    const selected = portfolios.find((p) => p.id === wanted);
    if (selected) {
      if (!selected.accountHolderId) return { ...empty, depotWithoutHolder: true };
      holderId = selected.accountHolderId;
    } else {
      holderId = await resolveHolderScope(portfolios);
    }
  } catch (err) {
    return classifyFailure(err);
  }

  const [summaryResult, ledgerResult, holdersResult] = await Promise.allSettled([
    api.getNetworthTaxSummary(year, holderId),
    api.getNetworthYears(holderId),
    listAccountHoldersCached(),
  ]);
  if (summaryResult.status === "rejected") return classifyFailure(summaryResult.reason);

  const names = new Map(
    holdersResult.status === "fulfilled" ? holdersResult.value.map((h) => [h.id, h.name]) : [],
  );
  const people = summaryResult.value
    .filter((e): e is TaxYearSummaryEntry & { regime: "DE" } => e.regime === "DE")
    .map((entry) => ({ entry, name: names.get(entry.holder.id) ?? "" }));

  const finishedYears =
    ledgerResult.status === "fulfilled"
      ? ledgerResult.value.years
          .filter((y) => !y.ytd)
          .map((y) => y.year)
          .sort((a, b) => b - a)
      : [];

  const allIds = [
    ...new Set(
      people.flatMap((p) =>
        p.entry.summary.partialExemption.byInstrument.map((i) => i.instrumentId),
      ),
    ),
  ];
  if (allIds.length > MAX_LOOKUPS) {
    // The rows past the cap show "Instrument not found": say so in the log, not only on screen.
    console.warn(
      JSON.stringify({
        level: "warn",
        msg: "[tax-return] instrument lookups capped",
        instruments: allIds.length,
        cap: MAX_LOOKUPS,
      }),
    );
  }
  const ids = allIds.slice(0, MAX_LOOKUPS);
  const looked = await Promise.allSettled(ids.map((id) => api.getInstrument(id)));
  const instruments: Record<string, TaxReturnInstrument> = {};
  looked.forEach((r, i) => {
    if (r.status === "fulfilled") {
      instruments[ids[i]!] = { symbol: r.value.symbol, name: r.value.displayName ?? r.value.name };
    }
  });

  return { status: "ok", people, finishedYears, instruments, depotWithoutHolder: false };
}
