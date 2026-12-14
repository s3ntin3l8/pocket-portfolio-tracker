"use client";

import { Fragment, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { Instrument } from "@portfolio/api-client";
import { InstrumentLogo } from "@/components/instrument-logo";
import { marketLabel } from "@/lib/market-label";
import { DepotMark, type DepotOption } from "./depot-field";
import type { HoldingDepot } from "./search-results";

/** The first depot's name keeps this much width, so at least 12 characters of it show. */
const NAME_CH = 13;
/** Up to this many further depots show their mark; more (or one without a mark) show "+N". */
const MAX_MARKS = 2;

/** The bordered list the result rows sit in. */
export function ResultList({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-strip shadow-[inset_0_0_0_1px_var(--line)]">
      {children}
    </ul>
  );
}

/** A labelled group of result rows. */
export function ResultGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="grid gap-1">
      <span className="px-0.5 text-xs font-semibold uppercase tracking-label text-muted-foreground">
        {label}
      </span>
      <ResultList>{children}</ResultList>
    </div>
  );
}

/**
 * One search result, two lines at the picked row's height (3.5rem). Line 1: symbol and name
 * (the name truncates only once it has the full width). Line 2, quiet: for a held instrument the
 * first depot that holds it (the current one if it does) as mark and name and the further ones
 * as marks only, then the market and the ISIN, and the currency at the right. The ISIN gives way
 * first. The button's name is its text: symbol, name, every depot (with its holder), market,
 * ISIN and currency.
 */
export function ResultRow({
  item,
  isin,
  depots,
  depotOptions,
  portfolioId,
  thisDepot,
  onPick,
}: {
  item: Pick<Instrument, "symbol" | "name" | "market" | "assetClass" | "currency">;
  isin?: string | null;
  depots?: readonly HoldingDepot[];
  depotOptions?: readonly DepotOption[];
  portfolioId?: string;
  thisDepot?: string;
  onPick: () => void;
}) {
  const tMarket = useTranslations("Market");
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        className="flex min-h-14 w-full items-center gap-2.5 px-3.5 py-1.5 text-left hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <InstrumentLogo
          label={item.symbol}
          symbol={item.symbol}
          market={item.market}
          assetClass={item.assetClass}
          className="size-8 shrink-0 rounded-tile"
        />
        <span className="grid min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2 text-body">
            <span className="shrink-0 font-medium">{item.symbol}</span>{" "}
            <span className="min-w-0 truncate text-body-sm text-muted-foreground">{item.name}</span>
          </span>{" "}
          <span className="flex min-w-0 items-center gap-3 text-xs leading-5 text-muted-foreground">
            <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
              {depots && depots.length > 0 && (
                <Depots
                  depots={depots}
                  options={depotOptions}
                  portfolioId={portfolioId}
                  thisDepot={thisDepot}
                />
              )}{" "}
              {/* A provider may not name the exchange: no label then, and no dot after it. */}
              {item.market && (
                <span className="shrink-0">{marketLabel(tMarket, item.market)}</span>
              )}{" "}
              {isin && (
                <span className="min-w-0 shrink-[999] truncate">
                  {item.market && "· "}
                  {isin}
                </span>
              )}
            </span>{" "}
            {item.currency && <span className="shrink-0">{item.currency}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

/** The depots on line 2. The marks are decorative here: the text beside them names each depot. */
function Depots({
  depots,
  options,
  portfolioId,
  thisDepot,
}: {
  depots: readonly HoldingDepot[];
  options?: readonly DepotOption[];
  portfolioId?: string;
  thisDepot?: string;
}) {
  const [first, ...rest] = depots.map((d) => {
    const option = options?.find((o) => o.id === d.id);
    return {
      id: d.id,
      option,
      name: option?.name || (d.id === portfolioId ? thisDepot : undefined) || "",
      holder: option?.accountHolder,
    };
  });
  if (!first.name) return null;
  const marks = rest.length <= MAX_MARKS && rest.every((d) => d.option?.depotCode);
  const long = first.name.length > NAME_CH;
  const mark = (option: DepotOption) => (
    <span aria-hidden className="flex shrink-0">
      <DepotMark depot={option} small />
    </span>
  );
  return (
    <>
      {first.option && mark(first.option)}
      <span
        className={long ? "truncate" : "shrink-0"}
        style={long ? { minWidth: `${NAME_CH}ch` } : undefined}
      >
        {first.name}
      </span>{" "}
      {/* Whose depot: the mark shows it, a screen reader hears it. */}
      {first.holder && <span className="sr-only">{first.holder}</span>}{" "}
      {rest.map((d) => {
        const srText = [d.name, d.holder].filter(Boolean).join(" ");
        return (
          <Fragment key={d.id}>
            {marks && d.option && mark(d.option)}
            {srText && <span className="sr-only">{srText}</span>}{" "}
          </Fragment>
        );
      })}
      {!marks && rest.length > 0 && (
        <span aria-hidden className="shrink-0">
          +{rest.length}
        </span>
      )}
      <span aria-hidden className="shrink-0">
        ·
      </span>
    </>
  );
}
