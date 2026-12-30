import { Decimal } from "decimal.js";
import type { PortfolioSummary } from "../valuation.js";
import type {
  AllocationInstrumentMeta,
  TopHolding,
  ConcentrationInfo,
  AllocationBreakdown,
} from "./types.js";
import { marketToRegion, currencyToRegion, countryToRegion, normalizeSector } from "./maps.js";
import { add, sortedSlices } from "./helpers.js";

export function allocationBreakdown(
  summary: PortfolioSummary,
  instruments: Map<string, AllocationInstrumentMeta> | Record<string, AllocationInstrumentMeta>,
): AllocationBreakdown {
  const meta = (id: string): AllocationInstrumentMeta | undefined =>
    instruments instanceof Map ? instruments.get(id) : instruments[id];

  const netExposure = Object.values(summary.exposureByCurrency).reduce(
    (acc, v) => acc.add(v),
    new Decimal(0),
  );

  const byAssetClass = new Map<string, Decimal>();
  const byRegion = new Map<string, Decimal>();
  const byCountry = new Map<string, Decimal>();
  const bySector = new Map<string, Decimal>();
  const byIndustry = new Map<string, Decimal>();
  const holdingsByCcy = new Map<string, Decimal>();

  let holdingsTotal = new Decimal(0);
  let unattributedHoldings = new Decimal(0);

  const pricedHoldings: Array<{
    instrumentId: string;
    name: string | undefined;
    assetClass: string | undefined;
    mv: Decimal;
  }> = [];

  for (const h of summary.holdings) {
    if (h.marketValueDisplay == null) continue;
    const mv = new Decimal(h.marketValueDisplay);
    const m = meta(h.instrumentId);

    add(byAssetClass, m?.assetClass ?? "unknown", mv);

    if (m?.countryWeights && Object.keys(m.countryWeights).length > 0) {
      let sumW = 0;
      for (const [country, w] of Object.entries(m.countryWeights)) {
        if (w > 0) {
          add(byRegion, countryToRegion(country), mv.mul(w));
          add(byCountry, country, mv.mul(w));
          sumW += w;
        }
      }
      if (sumW < 0.9999) {
        add(byRegion, marketToRegion(m?.market ?? ""), mv.mul(1 - sumW));
        add(byCountry, m?.country ?? m?.market ?? "Other", mv.mul(1 - sumW));
      }
    } else {
      add(byRegion, marketToRegion(m?.market ?? ""), mv);
      add(byCountry, m?.country ?? m?.market ?? "Other", mv);
    }

    if (m?.sectorWeights && Object.keys(m.sectorWeights).length > 0) {
      let sumW = 0;
      for (const [sector, w] of Object.entries(m.sectorWeights)) {
        if (w > 0) {
          add(bySector, normalizeSector(sector), mv.mul(w));
          sumW += w;
        }
      }
      if (sumW < 0.9999) {
        add(bySector, "Other", mv.mul(1 - sumW));
      }
      add(byIndustry, "uncategorized", mv);
    } else if (m?.sector) {
      add(bySector, normalizeSector(m.sector), mv);
      add(byIndustry, m?.industry ?? "uncategorized", mv);
    } else {
      add(bySector, "uncategorized", mv);
      add(byIndustry, m?.industry ?? "uncategorized", mv);
    }

    // At-cost holdings (`valuedAtCost`, no usable quote) carry `currency: null` but
    // `summarizePortfolio` books their value into `exposureByCurrency` under the
    // cost currency — attribute them there too, or the residual below would count
    // them a second time as "cash" (audit B7).
    const holdingCcy = h.currency ?? h.costCurrency;
    if (h.costCurrencyMixed) {
      // A merged row whose depots carry different cost currencies: its value sits in
      // `exposureByCurrency` split across currencies the row no longer names (an at-cost depot
      // books under its cost currency, even beside a priced one that gives the row a currency).
      // Remember it so the residual below does not book it again as cash (#1302).
      unattributedHoldings = unattributedHoldings.add(mv);
    } else if (holdingCcy != null) {
      add(holdingsByCcy, holdingCcy, mv);
    }

    holdingsTotal = holdingsTotal.add(mv);
    pricedHoldings.push({
      instrumentId: h.instrumentId,
      name: m?.name,
      assetClass: m?.assetClass,
      mv,
    });
  }

  // Cash per currency. Normally the exposure not explained by a holding's currency; a merged
  // mixed-cost-currency at-cost row hides its currency split, so the residual cannot tell its
  // value from cash — then take the exact cash from `cashDisplay` instead (#1302).
  const cashByCcy = new Map<string, Decimal>();
  if (unattributedHoldings.gt(0) && summary.cashDisplay) {
    for (const [ccy, amount] of Object.entries(summary.cashDisplay)) {
      const c = new Decimal(amount);
      if (c.gt(0)) cashByCcy.set(ccy, c);
    }
  } else {
    for (const [ccy, exposureDisplay] of Object.entries(summary.exposureByCurrency)) {
      const r = new Decimal(exposureDisplay).sub(holdingsByCcy.get(ccy) ?? new Decimal(0));
      if (r.gt(0)) cashByCcy.set(ccy, r);
    }
  }

  let cashTotal = new Decimal(0);
  for (const [ccy, cashInCcy] of cashByCcy) {
    add(byRegion, currencyToRegion(ccy), cashInCcy);
    cashTotal = cashTotal.add(cashInCcy);
  }
  if (cashTotal.gt(0)) {
    add(byAssetClass, "cash", cashTotal);
  }

  // Shares are of what is actually emitted. The net exposure also carries negative cash, which
  // no slice shows, so dividing by it would push the parts past 100% (#1750). Only
  // `byCurrency` keeps the net exposure as its denominator.
  const sliceTotal = holdingsTotal.add(cashTotal);

  const byCurrencyMap = new Map<string, Decimal>(
    Object.entries(summary.exposureByCurrency)
      .filter(([, v]) => new Decimal(v).gt(0))
      .map(([k, v]) => [k, new Decimal(v)]),
  );

  const topHoldings: TopHolding[] = pricedHoldings
    .sort((a, b) => b.mv.comparedTo(a.mv))
    .slice(0, 20)
    .map((h) => ({
      instrumentId: h.instrumentId,
      name: h.name,
      assetClass: h.assetClass,
      value: h.mv.toString(),
      pct: (() => {
        if (sliceTotal.isZero()) return 0;
        return h.mv.div(sliceTotal).mul(100).toDecimalPlaces(4).toNumber();
      })(),
    }));

  return {
    byAssetClass: sortedSlices(byAssetClass, sliceTotal),
    byCurrency: sortedSlices(byCurrencyMap, netExposure),
    byRegion: sortedSlices(byRegion, sliceTotal),
    byCountry: sortedSlices(byCountry, sliceTotal),
    bySector: sortedSlices(bySector, sliceTotal),
    byIndustry: sortedSlices(byIndustry, sliceTotal),
    topHoldings,
    concentration: concentration(topHoldings),
  };
}

export function concentration(holdings: TopHolding[]): ConcentrationInfo {
  const hhi = Math.round(holdings.reduce((acc, h) => acc + h.pct * h.pct, 0));
  const top1Pct = holdings[0]?.pct ?? 0;
  const top5Pct = holdings.slice(0, 5).reduce((a, h) => a + h.pct, 0);

  let label: ConcentrationInfo["label"];
  if (hhi < 1500) label = "diversified";
  else if (hhi < 2500) label = "moderate";
  else label = "concentrated";

  return { hhi, top1Pct, top5Pct, label };
}
