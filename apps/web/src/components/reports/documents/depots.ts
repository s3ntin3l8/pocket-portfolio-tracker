import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";

/** A depot as the Documents report names it: its code (assigned in the browser over the full
 *  depot list), name, owner and country. */
export interface DocumentsDepot {
  id: string;
  name: string;
  accountHolderId: string | null;
  code?: DepotCodeValue;
  accountHolder: string | null;
  country: string | null;
}
