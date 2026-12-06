import Decimal from "decimal.js";
import type {
  AccountHolder,
  AdminJob,
  IbkrConnection,
  Portfolio,
  TrConnection,
} from "@portfolio/api-client";

/** The legal default when a holder has no allowance cap set (Sparerpauschbetrag, single). */
const DEFAULT_ALLOWANCE_CAP = "1000";

export interface AccountsSummary {
  people: number;
  depots: number;
  /** What Accounts lists under "Needs attention". */
  attention: number;
}

/**
 * The Accounts box's counts. "Needs attention" follows Accounts' own list: a depot with no owner,
 * a broker connection that expired or failed, and a person whose depots' allowance (FSA)
 * allocations add up to more than their cap. Amounts are summed as decimals, never floats.
 */
export function accountsSummary({
  portfolios,
  holders,
  tr,
  ibkr,
}: {
  portfolios: Portfolio[];
  holders: AccountHolder[];
  tr: TrConnection | null;
  ibkr: IbkrConnection | null;
}): AccountsSummary {
  let attention = portfolios.filter((p) => p.accountHolderId === null).length;
  if (tr && (tr.status === "expired" || tr.status === "error")) attention += 1;
  if (ibkr && (ibkr.status === "expired" || ibkr.status === "error")) attention += 1;
  for (const holder of holders) {
    const own = portfolios.filter(
      (p) => p.accountHolderId === holder.id && p.taxAllowanceAnnual != null,
    );
    if (own.length === 0) continue;
    const allocated = own.reduce(
      (sum, p) => sum.plus(new Decimal(p.taxAllowanceAnnual ?? "0")),
      new Decimal(0),
    );
    if (allocated.gt(new Decimal(holder.taxAllowanceAnnual ?? DEFAULT_ALLOWANCE_CAP))) {
      attention += 1;
    }
  }
  return { people: holders.length, depots: portfolios.length, attention };
}

export interface ServerStatus {
  /** Jobs whose last run failed. */
  failed: number;
  /** People with broker event types Pocket can't map yet (Admin's Jobs page lists them). */
  attention: number;
  /** The background scheduler is not running (no job can run). */
  schedulerOff: boolean;
}

/**
 * The Server box's status line, from the same data the Admin pages load (GET /admin/jobs and the
 * unmapped broker event types). Null when the jobs could not be loaded: the box then shows no
 * status line rather than a guess.
 */
export function serverStatus(
  jobs: { schedulerAvailable: boolean; jobs: AdminJob[] } | null,
  unmappedUsers: number,
): ServerStatus | null {
  if (!jobs) return null;
  return {
    failed: jobs.jobs.filter((j) => j.lastStatus === "failed").length,
    attention: unmappedUsers,
    schedulerOff: !jobs.schedulerAvailable,
  };
}

export function serverNeedsAttention(status: ServerStatus | null): boolean {
  return Boolean(status && (status.failed > 0 || status.attention > 0 || status.schedulerOff));
}
