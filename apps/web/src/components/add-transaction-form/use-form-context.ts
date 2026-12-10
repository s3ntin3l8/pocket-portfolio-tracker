"use client";

import { useEffect, useState } from "react";
import type { Instrument } from "@portfolio/api-client";
import type { AddTransactionClient } from "./use-transaction-form";

export interface FormContext {
  /** The display currency (`/portfolios/:id/summary`); null until loaded or without a client. */
  displayCurrency: string | null;
  /** The instruments the depot holds (the search's "In your depots" group). */
  heldIds: ReadonlySet<string>;
  /** What the depot holds of the picked instrument; null when unknown, "0" when none. */
  held: string | null;
  /** The picked instrument's last price; null when there is none. A held instrument's is the
   *  depot's own valuation price (the summary carries no date, so `asOf` is null); another's
   *  is a live quote with its date. */
  lastPrice: { price: string; asOf: string | null; currency: string } | null;
  /** The rate from the form's currency into the display currency on the form's date; null
   *  when the currencies match, nothing is typed yet, or no rate is known (never 1:1). */
  fxRate: string | null;
}

/**
 * The quiet context around the form (STRUCTURE-add §B4, §B9): what the depot holds of the
 * picked instrument ("You hold 46.2673 in this depot"), its last price with the price's date,
 * and the rate into the display currency for the receipt's ≈ line. Read-only lookups; every
 * failure leaves its part empty, so the form never waits on them.
 */
export function useFormContext({
  client,
  portfolioId,
  selected,
  currency,
  date,
  wantFx,
}: {
  client: AddTransactionClient;
  portfolioId: string;
  selected: Instrument | null;
  currency: string;
  date: string;
  /** Only look the rate up once there is an amount to convert. */
  wantFx: boolean;
}): FormContext {
  const [summary, setSummary] = useState<{
    portfolioId: string;
    displayCurrency: string;
    held: Map<string, string>;
    prices: Map<string, { price: string; currency: string }>;
  } | null>(null);
  const [quote, setQuote] = useState<{
    instrumentId: string;
    value: FormContext["lastPrice"];
  } | null>(null);
  const [fx, setFx] = useState<{ key: string; rate: string | null } | null>(null);

  useEffect(() => {
    if (!client.getSummary || !portfolioId) return;
    let live = true;
    client
      .getSummary(portfolioId)
      .then((s) => {
        if (!live) return;
        setSummary({
          portfolioId,
          displayCurrency: s.displayCurrency,
          held: new Map(
            s.holdings
              .filter((h) => Number(h.quantity) !== 0)
              .map((h) => [h.instrumentId, h.quantity]),
          ),
          // Only a real market price: a holding valued at cost has none to show.
          prices: new Map(
            s.holdings.flatMap((h) =>
              h.price && h.currency && !h.valuedAtCost
                ? [[h.instrumentId, { price: h.price, currency: h.currency }] as const]
                : [],
            ),
          ),
        });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [client, portfolioId]);

  const ownSummary = summary?.portfolioId === portfolioId ? summary : null;
  const valued = selected ? ownSummary?.prices.get(selected.id) : undefined;
  // A held instrument's price comes from the summary, so only ask for a quote otherwise (and
  // only once the summary has answered, or it would race it).
  const quoteFor = selected && ownSummary && !valued ? selected : null;

  useEffect(() => {
    const selected = quoteFor;
    if (!client.getQuote || !selected) return;
    let live = true;
    const id = selected.id;
    client
      .getQuote({
        symbol: selected.symbol,
        market: selected.market,
        assetClass: selected.assetClass,
        currency: selected.currency,
      })
      .then((q) => {
        if (live)
          setQuote({
            instrumentId: id,
            value: q?.price ? { price: q.price, asOf: q.asOf, currency: q.currency } : null,
          });
      })
      .catch(() => live && setQuote({ instrumentId: id, value: null }));
    return () => {
      live = false;
    };
  }, [client, quoteFor]);

  const displayCurrency = ownSummary?.displayCurrency ?? null;
  const fxKey =
    displayCurrency && currency && currency !== displayCurrency && date && wantFx
      ? `${currency}:${displayCurrency}:${date}`
      : null;

  useEffect(() => {
    if (!client.getFxRate || !fxKey) return;
    const [from, to, on] = fxKey.split(":");
    let live = true;
    client
      .getFxRate(from!, to!, on!)
      .then((r) => live && setFx({ key: fxKey, rate: r.rate }))
      .catch(() => live && setFx({ key: fxKey, rate: null }));
    return () => {
      live = false;
    };
  }, [client, fxKey]);

  return {
    displayCurrency,
    heldIds: ownSummary ? heldSet(ownSummary.held) : EMPTY,
    held: selected && ownSummary ? (ownSummary.held.get(selected.id) ?? "0") : null,
    lastPrice: valued
      ? { ...valued, asOf: null }
      : selected && quote?.instrumentId === selected.id
        ? quote.value
        : null,
    fxRate: fxKey && fx?.key === fxKey ? fx.rate : null,
  };
}

const EMPTY: ReadonlySet<string> = new Set();
const heldSets = new WeakMap<Map<string, string>, ReadonlySet<string>>();
/** One Set per loaded summary, so the search's grouping sees a stable value. */
function heldSet(held: Map<string, string>): ReadonlySet<string> {
  let set = heldSets.get(held);
  if (!set) heldSets.set(held, (set = new Set(held.keys())));
  return set;
}
