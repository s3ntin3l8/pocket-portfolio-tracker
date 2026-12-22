import type { InstrumentRef } from "../src/index.js";

export function mockFetch(
  responder: (url: string, init?: RequestInit) => { ok?: boolean; status?: number; body: unknown },
) {
  return (async (url: string, init?: RequestInit) => {
    const { ok = true, status, body } = responder(url, init);
    return { ok, status: status ?? (ok ? 200 : 500), json: async () => body } as Response;
  }) as unknown as typeof fetch;
}

export const bbca: InstrumentRef = {
  symbol: "BBCA",
  market: "IDX",
  assetClass: "equity",
  currency: "IDR",
};
