import type { PortfolioTaxAllocationYear } from "./types-tax.js";

/** The request helper bound by `createRequester(config)`; structurally its `request`. */
export type ApiRequester = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** One depot's per-year FSA allocation routes (docs/tax.md "Per-depot FSA usage"), spread
 *  into `createApiClient` so the client type still carries them. */
export function portfolioTaxAllocationMethods(request: ApiRequester) {
  return {
    /** One depot's per-year FSA allocation (docs/tax.md); null when the year has no row. */
    getPortfolioTaxAllocation: (portfolioId: string, taxYear: number) =>
      request<PortfolioTaxAllocationYear>(
        "GET",
        `/portfolios/${portfolioId}/tax-allocation?taxYear=${taxYear}`,
      ),
    /** Replaces the year's allocation; a null deletes the year's row. */
    setPortfolioTaxAllocation: (
      portfolioId: string,
      data: { taxYear: number; taxAllowanceAnnual?: string | null },
    ) =>
      request<PortfolioTaxAllocationYear>("PUT", `/portfolios/${portfolioId}/tax-allocation`, data),
  };
}
