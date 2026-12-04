"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, usePathname } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import Decimal from "decimal.js";
import { formatMoney } from "@/lib/utils";
import { useApiClient } from "@/lib/api";
import {
  barPct,
  computeAllBanner,
  computeIncomeBanner,
  computeTradeBanner,
} from "@/lib/transaction-banners";
import type { AllBannerData, IncomeBannerData, TradeBannerData } from "@/lib/transaction-banners";
import type { Anomaly } from "@portfolio/api-client";
import type { TxRow } from "./types";

const PAGE_SIZE = 25;

export function useAnomalyMap(anomalies: Anomaly[]) {
  return useMemo(() => {
    const m = new Map<string, Anomaly>();
    for (const a of anomalies) {
      if (!a.transactionId) continue;
      const existing = m.get(a.transactionId);
      if (!existing || (existing.severity === "warning" && a.severity === "error")) {
        m.set(a.transactionId, a);
      }
    }
    return m;
  }, [anomalies]);
}

/** The Activity URL after setting/clearing params (falsy value clears) — and resetting
 *  `page` to 1, since the row set changed. Shared with the command bar's "drafts" command. */
export function buildTransactionHref(
  pathname: string,
  currentQuery: string,
  keyOrUpdates: string | Record<string, string | undefined>,
  value?: string,
): string {
  const params = new URLSearchParams(currentQuery);
  const updates: [string, string | undefined][] =
    typeof keyOrUpdates === "string" ? [[keyOrUpdates, value]] : Object.entries(keyOrUpdates);
  for (const [key, v] of updates) {
    if (v) {
      params.set(key, v);
    } else {
      params.delete(key);
    }
  }
  params.set("page", "1");
  return `${pathname}?${params.toString()}`;
}

/**
 * Returns a callback for updating one or more URL query params. Accepts either a single
 * `(key, value)` pair (every chip click) or a batch `{ key: value, ... }` object (e.g.
 * "Clear all" resetting type + year together).
 *
 * The batch form exists because calling the single-key form twice in the same event
 * handler doesn't compose: each call reads `searchParams` from the same pre-navigation
 * closure (React hasn't re-rendered between them), so two sequential `router.push()`
 * calls race each other against that same stale base — whichever transition's RSC fetch
 * resolves last wins, independent of call order, and Next's router cache makes this
 * observable (e.g. closing a Sheet right after a two-key clear could re-surface the
 * first call's stale target). One `router.push()` per event handler avoids the race
 * entirely by construction.
 */
export function useTransactionUrlNav() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return useCallback(
    (keyOrUpdates: string | Record<string, string | undefined>, value?: string) => {
      router.push(buildTransactionHref(pathname, searchParams.toString(), keyOrUpdates, value));
    },
    [router, pathname, searchParams],
  );
}

export function useTransactionBanners(
  activeBannerMode: "all" | "income" | "buy" | "sell" | null,
  summary: {
    totalInvested: string | null;
    totalProceeds: string | null;
    totalIncome: string | null;
  } | null,
  rows: TxRow[],
  scopeCurrency: string,
  locale: string,
  tBanner: (key: string, values?: Record<string, string | number | Date> | undefined) => string,
  yearFilter?: string,
): {
  allBanner: AllBannerData | null;
  incomeBanner: IncomeBannerData | null;
  tradeBanner: TradeBannerData | null;
} {
  const periodLabel = yearFilter ?? tBanner("allTime");

  const allBanner = useMemo(() => {
    if (activeBannerMode !== "all") return null;
    if (summary) {
      const money = (n: number) => formatMoney(n, scopeCurrency, locale);
      const investedTotal = Number(summary.totalInvested ?? 0);
      const proceedsTotal = Number(summary.totalProceeds ?? 0);
      const incomeTotal = Number(summary.totalIncome ?? 0);
      const max = Math.max(investedTotal, proceedsTotal, incomeTotal, 1);
      // The cash-flow mix of the same three server totals. A null, zero or negative total
      // has no share, so it gets no row; decided on the exact decimal ("0.00" is truthy).
      const mixRow = (label: string, total: string | null, n: number) =>
        total != null && new Decimal(total).gt(0)
          ? [
              {
                label,
                value: money(n),
                amount: n,
                pct: barPct(n, max),
              },
            ]
          : [];
      return {
        currency: scopeCurrency,
        tiles: [
          {
            label: tBanner("invested"),
            value: summary.totalInvested ? money(investedTotal) : "—",
            sub: periodLabel,
            tone: "neutral" as const,
          },
          {
            label: tBanner("proceeds"),
            value: summary.totalProceeds ? money(proceedsTotal) : "—",
            sub: periodLabel,
            tone: "neutral" as const,
          },
          {
            label: tBanner("income"),
            value: summary.totalIncome ? money(incomeTotal) : "—",
            sub: periodLabel,
            // Only this server-summary tile names its basis. The no-summary fallback
            // (`computeAllBanner`) is a page-scoped "Income · YTD" over loaded rows with a
            // different definition, so it deliberately has none — don't "fix" the asymmetry.
            basis: tBanner("incomeBasis"),
            tone: "neutral" as const,
          },
        ],
        mix: [
          ...mixRow(tBanner("buys"), summary.totalInvested, investedTotal),
          ...mixRow(tBanner("sells"), summary.totalProceeds, proceedsTotal),
          ...mixRow(tBanner("income"), summary.totalIncome, incomeTotal),
        ],
      };
    }
    return computeAllBanner(rows, scopeCurrency, locale, {
      invested: tBanner("invested"),
      proceeds: tBanner("proceeds"),
      incomeYtd: tBanner("incomeYtd"),
      buysCount: (n: number) => tBanner("buysCount", { count: n }),
      sellsCount: (n: number) => tBanner("sellsCount", { count: n }),
      vsLastYear: (pct: string) => tBanner("vsLastYear", { pct }),
      buys: tBanner("buys"),
      sells: tBanner("sells"),
      income: tBanner("income"),
    });
  }, [activeBannerMode, summary, rows, scopeCurrency, locale, tBanner, periodLabel]);

  const incomeBanner = useMemo(() => {
    if (activeBannerMode !== "income") return null;
    const fromRows = computeIncomeBanner(rows, scopeCurrency, locale, {
      vsLastYear: (pct: string) => tBanner("vsLastYear", { pct }),
      new: tBanner("newIncome"),
      perMonth: (amount: string) => tBanner("perMonth", { amount }),
      dividends: tBanner("dividends"),
      couponsInterest: tBanner("couponsInterest"),
      other: tBanner("otherIncome"),
    });
    // `rows` is only the first loaded page in the portfolio and all scopes, so a headline
    // summed from it would understate income. The server total covers the whole filtered
    // set; the row-derived YTD figure stays only where the rows are complete (holder scope).
    if (!summary?.totalIncome || !fromRows) return fromRows;
    return {
      ...fromRows,
      headline: {
        label: periodLabel,
        value: formatMoney(Number(summary.totalIncome), scopeCurrency, locale),
        basis: tBanner("incomeBasis"),
      },
    };
  }, [activeBannerMode, summary, rows, scopeCurrency, locale, tBanner, periodLabel]);

  const tradeBanner = useMemo(() => {
    if (activeBannerMode !== "buy" && activeBannerMode !== "sell") return null;
    if (summary) {
      const total = activeBannerMode === "buy" ? summary.totalInvested : summary.totalProceeds;
      if (!total) return null;
      const money = (n: number) => formatMoney(n, scopeCurrency, locale);
      // avg and bySymbol reflect only the currently-loaded page, not the
      // full transaction set — the summary total above is cross-page accurate,
      // but the server doesn't provide per-symbol aggregation or avg to match.
      const fromRows = computeTradeBanner(rows, activeBannerMode, scopeCurrency, locale);
      if (fromRows) {
        return { ...fromRows, total: money(Number(total)) };
      }
      return {
        currency: scopeCurrency,
        total: money(Number(total)),
        count: 0,
        avg: "—",
        bySymbol: [],
      };
    }
    return computeTradeBanner(rows, activeBannerMode, scopeCurrency, locale);
  }, [activeBannerMode, summary, rows, scopeCurrency, locale]);

  return { allBanner, incomeBanner, tradeBanner };
}

export function useTransactionPagination(
  rows: TxRow[],
  total: number | undefined,
  typeFilter: string | undefined,
  yearFilterProp: string | undefined,
  searchQuery: string | undefined,
  portfolioId: string | undefined,
  showFlagged: boolean,
  instrumentId: string | undefined,
  statusFilter?: "draft",
) {
  const [accumulatedRows, setAccumulatedRows] = useState<TxRow[]>(rows);
  const [currentPage, setCurrentPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [prevRows, setPrevRows] = useState(rows);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  if (prevRows !== rows) {
    setPrevRows(rows);
    setAccumulatedRows(rows);
    setCurrentPage(1);
  }

  const handleLoadMore = useCallback(
    async (sortedRowsLength: number) => {
      if (visibleCount < sortedRowsLength) {
        setVisibleCount((n) => n + PAGE_SIZE);
        return;
      }
      if (showFlagged) return;
      if (accumulatedRows.length < (total ?? 0)) {
        setLoadingMore(true);
        try {
          const params = new URLSearchParams({
            page: String(currentPage + 1),
            pageSize: "25",
          });
          if (typeFilter) params.set("type", typeFilter);
          if (yearFilterProp) params.set("year", yearFilterProp);
          if (searchQuery) params.set("q", searchQuery);
          if (instrumentId) params.set("instrumentId", instrumentId);
          if (statusFilter) params.set("status", statusFilter);
          const basePath = portfolioId
            ? `/api/backend/portfolios/${portfolioId}/transactions`
            : "/api/backend/networth/transactions";
          const res = await fetch(`${basePath}?${params}`);
          const data = await res.json();
          setAccumulatedRows((prev) => [...prev, ...data.rows]);
          setCurrentPage((p) => p + 1);
          setVisibleCount((n) => n + data.rows.length);
        } finally {
          setLoadingMore(false);
        }
      }
    },
    [
      visibleCount,
      accumulatedRows.length,
      total,
      currentPage,
      typeFilter,
      yearFilterProp,
      searchQuery,
      portfolioId,
      showFlagged,
      instrumentId,
      statusFilter,
    ],
  );

  return { accumulatedRows, loadingMore, handleLoadMore, visibleCount, setVisibleCount };
}

export function useFlaggedRows(
  showFlagged: boolean,
  anomalyByTxId: Map<string, Anomaly>,
  portfolioId: string | undefined,
) {
  const api = useApiClient();
  const flaggedIds = useMemo(() => [...anomalyByTxId.keys()], [anomalyByTxId]);
  const flaggedIdsKey = `${portfolioId ?? ""}:${flaggedIds.join(",")}`;
  const [flaggedRows, setFlaggedRows] = useState<TxRow[] | null>(null);
  const [flaggedLoading, setFlaggedLoading] = useState(false);
  const [loadedFlaggedKey, setLoadedFlaggedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!showFlagged || flaggedIds.length === 0 || loadedFlaggedKey === flaggedIdsKey) return;
    let cancelled = false;
    (async () => {
      setFlaggedLoading(true);
      try {
        const fetched = portfolioId
          ? await api.listTransactionsByIds(portfolioId, flaggedIds)
          : await api.listNetworthTransactionsByIds(flaggedIds);
        if (cancelled) return;
        setFlaggedRows(fetched);
        setLoadedFlaggedKey(flaggedIdsKey);
      } finally {
        if (!cancelled) setFlaggedLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showFlagged, flaggedIds, flaggedIdsKey, loadedFlaggedKey, portfolioId, api]);

  return { flaggedRows, flaggedLoading, flaggedIds };
}
