import type { ApiClient } from "@portfolio/api-client";
import type { AddTransactionInitial } from "@/components/add-transaction-form";
import { localToday } from "@/components/add-transaction-form/use-transaction-form";

export async function loadHarvestPrefill(
  api: ApiClient,
  instrumentId: string,
  portfolioId: string,
): Promise<AddTransactionInitial | null> {
  try {
    const [instrument, summary] = await Promise.all([
      api.getInstrument(instrumentId),
      portfolioId ? api.getSummary(portfolioId) : Promise.resolve(null),
    ]);
    const holding = summary?.holdings.find((h) => h.instrumentId === instrumentId);
    return {
      type: "sell",
      instrumentId,
      instrument: {
        symbol: instrument.symbol,
        name: instrument.name,
        assetClass: instrument.assetClass,
        unit: instrument.unit,
      },
      quantity: holding?.quantity ?? "",
      price: "",
      fees: "",
      currency: instrument.currency,
      executedAt: localToday(),
    };
  } catch {
    return null;
  }
}
