"use client";

import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle } from "lucide-react";
import type { ExcludedTrade } from "@portfolio/api-client";
import { formatMoney } from "@/lib/utils";

// `collectFxMissing` (the server-side aggregator) lives in `@/lib/fx-missing` — this file
// is a client module, and a function exported from here cannot be called by a server
// component (React: "Attempted to call collectFxMissing() from the server").

/**
 * Non-blocking notice that some amounts on the page had no exchange rate and are left
 * out of its totals (audit B2: never converted 1:1, never a failed page). Renders
 * nothing when every rate resolved.
 */
export function FxMissingBanner({
  currencies,
  excluded,
}: {
  currencies: string[] | null | undefined;
  /** Trades left out for the missing rate: a second line names them with their own-currency
   *  figures ("SHOP (1 closed trade, CA$29.10 realized)"). Realized P&L only. */
  excluded?: ExcludedTrade[];
}) {
  const t = useTranslations("FxMissing");
  const locale = useLocale();
  if (!currencies || currencies.length === 0) return null;
  const items = excludedItems(excluded ?? []).map((i) => {
    const parts = [
      i.closed > 0 ? t("excludedClosed", { count: i.closed }) : null,
      i.open > 0 ? t("excludedOpen", { count: i.open }) : null,
      i.closed > 0
        ? t("excludedRealized", { amount: formatMoney(i.realized, i.currency, locale) })
        : null,
    ].filter(Boolean);
    return `${i.symbol} (${parts.join(", ")})`;
  });
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-warn-strong"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        <span className="font-semibold">{t("title")}</span>{" "}
        {t("body", { currencies: currencies.join(", "), count: currencies.length })}
        {items.length > 0 && (
          <span className="mt-1 block" data-testid="fx-missing-excluded">
            {t("excludedLead", { items: items.join("; "), count: items.length })}
          </span>
        )}
      </span>
    </div>
  );
}

/** One entry per instrument and currency: its trade counts and the closed trades' realized P&L (own currency). */
function excludedItems(excluded: ExcludedTrade[]) {
  const byKey = new Map<
    string,
    { symbol: string; currency: string; closed: number; open: number; realized: number }
  >();
  for (const tr of excluded) {
    const key = `${tr.instrumentId}:${tr.currency}`;
    const cur = byKey.get(key) ?? {
      symbol: tr.instrument?.symbol ?? tr.instrumentId.slice(0, 8),
      currency: tr.currency,
      closed: 0,
      open: 0,
      realized: 0,
    };
    if (tr.status === "closed") cur.closed += 1;
    else cur.open += 1;
    if (tr.status === "closed") cur.realized += Number(tr.realizedPnL);
    byKey.set(key, cur);
  }
  return [...byKey.values()];
}
