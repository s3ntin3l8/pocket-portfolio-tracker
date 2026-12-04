import type { TaxDistributionDepot } from "@portfolio/api-client";
import { depotCode, type DepotCodePortfolio } from "@/lib/holdings-map/depot-code";
import type { FsaDepot } from "@/components/tax/tax-cards";

/** The portfolio fields the FSA depot list reads. */
export interface FsaPortfolio extends DepotCodePortfolio {
  name: string;
  taxAllowanceAnnual: string | null;
}

/**
 * The depots whose FSA allocations make up a holder's `distribution` (the same set the API sums:
 * every portfolio of that account holder; without a holder, the one portfolio the entry stands
 * for), each with its allocation and depot code. A depot without an allocation is listed only
 * when the API reports income there beyond it (its bank withholds tax on all of it), so the
 * rows account for the holder's figure; the largest allocation comes first. Codes are computed over `all` portfolios, so a depot has
 * the same code here as everywhere else.
 *
 * `usage` is the API's per-depot FSA usage (`distribution.depots`), matched by portfolio id.
 * Nothing is derived here: a depot the API sent no row for (or an API that predates the
 * field) has `used: null`, shown as "—", never as 0.
 */
export function fsaDepots(
  holder: { accountHolderId: string | null; entryId: string },
  all: readonly FsaPortfolio[],
  usage?: readonly TaxDistributionDepot[],
): FsaDepot[] {
  const mine = holder.accountHolderId
    ? all.filter((p) => p.accountHolderId === holder.accountHolderId)
    : all.filter((p) => p.id === holder.entryId);
  const usageById = new Map((usage ?? []).map((u) => [u.portfolioId, u]));
  return mine
    .filter(
      (p) =>
        Number(p.taxAllowanceAnnual ?? 0) > 0 ||
        Number(usageById.get(p.id)?.taxableExcess ?? 0) > 0,
    )
    .map((p) => {
      const u = usageById.get(p.id);
      return {
        id: p.id,
        name: p.name,
        code: depotCode(p, all),
        allocated: p.taxAllowanceAnnual ?? "0",
        used: u?.used ?? null,
        taxableExcess: u?.taxableExcess ?? null,
      };
    })
    .sort((a, b) => Number(b.allocated) - Number(a.allocated) || (a.id < b.id ? -1 : 1));
}
