import { formatNetWorth } from "@/lib/utils";
import type { HouseholdTotal } from "@/lib/server-api/accounts";
import type {
  AccountHolder,
  AdminJob,
  IbkrConnection,
  Portfolio,
  TrConnection,
} from "@portfolio/api-client";
import { buildAccountsModel } from "@/lib/accounts/model";
import { jobHealth, summarizeJobs } from "@/lib/admin-jobs-health";

export interface AccountsSummary {
  people: number;
  depots: number;
  /** What Accounts lists under "Needs attention". */
  attention: number;
}

/**
 * The Accounts box's counts. "Needs attention" is Accounts' own list (`buildAccountsModel`): an
 * expired broker login, a person whose depots' allowance (FSA) allocations exceed their cap
 * (German regime only), and a depot with no person. Values are not needed for the count.
 */
export function accountsSummary({
  portfolios,
  holders,
  tr,
  ibkr,
  taxRegime,
}: {
  portfolios: Portfolio[];
  holders: AccountHolder[];
  tr: TrConnection | null;
  ibkr: IbkrConnection | null;
  taxRegime: "DE" | "ID" | null;
}): AccountsSummary {
  const model = buildAccountsModel({
    portfolios,
    holders,
    values: new Map(),
    householdTotal: null,
    tr,
    ibkr,
    taxRegime,
  });
  return { people: holders.length, depots: portfolios.length, attention: model.attention.length };
}

export interface ServerStatus {
  /** Jobs whose last run failed. */
  failed: number;
  /** Jobs that missed a scheduled run (`jobHealth`'s rule, as on the Admin page). */
  late: number;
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
  now: Date,
): ServerStatus | null {
  if (!jobs) return null;
  const { failed, late } = summarizeJobs(jobs.jobs.map((j) => jobHealth(j, now)));
  return {
    failed,
    late,
    attention: unmappedUsers,
    schedulerOff: !jobs.schedulerAvailable,
  };
}

export function serverNeedsAttention(status: ServerStatus | null): boolean {
  return Boolean(
    status && (status.failed > 0 || status.late > 0 || status.attention > 0 || status.schedulerOff),
  );
}

/**
 * The phone Accounts tile's counts line, ending in the household total when there is one. The
 * total is the API's own (per-depot values can be in different currencies, so never summed
 * here), and says which currencies it leaves out.
 */
export function accountsTileStatus({
  counts,
  household,
  locale,
  excludes,
}: {
  counts: string;
  household: HouseholdTotal | null;
  locale: string;
  excludes: (currencies: string) => string;
}): string {
  if (!household) return counts;
  const { netWorth, displayCurrency, fxMissingCurrencies } = household;
  return [
    counts,
    formatNetWorth(netWorth, displayCurrency, locale),
    ...(fxMissingCurrencies.length > 0 ? [excludes(fxMissingCurrencies.join(", "))] : []),
  ].join("\u00a0· ");
}
