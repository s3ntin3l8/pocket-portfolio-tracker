"use client";

import { useEffect, useMemo, useState } from "react";
import type { Instrument } from "@portfolio/api-client";
import type { AddTransactionClient } from "./use-transaction-form";
import type { HeldIn, HoldingDepot } from "./search-results";

export interface FormContext {
  /** The display currency (`/portfolios/:id/summary`); null until loaded or without a client. */
  displayCurrency: string | null;
  /** The depots that hold each instrument (the search's "In your depots" group): every depot
   *  once the net worth has answered, until then (or without it) only the current one. */
  heldIn: HeldIn;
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
  wantHeld = false,
}: {
  client: AddTransactionClient;
  portfolioId: string;
  selected: Instrument | null;
  currency: string;
  date: string;
  /** Only look the rate up once there is an amount to convert. */
  wantFx: boolean;
  /** Look up what every depot holds (one `/networth` call) once a search starts. */
  wantHeld?: boolean;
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
  const [allHeld, setAllHeld] = useState<Map<string, HoldingDepot[]> | null>(null);
  const getNetWorth = client.getNetWorth;
  // Asked once per form, on the first search: picking a result or adding another clears the
  // query, and that must neither drop an answer in flight nor ask again.
  const [askHeld, setAskHeld] = useState(false);
  if (wantHeld && getNetWorth && !askHeld) setAskHeld(true);

  // Every depot's holdings: the search lists a match held in any depot.
  useEffect(() => {
    if (!askHeld || !getNetWorth) return;
    let live = true;
    getNetWorth()
      .then((nw) => {
        if (!live) return;
        const map = new Map<string, HoldingDepot[]>();
        for (const p of nw.byPortfolio ?? [])
          for (const h of p.holdings)
            if (Number(h.quantity) !== 0) {
              const depots = map.get(h.instrumentId) ?? [];
              if (!depots.some((d) => d.id === p.portfolioId))
                depots.push({ id: p.portfolioId, name: p.name });
              map.set(h.instrumentId, depots);
            }
        setAllHeld(map);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [getNetWorth, askHeld]);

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

  const ownHeld = ownSummary?.held ?? null;
  const heldIn = useMemo(
    () => heldInFor(allHeld, ownHeld, portfolioId),
    [allHeld, ownHeld, portfolioId],
  );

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
    heldIn,
    held: selected && ownSummary ? (ownSummary.held.get(selected.id) ?? "0") : null,
    lastPrice: valued
      ? { ...valued, asOf: null }
      : selected && quote?.instrumentId === selected.id
        ? quote.value
        : null,
    fxRate: fxKey && fx?.key === fxKey ? fx.rate : null,
  };
}

const EMPTY: HeldIn = new Map();

/**
 * The depots holding each instrument. The current depot's own summary decides for the current
 * depot (it loads first and is the one being added to); the net worth adds every other depot.
 * A depot's name comes from the net worth; the form names depots from its own list first.
 */
export function heldInFor(
  all: ReadonlyMap<string, readonly HoldingDepot[]> | null,
  own: ReadonlyMap<string, string> | null,
  portfolioId: string,
): HeldIn {
  if (!all && !own) return EMPTY;
  const map = new Map<string, HoldingDepot[]>();
  let ownName = "";
  for (const [id, depots] of all ?? []) {
    for (const d of depots) if (d.id === portfolioId) ownName = d.name;
    const others = own ? depots.filter((d) => d.id !== portfolioId) : depots;
    if (others.length) map.set(id, [...others]);
  }
  for (const id of own?.keys() ?? [])
    map.set(id, [{ id: portfolioId, name: ownName }, ...(map.get(id) ?? [])]);
  return map;
}
