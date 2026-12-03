"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatMapAmount } from "@/lib/holdings-map/format";
import type { ShadeBasis } from "@/lib/holdings-map/shade";
import { toneOf, type Tone } from "@/lib/tone";
import { formatMoney } from "@/lib/utils";
import { BASIS_KEY, basisPct, formatPct } from "./logic";
import type { MapData, MapDepot, MapGroup, MapPosition } from "./model";

/** What a cell says on a basis: its signed percent, or why it has none. */
export type GainText =
  | { kind: "pct"; text: string; tone: Tone }
  | { kind: "cash" }
  | { kind: "atCost" }
  | { kind: "noFx" }
  | { kind: "none" };

/**
 * The map's words and figures in the current locale: group names, the cells' accessible names
 * (ticker, name, value and gain with its basis, DESIGN.md "Keyboard"), exact and compact money.
 */
export function useMapText(data: MapData, basis: ShadeBasis) {
  const t = useTranslations("HoldingsMap");
  const tc = useTranslations("AssetClass");
  const locale = useLocale();
  return useMemo(() => {
    const depotById = new Map<string, MapDepot>(data.depots.map((d) => [d.id, d]));
    const money = (v: string | number) => formatMoney(Number(v), data.currency, locale);
    const compact = (v: string | number) => formatMapAmount(v, data.currency, locale);
    const basisLabel = t(BASIS_KEY[basis]);

    const groupName = (g: MapGroup): string => {
      if (g.kind === "depot") return depotById.get(g.key ?? "")?.name ?? "";
      if (g.kind === "type") {
        const k = g.key ?? "";
        return tc.has(k) ? tc(k) : k;
      }
      const holder = data.depots.find((d) => d.accountHolderId === g.key)?.holderName;
      return g.key && holder ? holder : t("noOwner");
    };

    const gain = (p: MapPosition): GainText => {
      if (p.cash) return { kind: "cash" };
      if (p.shade.fxMissing) return { kind: "noFx" };
      if (p.shade.valuedAtCost) return { kind: "atCost" };
      const pct = basisPct(p, basis);
      return pct
        ? { kind: "pct", text: formatPct(pct, locale), tone: toneOf(pct.toNumber()) }
        : { kind: "none" };
    };

    const ticker = (p: MapPosition) => (p.cash ? t("cash") : p.ticker || p.name);

    const depotLine = (p: MapPosition) => {
      const d = depotById.get(p.portfolioId);
      if (!d) return "";
      return d.holderName ? `${d.name} · ${d.holderName}` : d.name;
    };

    /** The cell's accessible name. */
    const cellLabel = (p: MapPosition): string => {
      const value = money(p.value);
      if (p.cash) return t("cellCash", { name: p.name, value, depot: depotLine(p) });
      const args = { ticker: p.ticker, name: p.name, value, basis: basisLabel };
      const g = gain(p);
      if (g.kind === "noFx") return t("cellNoFx", args);
      if (g.kind === "atCost") return t("cellAtCost", args);
      if (g.kind === "pct") return t("cellGain", { ...args, gain: g.text });
      return t("cellNoFigure", args);
    };

    /** Quantity × price in the instrument's own currency, or null when there is none. */
    const qtyPrice = (p: MapPosition): string | null => {
      if (p.cash || p.quantity == null || p.price == null || !p.priceCurrency) return null;
      const q = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(
        Number(p.quantity),
      );
      const qty = p.unit === "grams" ? `${q} g` : q;
      return `${qty} × ${formatMoney(Number(p.price), p.priceCurrency, locale)}`;
    };

    return {
      t,
      locale,
      money,
      compact,
      basisLabel,
      groupName,
      gain,
      ticker,
      depotLine,
      cellLabel,
      qtyPrice,
      depot: (id: string) => depotById.get(id),
    };
  }, [data, basis, t, tc, locale]);
}

export type MapText = ReturnType<typeof useMapText>;
