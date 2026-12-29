import type { MarketDataProvider } from "@portfolio/market-data";
import type { ProviderUsage } from "@portfolio/market-data";

export interface ResolvedSecret {
  apiKey?: string;
  url?: string;
}

export interface ProviderDescriptor {
  id: string;
  label: string;
  defaultPriority: number;
  configured: (secrets?: ResolvedSecret) => boolean;
  create: (secrets?: ResolvedSecret) => MarketDataProvider;
  goldMarket?: string;
  keyEnvVar?: "TWELVEDATA_API_KEY" | "GOLDAPI_KEY" | "EODHD_API_KEY" | "COINGECKO_API_KEY";
}

export interface ResolvedProvider {
  id: string;
  label: string;
  configured: boolean;
  enabled: boolean;
  priority: number;
}

export interface GoldSource {
  market: string;
  label: string;
}

export interface ProviderUsageView extends ProviderUsage {
  source: "provider" | "local";
}
