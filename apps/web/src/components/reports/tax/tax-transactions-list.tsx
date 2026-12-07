"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Transaction } from "@portfolio/api-client";
import { useApiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatMoney } from "@/lib/utils";

/** How many ids one request asks the transaction list for (`?ids=`): keeps the URL short. */
export const IDS_BATCH = 200;

/** `ids` cut into request-sized batches, in order. */
export function idBatches(ids: readonly string[], size = IDS_BATCH): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

type State =
  | { status: "loading"; rows: Transaction[] }
  | { status: "ready"; rows: Transaction[] }
  | { status: "error"; rows: Transaction[] };

/**
 * The transactions behind a tax figure, read from the transaction list by id (`/networth/
 * transactions?ids=`) a batch of {@link IDS_BATCH} at a time: the first batch on open, the next
 * on "Show more". Each row shows what the list already carries (date, instrument, type and the
 * tax withheld on it, in its own currency); nothing is re-derived here.
 */
export function TaxTransactionsList({ ids, label }: { ids: readonly string[]; label: string }) {
  const t = useTranslations("Tax.drill");
  const tType = useTranslations("TxType");
  const locale = useLocale();
  const api = useApiClient();
  const batches = React.useMemo(() => idBatches(ids), [ids]);
  const [loaded, setLoaded] = React.useState(0);
  const [state, setState] = React.useState<State>({ status: "loading", rows: [] });

  /** One batch's rows, in the ids' order (the API's); the list answers in its own order. */
  const fetchBatch = React.useCallback(
    async (index: number) => {
      const batch = batches[index] ?? [];
      const rows = await api.listNetworthTransactionsByIds(batch);
      const byId = new Map(rows.map((r) => [r.id, r]));
      return batch.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    },
    [api, batches],
  );

  // The first batch on open (the overlay mounts this list per opened figure).
  React.useEffect(() => {
    let cancelled = false;
    fetchBatch(0).then(
      (rows) => {
        if (cancelled) return;
        setState({ status: "ready", rows });
        setLoaded(1);
      },
      () => {
        if (!cancelled) setState({ status: "error", rows: [] });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [fetchBatch]);

  /** The next batch ("Show more"), or the one that failed ("Try again"). */
  const loadNext = async () => {
    setState((s) => ({ status: "loading", rows: s.rows }));
    try {
      const rows = await fetchBatch(loaded);
      setState((s) => ({ status: "ready", rows: [...s.rows, ...rows] }));
      setLoaded((n) => n + 1);
    } catch {
      setState((s) => ({ status: "error", rows: s.rows }));
    }
  };

  const typeLabel = (type: string) => (tType.has(type) ? tType(type) : type);
  const more = loaded < batches.length;

  return (
    <section aria-label={label} className="grid">
      <h3 className="pb-1.5 text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
        {t("payments", { count: ids.length })}
      </h3>
      <ul className="grid" aria-busy={state.status === "loading"}>
        {state.rows.map((row) => (
          <li
            key={row.id}
            className="flex min-w-0 items-baseline justify-between gap-3 border-t border-line py-2"
          >
            <span className="grid min-w-0">
              <span className="truncate font-medium">
                {row.instrument?.symbol ?? row.description ?? typeLabel(row.type)}
              </span>
              <span className="text-body-sm text-muted-foreground">
                {formatDate(row.executedAt.slice(0, 10), locale)} · {typeLabel(row.type)}
              </span>
            </span>
            <span className="grid text-right">
              <span className="tabular whitespace-nowrap font-medium">
                {row.tax == null ? "—" : formatMoney(Number(row.tax), row.currency, locale)}
              </span>
              <span className="text-body-sm text-muted-foreground">{t("taxOnPayment")}</span>
            </span>
          </li>
        ))}
        {state.status === "loading" &&
          Array.from({ length: Math.min(3, ids.length) }).map((_, i) => (
            <li key={`sk-${i}`} className="border-t border-line py-2">
              <Skeleton className="h-9 w-full" />
            </li>
          ))}
      </ul>
      {state.status === "error" && (
        <div role="alert" className="grid gap-2 border-t border-line pt-2.5">
          <p className="text-body-sm text-muted-foreground">{t("loadError")}</p>
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => void loadNext()}
          >
            {t("retry")}
          </Button>
        </div>
      )}
      {state.status === "ready" && more && (
        <Button
          type="button"
          variant="outline"
          className="mt-2 justify-self-start"
          onClick={() => void loadNext()}
        >
          {t("showMore", { count: ids.length - loaded * IDS_BATCH })}
        </Button>
      )}
    </section>
  );
}
