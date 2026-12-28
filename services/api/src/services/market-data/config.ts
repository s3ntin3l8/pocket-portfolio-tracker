import type { AppConfig } from "../../plugins/env.js";

export type MarketDataConfig = Pick<
  AppConfig,
  | "TWELVEDATA_API_KEY"
  | "GOLDAPI_KEY"
  | "EODHD_API_KEY"
  | "COINGECKO_API_KEY"
  | "OPENFIGI_API_KEY"
  | "ANTAM_BUYBACK_URL"
  | "GALERI24_BUYBACK_URL"
  | "UBS_BUYBACK_URL"
  | "NAV_BASE_URL"
  | "BORSE_FRANKFURT_ENABLED"
>;

let current: MarketDataConfig = {
  TWELVEDATA_API_KEY: "",
  GOLDAPI_KEY: "",
  EODHD_API_KEY: "",
  COINGECKO_API_KEY: "",
  OPENFIGI_API_KEY: "",
  ANTAM_BUYBACK_URL: "",
  GALERI24_BUYBACK_URL: "",
  UBS_BUYBACK_URL: "",
  NAV_BASE_URL: "",
  BORSE_FRANKFURT_ENABLED: false,
};

export function configureMarketData(config: MarketDataConfig): void {
  current = config;
}

export function marketDataConfig(): MarketDataConfig {
  return current;
}
