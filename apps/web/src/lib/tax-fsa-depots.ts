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
 * for), each with its allocation and depot code. Depots without an allocation are left out;
 * the largest allocation comes first. Codes are computed over `all` portfolios, so a depot has
 * the same code here as everywhere else.
 */
export function fsaDepots(
  holder: { accountHolderId: string | null; entryId: string },
  all: readonly FsaPortfolio[],
): FsaDepot[] {
  const mine = holder.accountHolderId
    ? all.filter((p) => p.accountHolderId === holder.accountHolderId)
    : all.filter((p) => p.id === holder.entryId);
  return mine
    .filter((p) => Number(p.taxAllowanceAnnual ?? 0) > 0)
    .map((p) => ({
      id: p.id,
      name: p.name,
      code: depotCode(p, all),
      allocated: p.taxAllowanceAnnual!,
    }))
    .sort((a, b) => Number(b.allocated) - Number(a.allocated) || (a.id < b.id ? -1 : 1));
}
