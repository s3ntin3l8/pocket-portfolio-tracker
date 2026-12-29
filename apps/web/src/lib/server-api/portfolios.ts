import type { Portfolio } from "@portfolio/api-client";
import { getServerApi, listPortfoliosCached, type PortfolioWithValue } from "./_shared";
import { classifyFailure, type DataFailure } from "@/lib/data-status";

export async function loadPortfoliosList(): Promise<
  { status: "ok"; portfolios: Portfolio[] } | (DataFailure & { portfolios: Portfolio[] })
> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized", portfolios: [] };
  try {
    const list = await listPortfoliosCached();
    return { status: "ok", portfolios: list };
  } catch (err) {
    return { ...classifyFailure(err), portfolios: [] };
  }
}

export async function loadPortfolios(): Promise<
  { status: "ok"; portfolios: PortfolioWithValue[] } | (DataFailure & { portfolios: [] })
> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized", portfolios: [] };
  try {
    const [list, values] = await Promise.all([listPortfoliosCached(), api.listPortfolioValues()]);
    const valueMap = new Map(values.map((v) => [v.id, v.netWorth]));
    const portfolios = list.map((portfolio) => ({
      portfolio,
      netWorth: valueMap.get(portfolio.id) ?? "0",
    }));
    return { status: "ok", portfolios };
  } catch (err) {
    return { ...classifyFailure(err), portfolios: [] };
  }
}

export async function loadPortfolioList(): Promise<Portfolio[]> {
  const api = await getServerApi();
  if (!api) return [];
  try {
    return await listPortfoliosCached();
  } catch {
    return [];
  }
}
